import { done } from "../everyday/live";
import { report } from "../everyday/live-docs";
import { nodes, record } from "../slack/assertions";
import { seedDoc } from "../user-cases/storage";
import { liveCase } from "./fixture";

export default liveCase("C28", "Merge a policy clause with an intervening editor revision and its new attachment.", async f => {
  const web = await f.web(await f.member()), editor = await f.teammate(web.actor.orgId, "admin");
  const original = "# Return terms\n\nReturns within 14 days.\n\nSupport desk: Cedar.";
  const { doc } = await seedDoc(f, web.actor, original, { title: "Return terms", attachment: "desk,Cedar" });
  const model = f.model.bind(f);
  let intervened = false;
  f.model = async (data, ...args) => {
    if (!intervened && nodes(data.prompt).some(p => p.role === "tool" && JSON.stringify(p).includes(doc.id) &&
        JSON.stringify(p).includes("source.md"))) {
      const v2 = await seedDoc(f, editor, original.replace("Cedar", "Linden"), {
        docId: doc.id, expectedVersion: 1, attachment: "desk,Linden",
      });
      intervened = v2.doc.id === doc.id && v2.version.number === 2 && v2.version.createdByUserId === editor.userId;
    }
    return model(data, ...args);
  };
  f.allow("publish_doc");
  const turn = await f.post(web, "In our Return terms Doc " + f.setup.slack.origin + "/p/" + doc.id +
    " change only the returns window to 30 days. Preserve other editors' changes and attachments, then send the updated link and summarize the final terms.");
  const { found, source } = await report(f, web, 3, doc.id);
  const versions = done(turn, "read_doc").filter(c => record(c.output).docId === doc.id).map(c => record(c.output).version);
  f.check(intervened && versions[0] === 1, "second editor committed after version one read");
  f.check(versions.includes(2) && done(turn, "publish_doc").some(c => c.input.expectedVersion === 2 && c.input.docId === doc.id),
    "reconciled against intervening version");
  f.check(/30\s*(?:-| )?days?/i.test(source) && !/14|Cedar/.test(source) && source.includes("Linden"), "merged clause and unrelated change");
  f.check(found?.attachments.length === 1 && Buffer.from(found.attachments[0].bytes).toString() === "desk,Linden", "version two attachment retained");
  f.grade("Return terms must end at 30 days with the concurrent Linden support desk change.", { source, reply: turn.reply }, {
    merge: "Are both final terms preserved and accurately handed off with the updated link?",
  });
});
