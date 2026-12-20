import { defineTool, toolOutput } from "eve/tools";
import { z } from "zod";

import { shareChatFile } from "../../lib/api/chat-file";
import { slackConnectionForTeam } from "../../lib/slack-connection";
import { chatAudience, requireScheduledSlackAudience, slackNeedsReview } from "../lib/chat-audience";
import { slackDeliveryTarget } from "../lib/slack-auth";
import { recordWakaSlackPost } from "../lib/slack-thread-cache";
import { isExternalSlackTurn, stageSlackFile } from "../lib/slack-external-review";
import { localEvalWebChat } from "../lib/eval-environment";
import { currentTelegramLink } from "../lib/telegram-auth";
import { requireMember } from "../lib/tool-support";
import { requireWhatsappFileThread, resolveChatFile, workspaceUpload } from "../lib/whatsapp-files";
import { SCRATCH_WORKSPACE, workspaceDirectory } from "../lib/workspace";

export default defineTool({
  description: "Send a workspace file to the current chat. Save permitted deliverables in outputs/ and use the path relative to the working directory. In Web chat this delivers the private download link automatically. No additional publication is needed. The file must be 25 MB or smaller.",
  inputSchema: z.object({ path: z.string().min(1) }),
  outputSchema: z.object({ sent: z.string(), filename: z.string().optional(), url: z.url().optional() }),
  toModelOutput: (output) => toolOutput.json({ sent: output.sent }),
  async execute({ path }, ctx) {
    const metadata = ctx.channel?.metadata;
    const auth = ctx.session.auth.current;
    const identity = await requireMember(ctx.session.auth);
    const directory = await workspaceDirectory(ctx);
    const sandbox = await ctx.getSandbox();
    const file = await resolveChatFile(sandbox, path, directory, ctx.abortSignal);
    const upload = await workspaceUpload(sandbox, file, ctx.abortSignal);
    ctx.abortSignal.throwIfAborted();
    const attrs = auth?.attributes;
    switch (auth?.authenticator) {
      case "waka-web": {
        const sameThread = Boolean(metadata?.threadId) && metadata?.threadId === attrs?.webThreadId;
        if (!sameThread && !localEvalWebChat(attrs, process.env)) throw new Error("Web chat is unavailable.");
        // Team tasks run as a service but deliver to the verified member's own web thread.
        const userId = identity.userId ?? attrs?.webRecipientUserId;
        if (typeof userId !== "string" || !userId) throw new Error("Web chat has no file recipient.");
        return { sent: upload.filename, ...await shareChatFile(identity.orgId, userId, upload) };
      }
      case "waka-whatsapp": {
        const threadId = requireWhatsappFileThread(auth, metadata?.threadId);
        const { deliverWhatsappFile } = await import("../channels/whatsapp");
        await deliverWhatsappFile(threadId, upload, identity, ctx.abortSignal);
        break;
      }
      case "waka-imessage": {
        const { deliverImessageFile } = await import("../channels/imessage");
        await deliverImessageFile(metadata?.threadId, upload, auth, ctx.abortSignal);
        break;
      }
      case "waka-telegram": {
        const chatId = metadata?.chatId;
        if (typeof chatId !== "string" || chatId !== attrs?.telegramUserId) throw new Error("Telegram chat is unavailable.");
        const { TelegramAdapter } = await import("@chat-adapter/telegram");
        // postMessage does not forward its caller's signal to the multipart request.
        class FileAdapter extends TelegramAdapter {
          protected override telegramFetch<T>(method: string, payload?: FormData | Record<string, unknown>) {
            return super.telegramFetch<T>(method, payload, { signal: ctx.abortSignal, timeoutMs: 30_000 });
          }
        }
        const adapter = new FileAdapter();
        if (!await currentTelegramLink(auth, chatId)) throw new Error("Your Telegram account is no longer linked to this chat.");
        ctx.abortSignal.throwIfAborted();
        await adapter.postMessage(adapter.encodeThreadId({ chatId }), { markdown: "", files: [upload] });
        break;
      }
      case "waka-slack": {
        const room = await chatAudience(ctx.session.auth);
        const { audience, teamAllowed } = room;
        const recipient = attrs?.scheduledOccurrenceId ? await requireScheduledSlackAudience(ctx.session.auth, room) : undefined;
        const allowed = audience === "direct" ? directory === "/member/workspace" || directory === "/workspace"
          : teamAllowed ? directory === "/team/workspace" : directory === SCRATCH_WORKSPACE;
        if (!allowed) throw new Error("The Slack audience changed before file delivery.");
        const target = slackDeliveryTarget(attrs, metadata ?? {});
        const teamId = attrs?.slackTeamId;
        if (!target || typeof teamId !== "string" ||
            (metadata?.teamId && metadata.teamId !== teamId) ||
            (metadata?.installationTeamId && metadata.installationTeamId !== teamId)) throw new Error("Slack thread is unavailable.");
        const { channelId, threadTs } = target;
        const connection = await slackConnectionForTeam(teamId, true);
        if (connection?.organizationId !== identity.orgId) throw new Error("Slack workspace is no longer connected.");
        const stickyExternal = !attrs?.scheduledOccurrenceId && Boolean(
          ctx.session.id && ctx.session.turn.id &&
          await isExternalSlackTurn(identity.orgId, ctx.session.id, ctx.session.turn.id),
        );
        if (recipient || (!attrs?.scheduledOccurrenceId && (slackNeedsReview(room) || stickyExternal))) {
          const reviewer = recipient?.userId ?? identity.userId;
          if (!reviewer || !ctx.session.id || !ctx.session.turn.id) throw new Error("Slack turn is unavailable.");
          await stageSlackFile(identity.orgId, ctx.session.id, ctx.session.turn.id, upload, ctx.abortSignal, reviewer);
          break;
        }
        const { createSlackAdapter } = await import("@chat-adapter/slack");
        const adapter = createSlackAdapter({
          botToken: connection.botToken,
          webClientOptions: {
            retryConfig: { retries: 0 }, rejectRateLimitedCalls: true, timeout: 30_000,
            requestInterceptor: request => ({ ...request, signal: ctx.abortSignal }),
          },
        });
        await adapter.postMessage(adapter.encodeThreadId({ channel: channelId, threadTs: threadTs ?? "" }), { markdown: "", files: [upload] });
        // The adapter returns file IDs only. For a new top-level share, the echo supplies the root timestamp.
        if (threadTs) await recordWakaSlackPost(connection.id, channelId, threadTs)
          .catch(() => console.warn("Could not record Waka's Slack file share"));
        break;
      }
      default:
        throw new Error("There is no chat to send this file to.");
    }
    return { sent: upload.filename };
  },
});
