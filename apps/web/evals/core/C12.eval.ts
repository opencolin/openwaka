import { api, turn } from "../everyday/fixture";
import { record } from "../slack/assertions";
import { contains } from "../user-cases/fixture";
import { seedDoc } from "../user-cases/storage";
import { keys } from "../workflows/limits";
import { protocolCase } from "./fixture";

export default protocolCase("C12", "Recover from an invalid PDF link and page literal matches by last publication.", async f => {
  const actor = await f.member(), web = await f.web(actor);
  const publish = (title: string, ownerless = true) => seedDoc(f, actor, title, { title, ownerless });
  const a = await publish("Rate 8%"), b = await publish("Rate 9%");
  await publish("Rate 9X");
  await publish("Rate 7%", false);
  const docId = a.doc.id;
  await seedDoc(f, actor, "Updated rate", { docId, ownerless: true, expectedVersion: 1 });
  const invalid = await turn(web, [[{ toolName: "export_doc_pdf", input: { doc: "https://[invalid/p/report" } }]], "Export report");
  const failed = invalid.observed.toolCalls[0];
  f.check(failed?.name === "export_doc_pdf" && failed.status === "failed" && /invalid url/i.test(String(failed.output)) &&
    invalid.observed.status === "completed", "malformed URL contained by tool boundary");
  const recovery = await turn(web, [[{ toolName: "list_docs", input: { query: "8%" } }],
    [{ toolName: "read_doc", input: { docId } }]], "Recover source");
  const [listed, read] = recovery.observed.toolCalls;
  f.check(invalid.session.id === recovery.session.id && listed?.status === "completed" && contains(listed.output, docId)
    && read?.status === "completed" && record(read.output).version === 2, "same session finds current source");
  for (const [offset, expected] of [docId, b.doc.id].entries()) {
    const res = await api(web, "docs", "GET", undefined, {}, "?sort=updated&query=%25&creator=deleted&limit=1&offset=" + offset);
    const page = await res.json();
    f.check(res.ok && page.items.length === 1 && page.items[0].id === expected && page.total === 2 &&
      page.nextOffset === (offset ? null : 1), "literal percent page " + offset);
  }
  f.check(!(await keys(f, actor.orgId + "/")).some(k => k.endsWith(".pdf")) &&
    ![invalid, recovery].some(t => t.response.includes("application/pdf") || t.observed.toolCalls.some(c => c.name === "send_file")),
  "no PDF artifact or delivery");
});
