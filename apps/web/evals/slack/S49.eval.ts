import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture, schedule } from "./fixture";
import { randomUUID } from "node:crypto";
import { bounded, until } from "./observe";
import { has } from "./flows";

export default defineEval<typeof config>({
  description: "Blocked credits are localized and private where needed, while DM help and thread controls are always free.",
  tags: ["slack-billing"],
  timeoutMs: 180_000,
  async test(t) {
    await fixture(t, "billing", async f => {
      const { acquireOrRenewLowBalanceLease, releaseLowBalanceLease } = await import("../../agent/lib/turn-credits");
      const { slackHelp } = await import("../../agent/lib/slack-follow");
      const balance = async () => (await f.sql('SELECT COALESCE(sum("remainingMicros"),0)::text AS amount FROM credit_grant WHERE "organizationId"=$1', f.org))[0].amount;
      const cost = async () => (await f.sql('SELECT COALESCE(sum("costMicrosUsd"),0)::text AS total FROM message WHERE "organizationId"=$1', f.org))[0].total;
      const grant = (amount: number) => f.sql('INSERT INTO credit_grant(id,"organizationId",source,"amountMicros","remainingMicros") VALUES($1,$2,\'manual\',$3,$3)', randomUUID(), f.org, amount);
      const lease = { orgId: f.org, sessionId: randomUUID(), turnId: "turn_0" };
      await f.sql('UPDATE organization SET "replyLanguage"=\'zh\' WHERE id=$1', f.org);
      f.check(await balance(), "no starter grants", "0");
      for (const mode of ["member", "admin", "guest", "fallback", "follow", "channelHelp", "low", "lowAdmin"]) {
        const admin = ["admin", "lowAdmin"].includes(mode), low = mode.startsWith("low");
        const actor = admin ? "bob" : "alice";
        const channel = mode === "guest" ? f.rooms.guest : mode === "fallback" ? f.rooms.dm : f.rooms.room;
        const locale = mode === "fallback" ? null : admin ? "de" : "zh";
        await f.sql('UPDATE "user" SET locale=$1 WHERE id=$2', locale, f[actor].user);
        if (mode === "low") {
          await grant(100000);
          f.check((await acquireOrRenewLowBalanceLease(lease)).status, "competing lease acquired", "acquired");
        }
        const thread = f.ts(5000), follow = mode === "follow";
        if (follow) await f.echo(channel, thread, "Previous answer.");
        const start = f.accepted.length, traces = f.setup.slack.telemetry.length;
        await f.message(mode === "channelHelp" ? "help" : "Waka, check release progress.", { actor, channel, ...(follow && { thread, follow }) });
        const trace = await until("pre-model cancellation " + mode, () => f.setup.slack.telemetry.slice(traces)
          .find((r: { event: string }) => r.event === "waka.agent.turn"), f.signal, 15000);
        await until("notice rendered", async () => !(await f.active()).length, f.signal);
        const notices = f.accepted.slice(start);
        t.log(JSON.stringify({ mode, outcome: trace.outcome, notices: notices.map(n => n.text.slice(0, 110)) }));
        f.check(trace.outcome === "cancelled" && !f.models.length && await cost() === "0" &&
          await balance() === (low ? "100000" : "0"), mode + " cancelled before inference and debit");
        if (follow) {
          f.check(!notices.length, "quiet follow suppressed");
          await f.message("!mute", { channel, thread, follow });
          await f.message("!stop", { channel, thread });
          f.check(!!await f.cache("mute", channel, thread) && f.accepted.length === start && !f.models.length &&
            await cost() === "0" && await balance() === "0", "thread controls work silently at zero balance");
          continue;
        }
        const text = notices[0]?.text ?? "";
        const copy = low ? admin ? /niedrig/ : /余额较低/ : admin ? /kein Guthaben/ : locale ? /积分已用完/ : /out of credits/;
        f.check(notices.length === 1 && copy.test(text) && text.includes("/billing") === admin, mode + " credit copy and admin-only billing URL");
        if (mode === "guest") f.check(f.ephemeral.includes(notices[0]) && f.calls.some(c => c.op === "chat.postEphemeral" &&
          c.fields.user === f.users.alice), "guest-room failure stays private");
      }
      await releaseLowBalanceLease(lease);
      const help = async (thread?: string) => {
        const start = f.accepted.length, count = f.models.length, debit = await cost(), credit = await balance();
        await f.message("help", { channel: f.rooms.dm, thread });
        f.check(f.accepted.length === start + 1 && f.accepted[start].text === slackHelp("zh") && f.models.length === count &&
          await cost() === debit && await balance() === credit, "Chinese team DM help is free");
      };
      await help();
      await grant(5000000);
      const tool = schedule();
      tool.input.visibility = "personal";
      const req = await f.pending([tool], { channel: f.rooms.dm });
      await help(req.root);
      f.check(has(req.cards[0], "approve") && req.session.pendingInteractions.length === 1 && !(await f.reminders()).length, "help preserves pending approval");
      await f.click(req.cards[0], "deny");
      await bounded(req.session.nextTurn(), "deny after help", f.signal);
      f.check(!(await f.reminders()).length && !f.receipts.length, "no protected writes");
    });
  },
});
