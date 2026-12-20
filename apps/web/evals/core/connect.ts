import type { EveEvalTurn } from "eve/evals";
import { accounts, complete, start } from "../everyday/connect";
import { record } from "../slack/assertions";
import type { Web } from "../user-cases/fixture";
import { opened, type Live } from "../user-cases/live";

export async function signIn(web: Web, turn: EveEvalTurn, service: string) {
  const request = opened(turn)?.request;
  const url = request?.link?.url && URL.parse(request.link.url);
  if (request?.kind !== "sign-in" || !url || url.origin !== web.f.setup.slack.origin || !url.pathname.startsWith("/connect/")) return;
  const token = url.pathname.split("/").at(-1)!;
  const { openConnectLink } = await import("../../lib/connect-link");
  const target = openConnectLink(token);
  const actor = web.actor;
  if (target?.service === service && target.orgId === actor.orgId && target.memberId === actor.memberId &&
      target.userId === actor.userId && target.scope === "personal" && !target.connectionId)
    return token;
}

export async function linear(f: Live, web: Web, turn: EveEvalTurn) {
  const token = await signIn(web, turn, "linear");
  f.check(!!token, "new personal Linear challenge for requester");
  const login = token ? await start(web, token) : undefined;
  if (login && login.url.origin === "https://oauth.example.test") await complete(f, login);
  else f.check(false, "provider callback completed");
  const grant = login && f.setup.connector.callbackGrant(login.url.pathname.slice(1));
  const rows = await accounts(f, web.actor.orgId, "linear");
  const row = grant && rows.find(r => r.connectedAccountId === grant.id);
  const verified = !!grant && grant.subject === web.actor.memberId && grant.provider === "linear" &&
    grant.project === f.setup.connector.env.OOMOL_PROJECT_ID && row?.remoteProjectId === grant.project &&
    row?.providerConfigId === grant.config && row?.remoteUserId === grant.subject &&
    row?.ownerMemberId === grant.subject && row?.connectedByUserId === web.actor.userId && row?.status === "active";
  if (verified) f.grants.set(grant.id, grant);
  f.check(verified, "callback grant and committed identity match");
  const resumed = grant ? await f.next(turn.sessionId) : undefined;
  f.check(resumed?.status === "completed" && resumed.toolCalls.some(c => c.name === "connector_connect" &&
    record(c.output).status === "connected"), "connected result resumed on original session");
  return { rows, row, grant, resumed };
}
