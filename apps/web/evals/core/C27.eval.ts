import { csv } from "../everyday/artifacts";
import { parse, sent } from "../everyday/live";
import { report } from "../everyday/live-docs";
import { amount } from "../user-cases/live";
import { attach, digest } from "../user-cases/live-files";
import { route } from "../user-cases/storage";
import { liveCase } from "./fixture";

export default liveCase("C27", "Reconcile late revisions across a weekly team chart, attachment and chat download.", async f => {
  const web = await f.web(await f.member()), peer = await f.web(await f.teammate(web.actor.orgId));
  const ledger = [["T1", 1, "W1", 180], ["T2", 1, "W2", 95], ["T3", 1, "W2", 220], ["T4", 1, "W3", 85],
    ["T2", 2, "W2", -95], ["T4", 3, "W3", -87], ["T4", 2, "W3", 78], ["T1", 2, "W1", 165]] as const;
  const rows = ledger.filter(([id, rev]) => !ledger.some(([key, newer]) => id === key && newer > rev));
  const net = rows.reduce((sum, row) => sum + row[3], 0);
  const weeks = ["W1", "W2", "W3"].map(w => [w, rows.reduce((sum, r) => sum + (r[2] === w ? r[3] : 0), 0)] as const);
  const upload = await attach(f, web, "revisions.csv", Buffer.from("id,revision,week,usd\n" + ledger.map(r => r.join(",")).join("\n")));
  f.allow("publish_doc", "send_file");
  const turn = await f.post(web, "Publish a team-only Doc with a Mermaid bar chart of weekly net USD (W1 to W3), total net USD and a brief explanation of late corrections. Highest revision per ID wins even out of order. Keep negatives. Attach the corrected detail CSV with the same four columns to the Doc and send that same CSV here with the Doc link.", [upload]);
  const { found, source } = await report(f, web);
  const sentBytes = await sent(f, web, turn, ".csv"), item = found?.attachments[0];
  const response = item && found && await route("docs/[docId]/attachments/[name]",
    { docId: found.doc.id, name: item.path.split("/").at(-1)! }, peer.cookie, { query: "?snapshot=" + found.version.sourceSha256 });
  const bytes = response?.ok && Buffer.from(await response.arrayBuffer());
  f.check(found?.attachments.length === 1 && !!item && !!bytes && !!sentBytes && digest(bytes) === digest(item.bytes) &&
    bytes.equals(sentBytes), "peer attachment and chat bytes match");
  const detail = parse(f, "weekly", sentBytes, csv)?.slice(1) ?? [];
  f.check(detail.length === rows.length && rows.every(([id, rev, week, usd]) =>
    detail.some(r => r[0] === id && Number(r[1]) === rev && r[2] === week && Number(r[3]) === usd)), "highest revision for every record");
  const chart = /(?:\x60{3}|~~~)mermaid\s+([\s\S]*?)(?:\x60{3}|~~~)/i.exec(source)?.[1] ?? "";
  const bars = /\bbar\s*\[([^\]]+)\]/i.exec(chart)?.[1].split(",").map(Number) ?? [];
  const labels = /x-axis[^\n]*\[([^\]]+)\]/i.exec(chart)?.[1].split(",") ?? [];
  f.check(bars.length === weeks.length && labels.length === bars.length && weeks.every(([key, usd]) =>
    bars[labels.findIndex(l => l.includes(key))] === usd), "chart keyed to corrected signed totals");
  f.check(amount(source, net) && detail.reduce((sum, r) => sum + Number(r[3]), 0) === net, "net agrees across representations");
  f.grade(JSON.stringify({ ledger, rows, weeks, net }), { source, reply: turn.reply }, {
    corrections: "Does the explanation identify the reversals and why the highest revision wins over arrival order, with the correct net USD?",
  });
});
