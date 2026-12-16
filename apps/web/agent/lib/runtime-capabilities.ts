import { oomolTeamConfigFromEnv } from "@waka/connector-client";
import { billingEnabled, db, isCurrentImessageLink, listConnectionAccounts, listEnabledMcpServers, readImessageSettings, readWhatsappSettings, whatsappLinkedMemberOf } from "@waka/db";

import { isOrgAdminRole } from "../../lib/api/org-role";
import { isPlaceholderEmail, isSlackPlaceholderEmail } from "../../lib/auth/placeholder-email";
import { slackConfigured } from "../../lib/chat-apps";
import { chatAudience } from "./chat-audience";
import { telegramBotToken } from "../../lib/telegram-bot";
import { reminderChatOf } from "./identity";
import { hasMemoryStorage, memoryGrant, type MemorySlot } from "./memory-scope";
import { availableSkills } from "./skill-command";
import { requireMember, type MemberAuth } from "./tool-support";

async function snapshot<T>(read: () => Promise<T>) {
  try {
    return { status: "ok" as const, ...await read() };
  } catch {
    return { status: "unavailable" as const };
  }
}

type TeamAdminSummary = { name: string; email?: string };

/** Current workspace admins (name + visible email), excluding Slack placeholder accounts. */
export async function teamAdminsForOrg(orgId: string): Promise<TeamAdminSummary[]> {
  const rows = await db.query.member.findMany({
    where: { organizationId: orgId, role: "admin" },
    orderBy: { createdAt: "asc", id: "asc" },
    columns: {},
    with: { user: { columns: { name: true, email: true } } },
  });
  return rows
    .filter((row) => !isSlackPlaceholderEmail(row.user.email))
    .map((row) => (isPlaceholderEmail(row.user.email)
      ? { name: row.user.name }
      : { name: row.user.name, email: row.user.email }));
}

export async function runtimeCapabilities(auth: MemberAuth, signal: AbortSignal) {
  const scope = await requireMember(auth);
  const { orgId, userId } = scope;
  const chat = reminderChatOf(auth.current);
  let { audience } = await chatAudience(auth, signal);
  if (!chat) audience = "unknown";
  if (chat?.platform === "whatsapp") {
    const waUserId = auth.current?.attributes.waUserId;
    const linked = typeof waUserId === "string" && await whatsappLinkedMemberOf(waUserId).catch(() => null);
    if (!linked || linked.memberId !== scope.memberId || linked.organizationId !== orgId || linked.userId !== userId) audience = "unknown";
  }
  const channel = chat?.platform ?? "unknown";
  if (audience === "unknown" || audience === "external") {
    const hidden = { status: "hidden" as const, reason: audience === "external" ? "external_room" : "audience_unverified" };
    return {
      channel, audience, accountStatus: "hidden", memberRole: "hidden", teamAdmins: hidden, chatApps: hidden,
      connectors: hidden, mcpServers: hidden, skills: hidden, memory: hidden,
    };
  }

  if (!scope.memberId || !userId) throw new Error("A current workspace member is required.");
  const member = await db.query.member.findFirst({
    where: { id: scope.memberId, organizationId: orgId, userId },
    columns: { role: true },
    with: {
      user: { columns: { email: true } },
      telegramBinding: { columns: { boundAt: true } },
      whatsappBinding: { columns: { waUserId: true, teamNumber: true } },
      imessageBinding: { columns: { handle: true, line: true } },
    },
  });
  if (!member) throw new Error("A current workspace member is required.");
  const memberRole = isOrgAdminRole(member.role) ? "admin" as const : "member" as const;
  const slackOnly = isSlackPlaceholderEmail(member.user.email);
  const personal = audience === "direct" && !slackOnly;
  const connectorConfigured = !!oomolTeamConfigFromEnv(process.env);
  const imessageSettings = readImessageSettings();
  const [connectors, mcpServers, skills, memory, teamAdmins, slackConnection] = await Promise.all([
    !connectorConfigured ? { status: "unavailable" as const, reason: "not_configured" } : snapshot(async () => {
      const accounts = await listConnectionAccounts(orgId, undefined, personal ? userId : null);
      return { accounts: accounts.map(({ provider, label, scope, status }) => ({ provider, name: label, scope, status })) };
    }),
    snapshot(async () => ({ names: (await listEnabledMcpServers(orgId)).map(({ name }) => name) })),
    snapshot(() => availableSkills(orgId)),
    snapshot(async () => {
      const slots: MemorySlot[] = ["organization", "personal", "channel", "task"];
      const grants = await Promise.all(slots.map(slot => memoryGrant(slot, auth, signal)));
      const readable = slots.filter((_, index) => grants[index]);
      const writable = slots.filter((_, index) => grants[index]?.writable);
      const personalUnavailable = readable.includes("personal") ? undefined
        : !hasMemoryStorage() ? "storage_not_configured" : slackOnly ? "requires_link" : audience !== "direct" ? "private_chat_required" : "not_available";
      return { readable, writable, personalUnavailable };
    }),
    teamAdminsForOrg(orgId),
    db.query.slackConnection.findFirst({
      where: { organizationId: orgId },
      columns: { slackTeamName: true },
    }).then((row) => row ?? null),
  ]);
  const whatsappDisplayNumber = readWhatsappSettings()?.displayNumber ?? null;
  const whatsappLinked = Boolean(member.whatsappBinding?.waUserId) && (!whatsappDisplayNumber || member.whatsappBinding?.teamNumber === whatsappDisplayNumber);
  return {
    channel, audience, chatType: chat?.chatType, accountStatus: slackOnly ? "slack_only_unlinked" : "linked_member",
    memberRole, teamAdmins,
    chatApps: {
      slack: {
        configured: slackConfigured(),
        connected: Boolean(slackConnection),
        ...(slackConnection ? { workspaceName: slackConnection.slackTeamName } : {}),
      },
      telegram: {
        configured: Boolean(telegramBotToken()),
        ...(audience === "direct" && { linked: Boolean(member.telegramBinding?.boundAt) }),
      },
      whatsapp: {
        configured: Boolean(whatsappDisplayNumber),
        ...(audience === "direct" && { linked: whatsappLinked }),
      },
      imessage: {
        configured: Boolean(imessageSettings),
        ...(audience === "direct" && { linked: isCurrentImessageLink(member.imessageBinding, imessageSettings?.line ?? null) }),
      },
    },
    personalConnectorsVisibility: personal ? "visible" : slackOnly ? "requires_link" : "dm_only",
    connectors, mcpServers, skills, memory, scheduledTasks: !!chat && !!userId, docs: !!userId,
    files: { send: true, webComposerAcceptsAttachments: true }, billing: billingEnabled(),
    aisa: !!process.env.AISA_API_KEY?.trim(),
  };
}
