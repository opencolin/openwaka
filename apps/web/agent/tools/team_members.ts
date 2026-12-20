import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { chatAudience, teamAudience, turnChatAudience } from "../lib/chat-audience";
import { teamDirectory } from "../lib/team-directory";
import { isExternalSlackSender, requireMember, type MemberAuth } from "../lib/tool-support";

async function directoryOrg(auth: MemberAuth, room: () => ReturnType<typeof chatAudience>) {
  if (isExternalSlackSender(auth)) return null;
  const scope = await requireMember(auth).catch(() => null);
  if (!scope || (scope.userId === null ? !auth.current?.attributes.scheduledOccurrenceId : !scope.memberId)) return null;
  const audience = await room();
  if (!audience.teamAllowed || !teamAudience(audience.audience)) return null;
  return scope.orgId;
}

const listMembers = defineTool({
  description: "Look up team members and full members of the connected Slack workspace by name, email, handle or Slack ID. " +
    "Returns up to 50 by default. Never use this to infer channel membership.",
  inputSchema: z.object({
    query: z.string().trim().min(1).max(100).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }).strict(),
  async execute(input, ctx) {
    const auth = ctx.session.auth;
    // Do not reuse the turn's audience if the room has changed since tool discovery.
    const orgId = await directoryOrg(auth, () => chatAudience(auth));
    if (!orgId) throw new Error("The team directory requires a current member in a verified internal chat.");
    return teamDirectory(orgId, input, ctx.abortSignal);
  },
});

export default defineDynamic(async ctx => {
  const orgId = await directoryOrg(ctx.session.auth, () => turnChatAudience(ctx));
  return orgId ? { list_team_members: listMembers } : null;
});
