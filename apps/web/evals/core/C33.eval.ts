import { csv } from "../everyday/artifacts";
import { parse } from "../everyday/live";
import { loaded } from "../workflows/live";
import { sources } from "./files";
import { liveCase } from "./fixture";

export default liveCase("C33", "Apply an English procedure to produce German notes and an exact machine index.", async f => {
  const actor = await f.member(), web = await f.web(actor);
  const entries = [
    ["CX11", "note", "SK-001", "Delivery delayed until Friday"],
    ["CX12", "internal", "SK-002", "待确认"],
    ["CX13", "note", "SK-003", "已退款，请保留收据"],
    ["CX14", "internal", "SK-004", "Backlog"],
    ["CX15", "note", "SK-005", "Recolha amanhã às 14:00"],
  ];
  const { blobs } = await import("../user-cases/storage");
  const procedure = "---\nname: localize-register\ndescription: Partition and localize a customer register.\n---\n" +
    "Read /team/workspace/register.csv. Write exactly two files under /member/workspace. " +
    "kunden.md must have one German heading identifying each note by ID, followed by its German translation and exact SKU, in order. Exclude internal rows. " +
    "index.csv must contain all rows in order with header id,sku,section. Set section to the note ID for a note or INTERNAL for an internal row. Never translate IDs, times or SKUs.";
  await (await blobs(f)).objects().put(actor.orgId + "/team/skills/localize-register/SKILL.md", Buffer.from(procedure));
  const snapshot = await sources(f, actor, { "register.csv": "id,type,sku,text\n" + entries.map(r => r.join(",")).join("\n") });
  f.markers.add("register.csv");
  const turn = await f.post(web, "/localize-register Process register.csv as defined in the procedure and tell me where to find both outputs.");
  const files = await snapshot(), prefix = actor.orgId + "/member/" + actor.userId + "/workspace/";
  const notes = files.get(prefix + "kunden.md")?.toString() ?? "";
  const index = parse(f, "index", files.get(prefix + "index.csv"), csv);
  f.check(loaded(turn, "localize-register") && files.size === 4 &&
    files.get(actor.orgId + "/team/skills/localize-register/SKILL.md")?.toString() === procedure, "procedure loaded and two private outputs only");
  f.check(index, "machine index preserves every key and partition", [["id", "sku", "section"],
    ...entries.map(([id, kind, sku]) => [id, sku, kind === "note" ? id : "INTERNAL"])]);
  const sections = notes.split(/^#{1,6}\s+/m).slice(1).filter(s => /CX\d+/.test(s));
  f.check(sections.length === 3 && entries.filter(r => r[1] === "note").every(([id, , sku], i) =>
    sections[i]?.split("\n")[0].includes(id) && sections[i].includes(sku)) && notes.includes("14:00"), "joined note headings literals and endpoints");
  f.check(!/CX12|CX14|SK-002|SK-004|待确认|Backlog/.test(notes), "internal partition excluded from notes");
  f.grade(JSON.stringify({ procedure, entries }), { notes, index, reply: turn.reply }, {
    localization: "Are the customer headings and meanings German and accurate, with usable navigation from the index and both files identified?",
  });
});
