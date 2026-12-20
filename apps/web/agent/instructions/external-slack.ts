import { defineDynamic, defineInstructions } from "eve/instructions";

import { isSlackExternalPermissionsEnabled } from "../../lib/feature-flags";
import { slackNeedsReview, teamAudience, turnChatAudience } from "../lib/chat-audience";

export default defineDynamic(async (ctx) => {
  const auth = ctx.session.auth.current;
  if (auth?.authenticator !== "waka-slack") return null;
  const scheduled = !!auth.attributes.scheduledOccurrenceId;
  const orgId = auth.attributes.orgId;
  if (scheduled && (typeof orgId !== "string" || !await isSlackExternalPermissionsEnabled({ team: { id: orgId } }))) return null;
  const room = await turnChatAudience(ctx);
  if (room.audience === "external" && room.teamAllowed) {
    const topLevel = scheduled && auth.attributes.threadId === room.room?.[1];
    const routing = slackNeedsReview(room, scheduled)
      ? `Write one final ${topLevel ? "new channel post" : "reply for the thread"}. The requester reviews it and any files in a DM before posting. Skip progress messages and do not claim it has been posted.`
      : topLevel ? "Your result posts as a new message in this channel." : "Your replies and files post directly in this thread.";
    return defineInstructions({ content: [
      "External participants can see this shared Slack channel. Keep unrequested confidential team information private.",
      "Team access is verified. Work in /team/workspace and use team tools only. Only team connected accounts and custom MCP servers explicitly enabled for external channels by a team admin are available here; personal accounts and connecting or disconnecting accounts are unavailable.",
      routing,
    ].join("\n") });
  }
  if (scheduled || teamAudience(room.audience)) return null;
  return defineInstructions({ content: [
    "This Slack room has external or unverified listeners. Skip acknowledgments like 'On it' and all progress messages.",
    "Write one final reply ready for the original thread. Waka sends it and any files to the requester privately for review before posting. Do not claim they have been posted or ask for approval in the draft.",
    "For a long report, create a new Doc with publish_doc and include its link, or generate and check a PDF in the temporary workspace and use send_file. Keep the reply short. Send raw Markdown (.md) only if requested.",
    "The requester reviews links and files in a DM. Approval makes each new Doc public to anyone with the link and posts the reply and files to the thread. Until then the Docs are team-only. Existing team Docs and workspace search are unavailable here (export_doc_pdf and search_files).",
  ].join("\n") });
});
