import { whatsappRegionRestrictionEnabled } from "@waka/db";
import { headers } from "next/headers";
import { readAiReadiness } from "@/lib/ai-readiness";
import { resolveActiveOrganizationId } from "@/lib/auth/session-user";
import { connectedChatApps } from "@/lib/chat-apps";
import { BotsView } from "@/components/bots-view";

export const dynamic = "force-dynamic";

export default async function ChannelsPage() {
  const orgId = await resolveActiveOrganizationId(new Request("http://localhost", { headers: await headers() }));
  const chatApps = await connectedChatApps(orgId);
  return (
    <BotsView
      aiReadiness={await readAiReadiness()}
      showWhatsappRegions={whatsappRegionRestrictionEnabled()}
      whatsappConfigured={chatApps.includes("whatsapp")}
      telegramConfigured={chatApps.includes("telegram")}
      imessageConfigured={chatApps.includes("imessage")}
    />
  );
}
