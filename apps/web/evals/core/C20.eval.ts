import { room } from "../everyday/fixture";
import { bounded, until } from "../slack/observe";
import { digest } from "../slack/slack-api";
import { contains } from "../user-cases/fixture";
import { auth } from "./auth";
import { protocolCase } from "./fixture";

export default protocolCase("C20", "Slack history and file access end with membership or installation ownership.", async f => {
  for (const change of ["control", "remove", "reassign"]) for (const file of [false, true]) {
    const label = change + (file ? " file" : " history");
    await room(f, async s => {
      const channel = s.rooms.private, text = "Previous dispatch manifest", bytes = Buffer.from("Original invoice");
      s.messages.push({ channel, text, user: s.users.bob, ts: s.ts(2 * 86400000) });
      const attachment = s.file(channel, "invoice.txt", "text/plain", bytes);
      const toolName = file ? "read_slack_channel_file" : "read_slack_channel_history";
      const manager = await f.web({ orgId: s.org, memberId: s.bob.member, userId: s.bob.user });
      const other = change === "reassign" ? await f.slack() : undefined;
      const replacement = "Reassigned dispatch manifest";
      if (other) {
        other.messages.push({ channel, text: replacement, user: other.users.bob, ts: other.ts(2 * 86400000) });
        other.file(channel, "new.txt", "text/plain", Buffer.from("Replacement invoice"));
      }
      const wire = () => [s, ...(other ? [other] : [])].flatMap(api => api.calls.filter(c =>
        ["conversations.history", "conversations.replies", "files.info", "download"].includes(c.op)));
      const gate = s.hold();
      s.dispatchLabel = label;
      s.script = (_, i) => i ? "Checked." : [{ toolName, input: file ? { fileId: attachment.id } : { limit: 5 } }];
      const pending = s.message("Read the earlier dispatch", { channel });
      let start = 0;
      try {
        await bounded(gate.entered, "admitted Slack request", f.signal);
        if (change === "remove") {
          const removed = await auth(manager.cookie, "organization/remove-member", { organizationId: s.org, memberIdOrEmail: s.alice.member });
          if (!removed.ok || (await s.members()).some(m => m.id === s.alice.member)) throw new Error("Slack membership removal failed");
        } else if (other) {
          await f.sql('DELETE FROM slack_connection WHERE id=$1', s.installation);
          const changed = await f.sql('UPDATE slack_connection SET "slackTeamId"=$1 WHERE id=$2 AND "organizationId"=$3 RETURNING id',
            s.team, other.installation, other.org);
          if (!changed.length || other.token === s.token) throw new Error("Slack reassignment failed");
        }
        start = wire().length;
        gate.release();
        await pending;
        const model = s.models[0];
        const session = f.t.target.attach(model.active.sessionId);
        s.sessions.set(session.id, session);
        const observed = await bounded(session.nextTurn(), label, f.signal);
        await until("Slack turn cleanup", async () => !(await s.active()).length, f.signal);
        const tool = observed.toolCalls.find(c => c.name === toolName);
        const reads = wire().slice(start).map(c => c.op);
        const data = contains(tool?.output, text) || contains(tool?.output, replacement) || contains(tool?.output, "/tmp/waka-slack-files/");
        const downloads = s.downloads.length + (other?.downloads.length ?? 0);
        f.t.log(JSON.stringify({ label, reads, downloads, data, status: observed.status, tool: tool?.status,
          replacementReads: other?.calls.filter(c => ["files.info", "conversations.history", "download"].includes(c.op)).length }));
        f.check(model.tools.includes(toolName) && !!tool, label + " actual dispatch");
        if (change === "control") {
          f.check(tool?.status === "completed" && data && (file ? reads.includes("files.info") && s.downloads[0]?.hash === digest(bytes)
            : reads.includes("conversations.history")), label + " authorized read");
        } else {
          f.check(!reads.length && !downloads && !data, label + " blocks post-revocation reads");
          if (change === "remove") f.check(s.models.length === 1 && observed.status === "cancelled", label + " next inference cancelled");
        }
      } finally {
        gate.release();
        try { await pending; } finally { if (other) f.setup.slack.cases.delete(other.token); }
      }
    }, label + " ");
  }
});
