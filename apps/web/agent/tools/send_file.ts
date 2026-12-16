import { defineTool, toolOutput } from "eve/tools";
import { z } from "zod";

import { shareChatFile } from "../../lib/api/chat-file";
import { slackConnectionForTeam } from "../../lib/slack-connection";
import { chatAudience, requireScheduledSlackAudience, slackNeedsReview } from "../lib/chat-audience";
import { isExternalSlackTurn, stageSlackFile } from "../lib/slack-external-review";
import { requireMember } from "../lib/tool-support";
import { requireWhatsappFileThread, resolveChatFile, workspaceUpload } from "../lib/whatsapp-files";
import { SCRATCH_WORKSPACE, workspaceDirectory } from "../lib/workspace";

export default defineTool({
  description: "Send a workspace file to the current chat. Web chat gives the member a download link only they can open. The file must be 25 MB or smaller.",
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
        if (!metadata?.threadId || metadata.threadId !== attrs?.webThreadId) throw new Error("Web chat is unavailable.");
        // Team tasks run as a service but deliver to the verified member's own web thread.
        const userId = identity.userId ?? attrs.webRecipientUserId;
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
        const { channelId, threadTs } = metadata ?? {};
        const teamId = attrs?.slackTeamId;
        if (typeof channelId !== "string" || typeof threadTs !== "string" || typeof teamId !== "string" ||
            (metadata?.teamId && metadata.teamId !== teamId) ||
            `${channelId}:${threadTs}` !== (attrs?.slackThreadId ?? attrs?.threadId)) throw new Error("Slack thread is unavailable.");
        const connection = await slackConnectionForTeam(teamId);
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
        await adapter.postMessage(adapter.encodeThreadId({ channel: channelId, threadTs }), { markdown: "", files: [upload] });
        break;
      }
      default:
        throw new Error("There is no chat to send this file to.");
    }
    return { sent: upload.filename };
  },
});
