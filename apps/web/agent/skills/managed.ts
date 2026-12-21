import { turnChatAudience, workspaceGuidanceAllowed } from "../lib/chat-audience";
import { chatConnectionAccounts } from "../lib/connector-accounts";
import { defineDynamic, defineSkill } from "eve/skills";
import { availableSkills } from "../lib/skill-command";
import { managedPackage } from "../../lib/api/managed-skills";
import { sessionIdentity } from "../lib/identity";
import { connectorGuidance, requiredToolGuidance } from "../lib/team-skills";

export default defineDynamic(async (ctx) => {
  if (!ctx.session.auth.current?.attributes.orgId || !ctx.turn) return null;
  const room = await turnChatAudience(ctx);
  const { audience, teamAllowed, personalAccountsOnly } = room;
  const includeTeam = teamAllowed;
  const externalOnly = audience === "external";
  const { orgId, userId: memberUserId } = sessionIdentity({ current: ctx.session.auth.current });
  const userId = !externalOnly && (audience === "direct" || personalAccountsOnly) ? memberUserId : null;
  const available = await ctx.memo([orgId, userId, includeTeam, externalOnly, Boolean(personalAccountsOnly), ctx.turn.id], async () => {
    const { managed } = await availableSkills(orgId, undefined, includeTeam);
    const packages = managed.map(name => managedPackage(name)!);
    const accounts = includeTeam && packages.some((pkg) => pkg.connectors.length)
      ? await chatConnectionAccounts(orgId, userId, Boolean(personalAccountsOnly), undefined, externalOnly)
      : [];
    return packages.map((pkg) => ({ name: pkg.name, guidance: includeTeam ? connectorGuidance(pkg.connectors, accounts, externalOnly) : "" }));
  });
  const visible = workspaceGuidanceAllowed(ctx.session.auth, room) ? available : available.filter(pkg => pkg.name !== "brand-kit");
  return Object.fromEntries(visible.map(({ name, guidance }) => {
    const pkg = managedPackage(name)!;
    const files = Object.fromEntries(Object.entries(pkg.files).filter(([path]) => path !== "SKILL.md").map(([path, raw]) => [path, Buffer.from(raw, "base64")]));
    return [name, defineSkill({ description: pkg.description, content: pkg.body + requiredToolGuidance(pkg.allowedTools) + guidance, files })];
  }));
});
