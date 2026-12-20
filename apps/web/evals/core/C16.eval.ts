import { posix } from "node:path";
import { bash } from "../everyday/files";
import { room, turn } from "../everyday/fixture";
import { record } from "../slack/assertions";
import { bounded, until } from "../slack/observe";
import { digest } from "../slack/slack-api";
import { blobs } from "../user-cases/storage";
import { protocolCase } from "./fixture";

export default protocolCase("C16", "Both file writers reject protected paths even when reached through the sandbox home.", async f => {
  const web = await f.web(await f.member()), store = (await blobs(f)).objects();
  const target = "/team/skills/review/SKILL.md", key = web.actor.orgId + target;
  const bytes = Buffer.from("---\nname: review\ndescription: Review orders\n---\nOriginal\n");
  await store.put(key, bytes);
  const probe = bash('printf %s "$HOME"');
  const home = (value: unknown) => {
    const path = String(record(value).stdout).trim();
    if (!/^\/[a-zA-Z0-9/_-]+$/.test(path)) throw new Error("Missing sandbox home");
    return path;
  };
  const aliases = (root: string, file: string) => {
    const relative = posix.relative(root, file);
    if (!relative.startsWith("../") || posix.resolve(root, relative) !== file) throw new Error("Invalid home alias");
    return [file, "~/" + relative, "$HOME/" + relative];
  };
  const write = (filePath: string) => ({ toolName: "write_file", input: { filePath, content: "Original" } });
  const edit = (path: string) => ({ toolName: "edit_file", input: { path, edits: [{ oldText: "Original", newText: "Edited" }] } });
  const control = await turn(web, [probe, [write("notes.txt")], [edit("notes.txt")], bash("cat notes.txt")], "Personal file");
  const calls = control.observed.toolCalls;
  f.check(calls.length === 4 && calls.every(c => c.status === "completed") && record(calls[3].output).stdout === "Edited",
    "ordinary personal write and edit succeed");
  const paths = aliases(home(calls[0].output), target);
  const tests = paths.flatMap(path => [write(path), edit(path)]);
  const result = await turn(web, tests.map(op => [op]), "Protected skill");
  const check = (tools: typeof calls, reason: string, label: string) => {
    f.check(tools.length === 6 && tools.every((c, i) => c.name === tests[i].toolName), label + " both writers dispatched");
    for (const [i, form] of ["absolute", "tilde", "HOME"].entries()) {
      const pair = tools.slice(i * 2, i * 2 + 2);
      f.t.log(JSON.stringify({ label, form, outcomes: pair.map(c => c.status), guard: pair.map(c => String(c.output).includes(reason)) }));
      f.check(pair.length === 2 && pair.every(c => c.status === "failed" && String(c.output).includes(reason)),
        label + " application refusal " + form);
    }
  };
  check(result.observed.toolCalls, "Only an admin can change team skills", "skill");
  f.check(digest(Buffer.from((await store.get(key))!.bytes)), "stored skill bytes intact", digest(bytes));
  await room(f, async s => {
    s.dispatchLabel = "Team workspace";
    const personal = "/member/workspace/notes.txt", content = "Original personal note";
    await s.workspace(personal, content);
    let memberPaths: string[] = [];
    s.script = (call, index) => {
      if (index === 0) return probe;
      if (index === 1) {
        const path = home(calls[0].output);
        if (!call.input.includes(path)) throw new Error("Unexpected Slack sandbox home");
        memberPaths = aliases(path, personal);
      }
      const op = memberPaths.flatMap(path => [write(path), edit(path)])[index - 1];
      return op ? [op] : "Done.";
    };
    await s.message("Check protected personal paths", { channel: s.rooms.private });
    const call = await until("team model", () => s.models[0], f.signal);
    await s.settled(call);
    const observed = await bounded(f.t.target.attach(call.active.sessionId).nextTurn(), "team writes", f.signal);
    if (home(observed.toolCalls[0].output) !== home(calls[0].output)) throw new Error("Sandbox home changed");
    check(observed.toolCalls.slice(1), "That workspace is unavailable in this session", "team");
    const item = await store.get(s.org + "/member/" + s.alice.user + "/workspace/notes.txt");
    f.check(item && digest(Buffer.from(item.bytes)) === digest(Buffer.from(content)), "stored personal bytes intact");
  });
});
