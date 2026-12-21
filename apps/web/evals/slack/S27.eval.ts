import { randomUUID } from "node:crypto";
import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { digest } from "./slack-api";
import { has, post, preview, reject, scriptedTurn } from "./flows";

export default defineEval<typeof config>({
  description: "File-only delivery starts a follow on acceptance and external files stay private until Post.",
  tags: ["slack-protocol"],
  timeoutMs: 240_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      const path = "/team/workspace/report.csv", csv = "plan,amount\nElm,400\n";
      const generate = { toolName: "bash", input: { command: "printf 'plan,amount\\nElm,400\\n' > report.csv" } };
      const send = { toolName: "send_file", input: { path } };
      const channel = f.rooms.room;
      const delayed = { ...generate, input: { command: "sleep 0.5 && " + generate.input.command } };
      const sent = await scriptedTurn(f, [[delayed, send, send], [send], ""]);
      const deliveries = sent.observed.toolCalls.filter(call => call.name === "send_file");
      f.check(deliveries.length === 3 && deliveries.every(call => call.status === "completed"), "first and repeated sends complete");
      const shares = () => [...f.files.values()].filter(v => digest(v.bytes) === digest(Buffer.from(csv)));
      f.check(shares().filter(v => v.info.channels.includes(channel)).length === 1 &&
        sent.posts.filter(p => p.thread_ts === sent.root && p.files).length === 1, "one complete CSV in original root after concurrent and repeated sends");
      f.check(!!await f.cache("follow", channel, sent.root), "G7 accepted file starts a follow without echo");
      const index = f.models.length;
      // The webhook acknowledges before Eve dispatches. Wait for Bob's actual turn so it
      // can't consume the next script or the injected failure meant for a different thread.
      const follow = await scriptedTurn(f, ["A CSV report."], { actor: "bob", thread: sent.root, follow: true }, "What was in that file?");
      f.check(f.models.length > index && follow.call.active.userId === f.users.bob &&
        follow.posts.some(m => m.thread_ts === sent.root && m.channel === channel), "colleague can follow immediately");
      f.faults.set("files.getUploadURLExternal", [{ error: "missing_scope" }]);
      const failed = await scriptedTurn(f, [[generate], [send], ""]);
      f.check(f.calls.some(c => c.op === "files.getUploadURLExternal" && c.error === "missing_scope") &&
        !await f.cache("follow", channel, failed.root) && !failed.posts.some(m => m.files), "failed upload cannot start a follow");
      const doc = await f.doc("Checklist", "Ship today.");
      const pdf = await scriptedTurn(f, [[{ toolName: "export_doc_pdf", input: { doc: doc.id } }], ""]);
      pdf.observed.calledTool("export_doc_pdf", { status: "completed" });
      f.check([...f.files.values()].some(x => x.info.channels.includes(channel) && x.bytes.subarray(0, 4).toString() === "%PDF") ||
        pdf.posts.some(p => p.text.includes(doc.id) && /pdf/i.test(p.text)), "PDF share or documented link fallback");
      for (const button of [reject, post]) {
        const { review, call, root, observed } = await preview(f, "Attached", "alice", [[generate], [send], ""]);
        observed.calledTool("bash", { status: "completed" });
        observed.calledTool("send_file", { status: "completed" });
        const prior = shares().filter(v => v.info.channels.includes(f.rooms.connect)).length;
        f.check(!call.tools.includes("export_doc_pdf") && shares().some(v => v.info.channels.includes(f.rooms.dm)) && !prior, "only DM preview has the file");
        if (review) await f.click(review, button);
        f.check(!shares().some(v => v.info.channels.includes(f.rooms.dm)) && f.messages.some(m =>
          m.channel === f.rooms.connect && m.thread_ts === root && m.files) === (button === post), button + " file lifecycle");
      }
      const { workspacePath, SCRATCH_WORKSPACE, sandboxSpace } = await import("../../agent/lib/workspace");
      const scratch = await scriptedTurn(f, [[generate], [{ ...send, input: { path: SCRATCH_WORKSPACE + "/report.csv" } }], ""],
        { channel: f.rooms.guest });
      scratch.observed.calledTool("send_file", { status: "completed" });
      const review = scratch.posts.find(p => has(p, reject));
      f.check(review?.channel === f.rooms.dm && !scratch.call.tools.includes("export_doc_pdf") &&
        shares().some(v => v.info.channels.includes(f.rooms.dm)) && !shares().some(v => v.info.channels.includes(f.rooms.guest)),
        "restricted file generated in scratch reaches only the review DM");
      if (review) await f.click(review, reject);
      f.check(!shares().some(v => v.info.channels.includes(f.rooms.dm) || v.info.channels.includes(f.rooms.guest)), "scratch rejected privately");

      const { fileSender } = await import("../../agent/tools/send_file");
      const threadTs = f.ts(), auth = await f.roomAuth(channel, threadTs);
      const before = f.count("files.getUploadURLExternal");
      let read = false, error = "";
      const sandbox = {
        run: async () => ({ exitCode: 0, stdout: path }),
        readFile: async () => new ReadableStream({
          pull(stream) {
            stream.enqueue(Buffer.from(csv));
            stream.close();
            read = true;
            f.rosters.set(channel, [f.users.alice, f.users.guest]);
          },
        }),
      };
      try {
        await fileSender().execute({ path }, {
          session: { auth, id: randomUUID(), turn: { id: "turn_0" } }, abortSignal: f.signal,
          channel: { metadata: { channelId: channel, threadTs, teamId: f.team } }, getSandbox: async () => sandbox,
        } as never);
      } catch (cause) { error = String(cause); }
      f.check(read && /Slack audience changed before file delivery/.test(error) &&
        before === f.count("files.getUploadURLExternal"), "audience rechecked after reading and before upload");
      f.check(await sandboxSpace(auth).then(() => false, () => true), "restricted audience loses workspace");
      let blocked = false;
      try { workspacePath(path, SCRATCH_WORKSPACE); } catch { blocked = true; }
      f.check(blocked, "no staged team path in scratch");
    });
  },
});
