import { bounded, until } from "../slack/observe";
import type { Case } from "../user-cases/fixture";

export async function blocked(f: Case, table: "mcp_server" | "reminder", writer?: number) {
  await until("row lock on " + table, async () => {
    const [row] = await f.sql(`SELECT 1 FROM pg_stat_activity a
      JOIN pg_stat_activity b ON b.pid = ANY(pg_blocking_pids(a.pid))
      WHERE a.datname=current_database() AND a.wait_event_type='Lock' AND a.query ILIKE $1
        AND ($2::int IS NULL OR b.pid=$2) AND b.query ILIKE $1`, "%" + table + "%", writer ?? null);
    return !!row;
  }, f.signal, 5000);
}

// The writer modifies exactly one row. An independent observer must see the request
// queued behind this specific backend before the transaction is allowed to commit.
export async function race<T>(f: Case, table: "mcp_server" | "reminder", update: string, args: unknown[], start: () => Promise<T>, whileBlocked?: () => Promise<void>) {
  const writer = await f.setup.pool.connect();
  let pending: Promise<T> | undefined;
  try {
    await writer.query("BEGIN");
    await writer.query("SET LOCAL lock_timeout='5s'");
    const { rows: [{ pid }] } = await writer.query("SELECT pg_backend_pid() AS pid");
    if ((await writer.query(update, args)).rowCount !== 1) throw new Error("Missing race target");
    pending = start();
    await Promise.race([blocked(f, table, pid), pending.then(() => { throw new Error("Request did not wait for writer"); })]);
    await whileBlocked?.();
    await writer.query("COMMIT");
    return await bounded(pending, "request after commit", f.signal, 15000);
  } finally {
    try { await writer.query("ROLLBACK"); } finally { writer.release(); }
    if (pending) await bounded(pending, "release waiter", f.signal, 15000);
  }
}
