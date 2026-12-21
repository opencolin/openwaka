import { createHash } from "node:crypto";
import { calls, type CallObservation } from "eve/events";
import { defineDynamic, defineTool, toolOutput } from "eve/tools";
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
import { CHAT_FILE_LIMIT, requireWhatsappFileThread, resolveChatFile, SLACK_FILE_LIMIT, workspaceUpload } from "../lib/whatsapp-files";
import { SCRATCH_WORKSPACE, waitForWorkspaceWriters, workspaceDirectory } from "../lib/workspace";

type Download = { filename: string; url: string };

export function fileSender(previous: readonly Pick<CallObservation, "state" | "output">[] = []) {
  const confirmed = new Set(previous.flatMap(call =>
    call.state === "completed" && call.output && typeof call.output === "object" &&
    "receipt" in call.output && typeof call.output.receipt === "string" ? [call.output.receipt] : [],
  ));
  const stepRequests = new Map<string, Promise<Download | void>>();
  return defineTool({
    description: "Send a workspace file to the current chat (up to 100 MB in Slack and 25 MB in other chats). Wait for generation to complete successfully in a previous step. Save permitted deliverables in outputs/ and use the path relative to the working directory. In Web chat this delivers the private download link automatically. No additional publication is needed.",
    inputSchema: z.object({ path: z.string().min(1) }),
    outputSchema: z.object({ sent: z.string(), receipt: z.string().optional(), filename: z.string().optional(), url: z.url().optional() }),
    toModelOutput: (output) => toolOutput.json({ sent: output.sent }),
    async execute({ path }, ctx) {
      const metadata = ctx.channel?.metadata;
      const auth = ctx.session.auth.current;
      const identity = await requireMember(ctx.session.auth);
      const directory = await workspaceDirectory(ctx);
      const sandbox = await ctx.getSandbox();
      await waitForWorkspaceWriters(ctx);
      const file = await resolveChatFile(sandbox, path, directory, ctx.abortSignal);
      const maxBytes = auth?.authenticator === "waka-slack" ? SLACK_FILE_LIMIT : CHAT_FILE_LIMIT;
      const upload = await workspaceUpload(sandbox, file, ctx.abortSignal, maxBytes);
      ctx.abortSignal.throwIfAborted();
      const attrs = auth?.attributes;
      async function deliver(target: unknown, post: () => Promise<void | Download>) {
        // Bind the content version to its authorized destination and turn. Web renders a link
        // from the first result only. Later model steps reuse the settled call from Eve's view.
        const receipt = createHash("sha256").update(JSON.stringify([
          ctx.session.id, ctx.session.turn?.id, identity.orgId, identity.userId, auth?.authenticator, target, file,
        ])).update(upload.data).digest("hex");
        const duplicate = { sent: upload.filename };
        if (confirmed.has(receipt)) return duplicate;
        const active = stepRequests.get(receipt);
        if (active) {
          await active;
          return duplicate;
        }
        const request = post();
        // A sibling call must also share a failed response: the provider may have accepted the file.
        stepRequests.set(receipt, request);
        return { sent: upload.filename, receipt, ...await request };
      }
      switch (auth?.authenticator) {
        case "waka-web": {
          const sameThread = Boolean(metadata?.threadId) && metadata?.threadId === attrs?.webThreadId;
          if (!sameThread && !localEvalWebChat(attrs, process.env)) throw new Error("Web chat is unavailable.");
          // Team tasks run as a service but deliver to the verified member's own web thread.
          const userId = identity.userId ?? attrs?.webRecipientUserId;
          if (typeof userId !== "string" || !userId) throw new Error("Web chat has no file recipient.");
          return deliver([metadata?.threadId, userId], () => shareChatFile(identity.orgId, userId, upload));
        }
        case "waka-whatsapp": {
          const threadId = requireWhatsappFileThread(auth, metadata?.threadId);
          const { deliverWhatsappFile } = await import("../channels/whatsapp");
          return deliver(threadId, () => deliverWhatsappFile(threadId, upload, identity, ctx.abortSignal));
        }
        case "waka-imessage": {
          const { deliverImessageFile } = await import("../channels/imessage");
          return deliver(metadata?.threadId, () => deliverImessageFile(metadata?.threadId, upload, auth, ctx.abortSignal));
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
          return deliver(chatId, async () => {
            await adapter.postMessage(adapter.encodeThreadId({ chatId }), { markdown: "", files: [upload] });
          });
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
            return deliver([teamId, channelId, threadTs, reviewer], () =>
              stageSlackFile(identity.orgId, ctx.session.id, ctx.session.turn.id, upload, ctx.abortSignal, reviewer));
          }
          const { createSlackAdapter } = await import("@chat-adapter/slack");
          const adapter = createSlackAdapter({
            botToken: connection.botToken,
            webClientOptions: {
              retryConfig: { retries: 0 }, rejectRateLimitedCalls: true, timeout: 60_000,
              requestInterceptor: request => ({ ...request, signal: ctx.abortSignal }),
            },
          });
          return deliver([teamId, channelId, threadTs], async () => {
            await adapter.postMessage(adapter.encodeThreadId({ channel: channelId, threadTs: threadTs ?? "" }), { markdown: "", files: [upload] });
            // The adapter returns file IDs only. For a new top-level share, the echo supplies the root timestamp.
            if (threadTs) await recordWakaSlackPost(connection.id, channelId, threadTs)
              .catch(() => console.warn("Could not record Waka's Slack file share"));
          });
        }
        default:
          throw new Error("There is no chat to send this file to.");
      }
    },
  });
}

export default defineDynamic(ctx => fileSender(ctx.turn ? calls(ctx.view, { turnId: ctx.turn.id, name: "send_file" }) : []));
