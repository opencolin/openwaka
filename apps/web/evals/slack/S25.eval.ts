import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { digest } from "./slack-api";

export default defineEval<typeof config>({
  description: "Check live Slack shares before saving any earlier file.",
  tags: ["slack-protocol"],
  timeoutMs: 180_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      const channel = f.rooms.private;
      const valid = f.file(channel, "local.txt", "text/plain", Buffer.from("allowed"));
      f.channels.get(f.rooms.room)!.is_private = true;
      const other = f.file(f.rooms.room, "elsewhere.txt", "text/plain", Buffer.from("blocked"));
      const remote = f.file(channel, "external.txt", "text/plain", Buffer.from("remote"));
      Object.assign(remote, { mode: "external", is_external: true });
      for (const [file, expected] of [[other, "not in this Slack channel"], [remote, "External Slack files"],
        [valid, "/tmp/waka-slack-files/"], [valid, "not in this Slack channel"]] as const) {
        const before = f.models.length, wire = f.calls.length;
        f.script = (_, i) => i === before ? [{ toolName: "read_slack_channel_file", input: { fileId: file.id } }] : "Checked.";
        const result = await f.turn("Read " + file.id, { channel });
        const tool = result.observed.requireToolCall("read_slack_channel_file");
        f.check(f.calls.slice(wire).some(c => c.op === "files.info" && c.fields.file === file.id), "fresh share check " + file.name);
        f.check(JSON.stringify(tool.output)?.includes(expected) && result.calls.at(-1)?.input.includes(expected), "file result " + expected);
        if (file === valid) file.channels = [];
      }
      const { readCurrentSlackChannelFile } = await import("../../agent/lib/slack-channel-history");
      const { current } = await f.roomAuth(channel, f.ts());
      for (const file of [other, remote, valid]) {
        let requestedSandbox = false;
        const denied = await readCurrentSlackChannelFile(current, { fileId: file.id }, {
          abortSignal: f.signal, getSandbox: async () => { requestedSandbox = true; throw new Error("Unexpected sandbox access"); },
        });
        f.check(!requestedSandbox && !!denied.error, file.name + " refused before sandbox access");
      }
      f.check(f.downloads, "only the shared native file wrote bytes", [{ id: valid.id, hash: digest(Buffer.from("allowed")) }]);
      const start = f.models.length;
      f.script = (_, i) => i === start ? [{ toolName: "read_slack_channel_file", input: { fileId: valid.id } }] : "Which channel?";
      const dm = await f.turn("Read that channel file", { channel: f.rooms.dm });
      f.check(dm.calls.at(-1)?.input.includes("channel_required") && f.downloads.length === 1, "DM requires an explicit source channel");
    });
  },
});
