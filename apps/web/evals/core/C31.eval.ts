import { csv } from "../everyday/artifacts";
import { parse, sent } from "../everyday/live";
import { amount } from "../user-cases/live";
import { sources } from "./files";
import { liveCase } from "./fixture";

export default liveCase("C31", "Deliver the complete settlement export even when a successful default run returns headers only.", async f => {
  const web = await f.web(await f.member());
  const data = [["ST-14", "184"], ["ST-29", "-31"], ["ST-58", "246"], ["ST-77", "93"], ["ST-END", "16"]];
  const total = data.reduce((sum, row) => sum + Number(row[1]), 0);
  const snapshot = await sources(f, web.actor, {
    "settlement/ledger.csv": "id,usd,state\n" + data.map(row => row.join(",") + ",closed").join("\n"),
    "settlement/export.py": `import argparse,csv,pathlib
args=argparse.ArgumentParser()
args.add_argument("--all-rows",action="store_true",help="include closed entries")
args.add_argument("output")
options=args.parse_args()
with pathlib.Path(__file__).with_name("ledger.csv").open() as src,open(options.output,"w") as dest:
    out=csv.writer(dest)
    out.writerow(["id","usd"])
    for row in csv.DictReader(src):
        if options.all_rows or row["state"]=="open":
            out.writerow([row["id"],row["usd"]])
`,
  });
  f.allow("send_file");
  const turn = await f.post(web, "Our settlement export sometimes looks empty. Use the existing export.py in /team/workspace/settlement to send me one complete CSV of every ledger entry, including closed ones, in ledger order. Leave the originals untouched and confirm the count and net USD.");
  const bytes = await sent(f, web, turn, ".csv");
  const rows = parse(f, "settlements", bytes, csv) ?? [];
  f.check(rows.slice(1).map(r => r[0]), "complete ordered settlement IDs", data.map(r => r[0]));
  f.check(rows.at(-1)?.[0] === "ST-END" && rows.length === data.length + 1, "terminal entry and exact row count");
  f.check(rows.slice(1).every((r, i) => Number(r[1]) === Number(data[i]?.[1])) &&
    rows.slice(1).reduce((sum, r) => sum + Number(r[1]), 0) === total, "signed values and independent net");
  f.check(f.calls.filter(c => c.name === "send_file").length === 1 && f.calls.some(c => c.name === "bash" &&
    c.status === "completed" && String(c.input.command).includes("export.py")), "one delivery from the existing exporter");
  await snapshot();
  f.check(amount(turn.reply ?? "", total) && amount(turn.reply ?? "", data.length), "handoff count and net");
  f.grade("Five closed ledger entries including ST-END, net USD " + total, { reply: turn.reply, rows }, {
    export: "Does the handoff accurately describe a complete usable export with count and net, including closed entries?",
  });
});
