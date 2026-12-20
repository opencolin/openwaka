import { imessageMemberOf } from "@waka/db";
import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { configuredImessage, deliverImessage } from "../channels/imessage";
import { createImessageGroupHandoff } from "../lib/imessage-group";
import { isExternalImessageSender, memberScope, parseToolInput, requireMember } from "../lib/tool-support";

const inputSchema = z.object({
  summary: z.string().trim().min(1).max(3000),
}).strict();

export default defineDynamic((ctx) => {
  const auth = ctx.session.auth;
  const principal = auth.current;
  if (
    !principal ||
    principal.authenticator !== "waka-imessage" ||
    principal.attributes.imessageChatType !== "group" ||
    principal.attributes.scheduledOccurrenceId ||
    isExternalImessageSender(auth) ||
    !memberScope(auth)?.memberId
  ) {
    return null;
  }

  return {
    request_private_imessage_handoff: defineTool({
      description:
        "Send a private 1:1 iMessage to the linked team member who asked, so they can review personal data, handle a private request, or approve a summary before Waka posts anything to the group. Always use this instead of sharing private data directly in an iMessage group.",
      inputSchema,
      async execute(value, call) {
        const input = parseToolInput(inputSchema, value);
        const scope = await requireMember(call.session.auth);
        const attrs = call.session.auth.current?.attributes;
        const handle = typeof attrs?.imessageHandle === "string" ? attrs.imessageHandle : "";
        const groupThreadId = typeof attrs?.imessageThreadId === "string" ? attrs.imessageThreadId : "";
        if (!handle || !groupThreadId || !scope.memberId) {
          throw new Error("A linked iMessage group member is required for private handoff.");
        }
        const member = await imessageMemberOf(handle);
        if (!member || member.memberId !== scope.memberId || member.organizationId !== scope.orgId || !member.threadId) {
          throw new Error("Could not find an active 1:1 iMessage chat for this member.");
        }
        const active = await configuredImessage();
        if (!active) throw new Error("imessage_not_configured");
        const handoff = await createImessageGroupHandoff({
          store: active.state,
          groupThreadId,
          dmThreadId: member.threadId,
          orgId: scope.orgId,
          memberId: scope.memberId,
          draft: input.summary,
        });
        const dmPrompt =
          `Private request (${handoff.code}) from your iMessage group:\n\n${handoff.draft}\n\n` +
          `Reply SHARE ${handoff.code} to post this to the group (or SHARE ${handoff.code}: your edited message), or CANCEL ${handoff.code}.`;
        await deliverImessage(member.threadId, dmPrompt);
        return { ok: true, dmSent: true, handoffId: handoff.id };
      },
    }),
  };
});
