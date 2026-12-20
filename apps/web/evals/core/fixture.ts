import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { turn } from "../everyday/fixture";
import { webSession, type Web, type Case } from "../user-cases/fixture";
import type { Live } from "../user-cases/live";
import { workflowLive } from "../workflows/live";
import { workflow } from "../workflows/fixture";

export function liveCase(id: string, description: string, run: (f: Live) => Promise<void>, toolFree = false) {
  return defineEval<typeof config>({
    description, tags: ["core-live"], timeoutMs: 480_000,
    async test(t) {
      if (process.env.WAKA_CORE_EVALS !== "1") return t.skip("Requires the core runner");
      const db = new URL(process.env.DATABASE_URL!);
      if (!["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) ||
          process.env.DATABASE_URL !== process.env.DATABASE_URL_UNPOOLED ||
          process.env.WAKA_USER_CASE_GROUP !== "live" || process.env.WAKA_DEV_HEADER_AUTH !== "0")
        throw new Error("Expected a signed local live fixture for " + id);
      await workflowLive(t, run, { core: true, toolFree });
    },
  });
}

export function protocolCase(id: string, description: string, run: (f: Case) => Promise<void>) {
  const credit = /^C0[1-5]$/.test(id);
  const group = credit ? "credit" : "core";
  return defineEval<typeof config>({
    description, tags: ["core-protocol", "core-" + group], timeoutMs: 150_000,
    async test(t) {
      if (process.env.WAKA_CORE_EVALS !== "1") return t.skip("Requires the core runner");
      const db = new URL(process.env.DATABASE_URL!);
      if (!["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) ||
          process.env.DATABASE_URL !== process.env.DATABASE_URL_UNPOOLED ||
          process.env.WAKA_USER_CASE_GROUP !== group || process.env.WAKA_DEV_HEADER_AUTH !== "0")
        throw new Error("Expected a signed local core fixture in the correct group");
      await workflow(t, run, credit, "core");
    },
  });
}

export async function webCharges(web: Web) {
  const { actor, f } = web;
  const { ensureChat, webThreadId } = await import("@waka/db");
  const { recordTurnCharge } = await import("../../agent/lib/turn-credits");
  const channelId = webThreadId(actor.memberId);
  const chat = await ensureChat({ platform: "web", chatType: "p2p", channelId,
    threadRootId: actor.memberId, organizationId: actor.orgId });
  let active: Awaited<ReturnType<Web["active"]>> | undefined;
  const flow = await turn(web, async () => {
    active = await web.active();
    return "Done.";
  }, "Billable conversation");
  if (!active || active.sessionId !== flow.session.id || !active.turnId || flow.observed.status !== "completed")
    throw new Error("Missing consumed Web turn");
  const { sessionId, turnId } = active;
  const { auth } = await webSession(actor, sessionId);
  const anchors = await f.sql(`SELECT id FROM chat WHERE "organizationId"=$1 AND "threadRootId"=$2 AND platform='web' AND "channelId"=$3`,
    actor.orgId, actor.memberId, channelId);
  if (anchors.length !== 1 || anchors[0].id !== chat.id) throw new Error("Missing Web charge anchor");
  return {
    charge: (chargeId: string, costMicrosUsd: number) => recordTurnCharge({ auth, sessionId, turnId, chargeId, costMicrosUsd, markup: "1.25" }),
    costs: async () => (await f.sql(`SELECT "costMicrosUsd" AS cost FROM message WHERE "chatId"=$1 AND role='assistant'
      AND status='done' AND "costMicrosUsd">0 ORDER BY cost`, chat.id)).map(r => r.cost),
  };
}
