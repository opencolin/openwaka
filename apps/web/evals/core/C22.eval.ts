import { api, turn } from "../everyday/fixture";
import { bounded } from "../slack/observe";
import { task } from "../user-cases/schedules";
import { collect } from "../workflows/collector";
import { admin } from "../workflows/fixture";
import { race } from "../workflows/locks";
import { changeRole } from "./auth";
import { protocolCase } from "./fixture";

export default protocolCase("C22", "A queued change to another creator's task respects a committed admin demotion.", async f => {
  const owner = await admin(f), manager = await f.web(owner), org = owner.orgId;
  const peer = await f.web(await f.teammate(org)), path = "reminders/[reminderId]";
  const cancel = (id: string) => [{ toolName: "cancel_scheduled_task", input: { id } }];
  const control = await task(f, owner, "org"), stable = await f.web(await f.teammate(org, "admin"));
  await collect(f, async (sink, flush) => {
    const effects = () => sink.events.filter(e => e.event === "waka_scheduled_task_changed" && e.properties.org_id === org);
    const pending = await stable.park(cancel(control.id), "Stable admin");
    f.check((await control.state()).status === "active" && pending.request.prompt.includes(control.title), "no cancel before approval");
    await stable.send("Approve");
    await bounded(pending.session.nextTurn(), "stable approval", f.signal);
    const pause = await task(f, owner, "org");
    await api(peer, path, "PATCH", { status: "paused" }, { reminderId: pause.id });
    await flush();
    f.check((await control.state()).status === "cancelled" && (await pause.state()).status === "paused" &&
      effects().map(e => e.properties.action).sort().join() === "cancel,pause", "approved cancel and peer pause produce committed events");
    for (const kind of ["chat cancel", "DELETE", "chat edit", "PATCH"]) {
      const client = await f.web(await f.teammate(org, "admin")), member = client.actor.memberId;
      const target = await task(f, owner, "org"), id = target.id;
      const snapshot = async () => JSON.stringify(await f.sql(`SELECT title,status,"nextRunAt",xmin::text AS revision FROM reminder WHERE id=$1`, id));
      const before = await snapshot(), count = effects().length;
      const parked = kind === "chat cancel" ? await client.park(cancel(id), kind) : null;
      const edit = { title: "New title" };
      async function attempt() {
        if (parked) {
          await client.send("Approve");
          const done = await bounded(parked.session.nextTurn(), "cancel settlement", f.signal);
          return done.toolCalls.some(c => c.name === "cancel_scheduled_task" && c.status === "failed" && /unchanged|forbidden/i.test(String(c.output)));
        }
        if (kind === "chat edit") {
          const { observed } = await turn(client, [[{ toolName: "update_scheduled_task", input: { id, ...edit } }]], kind);
          return observed.toolCalls.some(c => c.name === "update_scheduled_task" && c.status === "failed" && /unchanged|forbidden/i.test(String(c.output)));
        }
        return (await api(client, path, kind, kind === "PATCH" ? edit : undefined, { reminderId: id })).status === 403;
      }
      const denied = await race(f, "reminder", "SELECT id FROM reminder WHERE id=$1 FOR UPDATE", [id], attempt, async () => {
        const result = await changeRole(manager, member);
        const [row] = await f.sql("SELECT role FROM member WHERE id=$1", member);
        if (!result.ok || row.role !== "member" || before !== await snapshot()) throw new Error("Demotion must commit before release");
      });
      await flush();
      const unchanged = before === await snapshot(), events = effects().length - count;
      f.t.log(JSON.stringify({ kind, denied, unchanged, events }));
      f.check(denied && unchanged && events === 0, kind + " rechecks role after task lock");
    }
  });
});
