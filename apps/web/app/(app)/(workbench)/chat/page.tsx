import { headers } from "next/headers";

import { DocsPublicOriginProvider } from "@/components/ai-elements/message";
import { ChatView } from "@/components/chat-view";
import { resolveActiveOrganizationId } from "@/lib/auth/session-user";
import { connectedChatApps } from "@/lib/chat-apps";
import { docsPublicOrigin } from "@/lib/docs-origin";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const orgId = await resolveActiveOrganizationId(new Request("http://localhost", { headers: await headers() }));
  return (
    <DocsPublicOriginProvider origin={docsPublicOrigin()}>
      <ChatView chatApps={await connectedChatApps(orgId)} />
    </DocsPublicOriginProvider>
  );
}
