import { route, blobs } from "../user-cases/storage";
import { admin } from "../workflows/fixture";
import { keys } from "../workflows/limits";
import { protocolCase } from "./fixture";

export default protocolCase("C15", "Invalid repository links give actionable guidance and a corrected preview stays pinned.", async f => {
  const { github, githubGets } = f.setup.userCases;
  if (!github) throw new Error("Missing local GitHub");
  const web = await f.web(await admin(f)), orgId = web.actor.orgId;
  const submit = async (fields: Record<string, string>, preview = true) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    const response = await route("orgs/[orgId]/skills/import", { orgId }, web.cookie, { method: "POST", body, query: preview ? "?dryRun=1" : "" });
    return { status: response.status, data: await response.json() };
  };
  const start = githubGets.length, prefix = orgId + "/team/skills/";
  const control = await submit({ github: "https://example.test/acme/weekly" });
  const malformed = await submit({ github: "https://github.com/acme/%FF" });
  f.check([control, malformed].every(r => r.status === 400 && r.data.error === "invalid_input") &&
    !(await keys(f, prefix)).length && githubGets.length === start && !github.downloads.length, "invalid sources never fetch or write");
  f.t.log(JSON.stringify({ invalid: malformed.status, actionable: malformed.data.reason === control.data.reason }));
  f.check(/public github.com repository or directory URL/.test(control.data.reason) && malformed.data.reason === control.data.reason,
    "invalid UTF-8 gets repository format guidance");
  const repo = "acme/weekly", commit = "a".repeat(40), name = "daily-ledger";
  const source = "---\nname: daily-ledger\ndescription: Tally daily orders\n---\nList daily totals.\n";
  const revision = (sha: string, body: string) => github.revision(repo, "HEAD", sha, { "ledger/SKILL.md": body });
  revision(commit, source);
  const { data, status } = await submit({ github: "https://github.com/" + repo });
  if (status !== 200 || data.commit !== commit || data.directory !== "ledger") throw new Error("Missing pinned preview " + status);
  f.check(data.github.endsWith("/tree/" + commit) && data.name === name && !(await keys(f, prefix)).length, "preview pins without writing");
  revision("b".repeat(40), source + "Changed");
  const saved = await submit({ github: data.github, commit: data.commit, directory: data.directory }, false);
  const file = await (await blobs(f)).objects().get(prefix + name + "/SKILL.md");
  f.check(saved.status === 200 && file && Buffer.from(file.bytes).toString() === source, "confirmation retains original bytes after HEAD moved");
  const calls = githubGets.slice(start);
  f.check(calls.length === 5 && calls.every((c, i) => i === 0 ? c.path.endsWith("/commits/HEAD") && c.accept === "application/vnd.github.sha" :
    c.path.includes(commit) && c.accept === (c.path.endsWith("SKILL.md") ? "application/octet-stream" : "application/vnd.github+json")),
  "registered GitHub GETs use the selected commit and media types");
});
