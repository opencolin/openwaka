import { fetchMemberChatApps } from "@/lib/api/real-client";

/** One row of GET /api/orgs/{orgId}/members/chat-apps (MemberChatApps in lib/api/team-api.ts). */
export type MemberChatAppsRow = {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: string;
  /** The member linked their own WhatsApp account. */
  whatsapp: boolean;
  /** The member linked their own Telegram account. */
  telegram: boolean;
  /** The member linked their own iMessage number or Apple ID. */
  imessage: boolean;
};

export async function loadMemberChatApps(orgId: string): Promise<MemberChatAppsRow[] | null> {
  const result = await fetchMemberChatApps(orgId).catch(() => null);
  if (!result || result.status !== 200 || !Array.isArray(result.body?.members)) return null;
  return result.body.members as MemberChatAppsRow[];
}
