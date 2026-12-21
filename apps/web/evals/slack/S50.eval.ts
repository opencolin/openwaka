import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { fixture } from "./fixture";
import { digest } from "./slack-api";
import { scriptedTurn } from "./flows";

export default defineEval<typeof config>({
  description: "Validate every attachment hop and byte limit before writing any sandbox or Slack file.",
  tags: ["slack-protocol"],
  timeoutMs: 240_000,
  async test(t) {
    await fixture(t, "protocol", async f => {
      const { readCurrentSlackChannelFile } = await import("../../agent/lib/slack-channel-history");
      const { CHAT_FILE_LIMIT, SLACK_FILE_LIMIT, workspaceUpload } = await import("../../agent/lib/whatsapp-files");
      const channel = f.rooms.room, { current } = await f.roomAuth(channel, f.ts());
      const mib = 1024 * 1024;
      f.check(CHAT_FILE_LIMIT, "other chats retain the 25 MiB cap", 25 * mib);
      f.check(SLACK_FILE_LIMIT, "Slack has a 100 MiB cap", 100 * mib);
      const large = Buffer.alloc(26 * mib, "x");
      const writes: string[] = [];
      for (const [mode, error, requests] of [
        ["large", null, 1], ["exact", null, 1], ["metadata", "100 MB", 0], ["declared", "100 MB", 1],
        ["stream", "size limit", 1], ["html", "files:read", 1], ["missing", "information is unavailable", 0],
        ["fourth", "Too many Slack file redirects", 4], ["offsite", "Invalid Slack file URL", 1],
        ["credential", "Invalid Slack file URL", 1], ["downgrade", "Invalid Slack file URL", 1],
      ] as const) {
        const bytes = mode === "large" ? large : Buffer.from("%PDF-1.7\nFixture\n");
        // Exercise the exact and streaming boundaries without buffering another 100 MiB.
        const maxBytes = mode === "exact" ? bytes.length : mode === "stream" ? bytes.length - 1 : undefined;
        const info = mode === "large" ? f.file(channel, "report.html", "text/html", bytes) : f.file(channel, "brief.pdf", "application/pdf", bytes);
        if (mode === "metadata") info.size = SLACK_FILE_LIMIT + 1;
        if (mode === "declared") f.downloadResponses.set(info.id, { length: SLACK_FILE_LIMIT + 1 });
        if (mode === "stream") { info.size = 1; f.downloadResponses.set(info.id, { length: 0 }); }
        if (mode === "html") f.downloadResponses.set(info.id, { type: "text/html; charset=utf-8" });
        if (mode === "missing") f.faults.set("files.info", [{ error: "file_not_found" }]);
        if (mode === "fourth") {
          let prev = info;
          for (let i = 0; i < 4; i++) {
            const next = f.file(channel, "hop.pdf", "application/pdf", bytes);
            f.downloadResponses.set(prev.id, { status: 302, location: String(next.url_private) });
            prev = next;
          }
        }
        const host = mode === "offsite" ? "https://untrusted.example.test" : mode === "credential" ?
          "https://reader@files.slack.com" : mode === "downgrade" ? "http://files.slack.com" : null;
        if (host) f.downloadResponses.set(info.id, { status: 302, location: host + "/files-pri/" + info.id });
        const before = f.downloads.length, count = writes.length;
        let opened = false;
        const result = await readCurrentSlackChannelFile(current, { fileId: info.id }, { maxBytes, abortSignal: f.signal, getSandbox: async () => {
          opened = true;
          return { writeFiles: async ({ files }) => {
            for (const file of files) writes.push(digest(file.content as Buffer));
          } };
        } });
        f.check(f.downloads.length - before, mode + " only permitted downloads with expected bearer", requests);
        f.check(error ? !opened && result.error?.includes(error) && writes.length === count :
          result.size === bytes.length && writes.length === count + 1 && writes.at(-1) === digest(bytes), mode + " stable failure or intact sandbox write");
        f.files.delete(info.id);
      }
      const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(large.subarray(0, CHAT_FILE_LIMIT + 1)); c.close(); } });
      const failure = await workspaceUpload({ readFile: async () => stream }, "/team/workspace/report.csv").then(() => "", e => String(e));
      f.check(/25 MB/.test(failure), "outbound size error identifies limit");
      const file = "/team/workspace/large.csv";
      const generate = { toolName: "bash", input: { command: "truncate -s " + (SLACK_FILE_LIMIT + 1) + " large.csv" } };
      const send = { toolName: "send_file", input: { path: file } };
      const outgoing = await scriptedTurn(f, [[generate], [send], "Please split the export into smaller files of up to 100 MB each."]);
      outgoing.observed.calledTool("bash", { status: "completed" });
      f.check(outgoing.calls.at(-1)?.input.includes("exceeds the 100 MB limit") && !f.calls.some(c => /Upload|upload/.test(c.op)),
        "outbound tool rejects before upload");
      f.check(!/stack|\/tmp\/|\/team\/workspace/i.test(outgoing.reply) && /smaller/.test(outgoing.reply), "safe recovery on the wire");

      const input = f.file(channel, "source.csv", "text/csv", large);
      const edit = { toolName: "bash", input: { command: "cp /workspace/.eve/attachments/*/source.csv large.csv && echo >> large.csv" } };
      const sent = await scriptedTurn(f, [[edit], [send], ""], { files: [input] });
      sent.observed.calledTool("send_file", { status: "completed" });
      const updated = [...f.files.values()].find(({ info }) => info.name === "large.csv" && info.channels.includes(channel))?.bytes;
      f.check(updated?.at(-1) === 10 && updated.subarray(0, -1).equals(large),
        "26 MiB Slack attachment reaches the sandbox and returns intact with the edit");
    });
  },
});
