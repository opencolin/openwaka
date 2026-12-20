import { bounded, until } from "../slack/observe";
import type { Case } from "../user-cases/fixture";

// SHARE permits both transactions to read the initial state. Only release
// after observing the relevant DML or its serialization chain in this DB.
export async function contend(f: Case, table: "invitation" | "member" | "organization",
  verb: "insert" | "update" | "delete", start: (index: number) => Promise<Response>) {
  const holder = await f.setup.pool.connect();
  const requests: Promise<Response>[] = [];
  try {
    await holder.query("BEGIN");
    await holder.query(`LOCK TABLE "${table}" IN SHARE MODE NOWAIT`);
    const { rows: [{ pid }] } = await holder.query("SELECT pg_backend_pid() AS pid");
    requests.push(start(0), start(1));
    const settled = Promise.race(requests).then(r => { throw new Error(table + " returned before contention " + r.status); });
    const writers = await Promise.race([settled, until("two " + table + " writers", async () => {
      const rows = await f.sql(`WITH writers AS (
        SELECT a.pid FROM pg_stat_activity a JOIN pg_locks l USING(pid)
        WHERE a.datname=current_database() AND a.wait_event_type='Lock'
          AND l.relation=$1::regclass AND l.mode='RowExclusiveLock' AND NOT l.granted
          AND $2=ANY(pg_blocking_pids(a.pid)) AND lower(trim(a.query)) LIKE $3)
        SELECT pid, wait_event AS wait, pid IN (SELECT pid FROM writers) AS direct,
          EXISTS(SELECT FROM pg_locks WHERE pid=a.pid AND locktype='advisory' AND granted) AS advisory
        FROM pg_stat_activity a WHERE datname=current_database() AND wait_event_type='Lock'
          AND (pid IN (SELECT pid FROM writers) OR pg_blocking_pids(pid) && ARRAY(SELECT pid FROM writers))`,
      table, pid, verb + "%");
      return rows.length === 2 ? rows : undefined;
    }, f.signal, 3500)]);
    await holder.query("COMMIT");
    f.t.log(JSON.stringify({ table, verb, writers }));
    if (table === "organization" && !writers.filter(w => w.direct).every(w => w.advisory))
      throw new Error("Missing independent creator claim locks");
    const responses = await bounded(Promise.all(requests), "writers after release", f.signal, 15000);
    if (responses.some(r => r.status >= 500)) throw new Error("Unexpected writer server error");
    return responses;
  } finally {
    try { await holder.query("ROLLBACK"); } finally { holder.release(); }
    await bounded(Promise.allSettled(requests), "drain both writers", f.signal, 15000);
  }
}

type Loss = "leave" | "self-demote" | "cross-demote" | "remove";

// Evaluate the two legal serial orders independently of Better Auth. Each
// actor must still be an admin when their operation takes effect.
export function serialOutcomes(first: Loss, second: Loss) {
  return [[0, 1], [1, 0]].map(order => {
    const roles = ["admin", "admin"], accepted = [false, false];
    for (const actor of order) {
      const op = [first, second][actor];
      const target = op === "leave" || op === "self-demote" ? actor : 1 - actor;
      if (roles[actor] !== "admin" || roles[target] !== "admin" || roles[1 - target] !== "admin") continue;
      roles[target] = op === "leave" || op === "remove" ? "absent" : "member";
      accepted[actor] = true;
    }
    return { roles, accepted };
  });
}
