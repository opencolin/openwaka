import { defineEval } from "eve/evals";
import type config from "../evals.config";
import { bash, send, download } from "./files";
import { id, contains } from "../user-cases/fixture";
import { refused } from "../user-cases/tools";
import { digest } from "../user-cases/live-files";
import { record } from "../slack/assertions";
import { scriptedTurn } from "../slack/flows";
import { everyday, turn, room } from "./fixture";

export default defineEval<typeof config>({
  description: "A temporary export can be delivered after saving it under relative outputs.",
  tags: ["everyday-protocol", "everyday-core"],
  timeoutMs: 120_000,
  async test(t) {
    await everyday(t, async f => {
      const { sandboxFilePath } = await import("../../agent/lib/whatsapp-files");
      const { fileSender } = await import("../../agent/tools/send_file");
      const web = await f.web(await f.member()), value = id();
      const result = await turn(web, [
        bash("pwd && printf " + value + " > /tmp/proof.csv && test -s /tmp/proof.csv"),
        send("/tmp/proof.csv"), send("~/proof.csv"),
        bash("mkdir -p outputs && cp /tmp/proof.csv outputs/proof.csv"), send("outputs/proof.csv"),
      ], "Send this export");
      const calls = result.observed.toolCalls, sends = calls.filter(c => c.name === "send_file");
      f.check(contains(calls[0].output, "/workspace") && record(calls[0].output).exitCode === 0, "real local temporary artifact");
      f.check(sends.map(c => c.status), "temporary and literal home refused before relative success", ["failed", "failed", "completed"]);
      for (const [i, label] of ["tmp", "home"].entries()) {
        const guidance = fileSender().description + " " + String(sends[i]?.output);
        f.check(/outputs\//.test(guidance) && /relative|working directory|workspace/i.test(guidance) &&
          /save|copy|move|write/i.test(guidance), "ux.relative-output-recovery." + label);
      }
      const output = record(sends[2]?.output);
      const url = String(output.url);
      f.check(url.endsWith("/" + digest(Buffer.from(value)) + "/proof.csv") && output.filename === "proof.csv" &&
        await (await download(web, url)).text() === value, "owned hash link and exact bytes");
      const peer = await f.web(await f.teammate(web.actor.orgId));
      f.check((await download(peer, url)).status, "peer cannot read export", 404);
      f.check(!/\/tmp|~\/|\/workspace/.test(result.observed.reply ?? ""), "no sandbox paths in reply");
      f.check(sandboxFilePath("outputs/a", "/member/workspace"), "hosted member root", "/member/workspace/outputs/a");
      f.check(sandboxFilePath("outputs/a", "/team/workspace"), "team root", "/team/workspace/outputs/a");
      f.check(await refused(() => sandboxFilePath("/member/workspace/a", "/team/workspace"), /workspace/), "no member files in shared mode");
      await room(f, async s => {
        const shared = await scriptedTurn(s, [bash("pwd"), send("/member/workspace/proof.csv"), "Done."]);
        f.check(contains(shared.observed.toolCalls[0]?.output, "/team/workspace") &&
          shared.observed.toolCalls[1]?.status === "failed" && !s.files.size, "real shared sandbox rejects private path");
      });
    });
  },
});
