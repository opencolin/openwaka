import { bounded } from "../slack/observe";
import { blobs, seedDoc } from "../user-cases/storage";
import { keys } from "../workflows/limits";
import { protocolCase } from "./fixture";

export default protocolCase("C13", "Opposite decisions on same-title Docs resolve independently in reverse order.", async f => {
  const { readDocSource } = await import("../../../../packages/db/src/docs");
  const actor = await f.member(), peer = await f.teammate(actor.orgId);
  const title = "Monthly statement", store = await blobs(f);
  async function park(user: typeof actor, label: string) {
    const web = await f.web(user);
    const docId = (await seedDoc(f, user, label, { title })).doc.id;
    await seedDoc(f, user, label + " updated", { docId, expectedVersion: 1 });
    const flow = await web.park([{ toolName: "delete_doc", input: { docId } }], label);
    f.check(flow.request.prompt.includes(title) && flow.request.prompt.includes(docId), label + " identifies exact Doc");
    return { docId, web, ...flow };
  }
  const keep = await park(actor, "Retain"), remove = await park(peer, "Delete");
  const entries = (docId: string) => keys(f, actor.orgId + "/docs/" + docId + "/");
  const retained = await entries(keep.docId);
  f.check(keep.session.id !== remove.session.id && !!retained.length && !!(await entries(remove.docId)).length, "both pending with distinct sessions");
  for (const [flow, decision] of [[remove, "Approve"], [keep, "Deny"]] as const) {
    await flow.web.send(decision);
    const result = await bounded(flow.session.nextTurn(), decision, f.signal);
    f.check(result.toolCalls.some(c => c.name === "delete_doc" && c.status === (decision === "Approve" ? "completed" : "rejected"))
      && !flow.session.pendingInteractions.length, decision + " resolves only its own call");
  }
  f.check(!(await entries(remove.docId)).length && !(await f.sql('SELECT id FROM doc WHERE id=$1 UNION ALL SELECT id FROM doc_version WHERE "docId"=$1',
    remove.docId)).length, "approved Doc versions and attachments gone");
  f.check(await entries(keep.docId), "denied Doc retains all objects", retained);
  for (const version of [1, 2]) {
    const source = await readDocSource({ blobs: store, userId: actor.userId, docId: keep.docId, version });
    const expected = version === 1 ? "Retain" : "Retain updated";
    f.check(Buffer.from(source.source).toString() === expected && Buffer.from(source.attachments[0].bytes).toString() === expected, "retained bytes v" + version);
  }
});
