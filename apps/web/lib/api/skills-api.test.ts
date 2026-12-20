import {
  LocalDirBlobStore,
  LocalDirObjectStore,
  ObjectFileSystem,
  SKILL_DISABLED_FILE,
  db,
  listZipEntries,
  readSkillReads,
  readZipEntry,
  recordSkillRead,
  tables,
} from "@waka/db";
import { inArray } from "drizzle-orm";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { availableSkillNames } from "../../agent/lib/skill-command";
import { zipFixture } from "@waka/db/testing";
import { GET as readManaged, POST as changeManaged } from "../../app/api/orgs/[orgId]/managed-skills/[name]/route";
import { GET as exportSkill } from "../../app/api/orgs/[orgId]/skills/[name]/export/route";
import { DELETE as deleteSkill, GET as getSkill, PATCH as patchSkill } from "../../app/api/orgs/[orgId]/skills/[name]/route";
import { GET as getSkillFile, PUT as putSkillFile } from "../../app/api/orgs/[orgId]/skills/[name]/file/route";
import { DELETE as deleteImportNamed, GET as getImportNamed, PATCH as patchImportNamed, POST as importRoute } from "../../app/api/orgs/[orgId]/skills/import/route";
import { GET as listRoute } from "../../app/api/orgs/[orgId]/skills/route";
import { setSessionResolverForTests } from "../auth/session-user";
import { captureProductEvents } from "../analytics/capture-fixture";
import { isTextContent } from "./skills-api";

/**
 * The Skills page's API over the team's `/team/skills/<name>/` folders: any member lists, reads and exports; an admin saves a
 * file, uploads, toggles or deletes a skill. The folders are seeded on the same store the routes use (WAKA_LOCAL_BLOB_DIR).
 */

const orgId = randomUUID();
const otherOrgId = randomUUID();
const alice = randomUUID();
const bob = randomUUID();
const carol = randomUUID();
const stranger = randomUUID();
let dir = "";
let blobs: LocalDirBlobStore;
let team: ObjectFileSystem;
let otherTeam: ObjectFileSystem;
const saved = { local: process.env.WAKA_LOCAL_BLOB_DIR, bucket: process.env.S3_BUCKET_NAME, wakaBucket: process.env.WAKA_S3_BUCKET_NAME };

const skillMd = (name: string, description: string, body: string, extra = "") => `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n${body}\n`;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "waka-skills-api-"));
  delete process.env.S3_BUCKET_NAME;
  delete process.env.WAKA_S3_BUCKET_NAME;
  process.env.WAKA_LOCAL_BLOB_DIR = dir;
  blobs = new LocalDirBlobStore(dir);
  team = new ObjectFileSystem({ scope: { kind: "org", organizationId: orgId }, blobs });
  otherTeam = new ObjectFileSystem({ scope: { kind: "org", organizationId: otherOrgId }, blobs });
  for (const [id, name] of [[alice, "Alice"], [bob, "Bob"], [carol, "Carol"], [stranger, "Sam"]] as const) {
    await db.insert(tables.user).values({ id, name, email: `${id}@example.com` });
  }
  await db.insert(tables.organization).values({ id: orgId, name: "Team", slug: `t-${orgId.slice(0, 8)}` });
  await db.insert(tables.organization).values({ id: otherOrgId, name: "Other", slug: `o-${otherOrgId.slice(0, 8)}` });
  for (const userId of [alice, bob]) await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId, role: "member" });
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: orgId, userId: carol, role: "admin" });
  await db.insert(tables.member).values({ id: randomUUID(), organizationId: otherOrgId, userId: stranger, role: "admin" });

  await team.mkdir("skills/weekly-report/scripts", { recursive: true });
  await team.writeFile("skills/weekly-report/SKILL.md", skillMd("weekly-report", "Sum the week. Use for reports.", "# Weekly\n\nRun scripts/sum."));
  await team.writeFile("skills/weekly-report/scripts/sum", "#!/bin/bash\necho sum\n");
  await team.chmod("skills/weekly-report/scripts/sum", 0o755);
  await team.writeFile("skills/weekly-report/logo.bin", new Uint8Array([0, 1, 2, 255, 254]));
  await team.mkdir("skills/daily-brief", { recursive: true });
  await team.writeFile("skills/daily-brief/SKILL.md", skillMd("daily-brief", "Brief the day.", "Say hello."));
  // Not skills: no SKILL.md, a broken one, and a name that differs from the folder.
  await team.mkdir("skills/no-skill-md", { recursive: true });
  await team.writeFile("skills/no-skill-md/notes.md", "notes");
  await team.mkdir("skills/broken", { recursive: true });
  await team.writeFile("skills/broken/SKILL.md", "# no frontmatter\n");
  await team.mkdir("skills/renamed", { recursive: true });
  await team.writeFile("skills/renamed/SKILL.md", skillMd("other-name", "x", "x"));
  await otherTeam.mkdir("skills/other-secret", { recursive: true });
  await otherTeam.writeFile("skills/other-secret/SKILL.md", skillMd("other-secret", "Another team.", "Secret."));
  await otherTeam.writeFile("skills/other-secret/key.txt", "other-team-key");
});

after(async () => {
  setSessionResolverForTests();
  for (const [key, value] of [["WAKA_LOCAL_BLOB_DIR", saved.local], ["S3_BUCKET_NAME", saved.bucket], ["WAKA_S3_BUCKET_NAME", saved.wakaBucket]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(dir, { recursive: true, force: true });
  await db.delete(tables.organization).where(inArray(tables.organization.id, [orgId, otherOrgId]));
  await db.delete(tables.user).where(inArray(tables.user.id, [alice, bob, carol, stranger]));
  await db.$client.end();
});

const asUser = (id: string | null) => setSessionResolverForTests(async () => id);
const list = () => listRoute(new Request("http://localhost/api"), { params: Promise.resolve({ orgId }) });
const detail = (name: string) => getSkill(new Request("http://localhost/api"), { params: Promise.resolve({ orgId, name }) });
const remove = (name: string) => deleteSkill(new Request("http://localhost/api", { method: "DELETE" }), { params: Promise.resolve({ orgId, name }) });
const patchRequest = (body: unknown) => new Request("http://localhost/api", {
  method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const patch = (name: string, body: unknown) => patchSkill(patchRequest(body), { params: Promise.resolve({ orgId, name }) });
const file = (name: string, path: string, extra = "") =>
  getSkillFile(new Request(`http://localhost/api?path=${encodeURIComponent(path)}${extra}`), { params: Promise.resolve({ orgId, name }) });
const errorOf = async (response: Response) => ((await response.json()) as { error: string }).error;
const dec = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const put = (name: string, path: string, body: unknown, as: string | null = carol) => {
  asUser(as);
  return putSkillFile(
    new Request(`http://localhost/api?path=${encodeURIComponent(path)}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ orgId, name }) },
  );
};
const etagOf = async (name: string, path: string) => {
  asUser(alice);
  return (await file(name, path)).headers.get("etag")!;
};
const exportOf = (name: string) => exportSkill(new Request("http://localhost/api"), { params: Promise.resolve({ orgId, name }) });
const importSkillWith = (form: FormData | string, query = "", as: string | null = carol, headers: Record<string, string> = {}) => {
  asUser(as);
  return importRoute(new Request(`http://localhost/api${query}`, { method: "POST", body: form, headers }), { params: Promise.resolve({ orgId }) });
};
type Imported = { name: string; description: string; files: Array<{ path: string; size: number }>; skipped: string[] };
const zipForm = (entries: Parameters<typeof zipFixture>[0]) => {
  const form = new FormData();
  form.append("zip", new File([zipFixture(entries)], "skill.zip", { type: "application/zip" }));
  return form;
};
const folderForm = (files: Record<string, string | Uint8Array>) => {
  const form = new FormData();
  for (const [path, data] of Object.entries(files)) form.append("file", new File([data as BlobPart], path));
  return form;
};
/** The test's own filesystem remembers for a few seconds that a path was empty, and the routes write through another one. */
const has = async (path: string) => {
  team.forgetCached();
  return team.exists(path);
};
const rawOf = async (path: string) => dec(await team.readFileBuffer(path));
const modeOf = async (path: string) => (await team.stat(path)).mode & 0o777;

describe("skills api", () => {
  it("lists only the valid folders, by name, with their description, modified time, file count and file paths", async () => {
    asUser(alice);
    const response = await list();
    assert.equal(response.status, 200);
    const body = (await response.json()) as { skills: Array<{ name: string; description: string; enabled: boolean; updatedAt: string; files: number; paths: string[] }> };
    assert.deepEqual(body.skills.map(({ name, description, enabled, files, paths }) => ({ name, description, enabled, files, paths })), [
      { name: "daily-brief", description: "Brief the day.", enabled: true, files: 1, paths: ["SKILL.md"] },
      { name: "weekly-report", description: "Sum the week. Use for reports.", enabled: true, files: 3, paths: ["SKILL.md", "logo.bin", "scripts/sum"] },
    ]);
    for (const skill of body.skills) assert.ok(!Number.isNaN(new Date(skill.updatedAt).getTime()) && new Date(skill.updatedAt).toISOString() === skill.updatedAt);
    // Another team's skill is not in this team's list, and a second member sees the same list.
    asUser(bob);
    assert.deepEqual(((await (await list()).json()) as { skills: unknown[] }).skills, body.skills);
  });

  it("answers 401 without a session and 404 to someone who is not a member of the team", async () => {
    asUser(null);
    assert.equal((await list()).status, 401);
    assert.equal((await detail("weekly-report")).status, 401);
    assert.equal((await file("weekly-report", "scripts/sum")).status, 401);
    asUser(stranger);
    for (const response of [await list(), await detail("weekly-report"), await file("weekly-report", "scripts/sum")]) {
      assert.equal(response.status, 404);
      assert.equal(await errorOf(response), "not_found");
    }
  });

  it("reads one skill: the body without the frontmatter, and every file including SKILL.md", async () => {
    asUser(alice);
    const response = await detail("weekly-report");
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), ["description", "enabled", "files", "instructions", "name", "reads", "updatedAt"]);
    assert.deepEqual(body.reads, { count: 0, lastReadAt: null });
    assert.equal(body.name, "weekly-report");
    assert.equal(body.description, "Sum the week. Use for reports.");
    assert.equal((body.instructions as string).trim(), "# Weekly\n\nRun scripts/sum.");
    assert.ok(!(body.instructions as string).includes("---"));
    const files = body.files as Array<{ path: string; size: number }>;
    assert.deepEqual(files.map((file) => file.path), ["SKILL.md", "logo.bin", "scripts/sum"]);
    assert.deepEqual(files.slice(1), [
      { path: "logo.bin", size: 5 },
      { path: "scripts/sum", size: 21 },
    ]);
    assert.ok(files[0]!.size > 0);
    assert.deepEqual(
      ((await (await detail("daily-brief")).json()) as { files: Array<{ path: string }> }).files.map((file) => file.path),
      ["SKILL.md"],
    );
  });

  it("answers 404 for a name that is no valid skill folder", async () => {
    asUser(alice);
    for (const name of ["nope", "no-skill-md", "broken", "renamed", "other-secret", "Weekly-Report", "..", "weekly-report/scripts"]) {
      const response = await detail(name);
      assert.equal(response.status, 404, name);
      assert.equal(await errorOf(response), "not_found");
    }
  });

  it("lets admins delete a valid skill and all objects under its folder", async () => {
    const name = "to-delete";
    const root = `skills/${name}`;
    await team.mkdir(`${root}/scripts`, { recursive: true });
    await team.writeFile(`${root}/SKILL.md`, skillMd(name, "Temporary skill.", "Body."));
    await team.writeFile(`${root}/scripts/run`, "echo run");
    await team.writeFile(`${root}/${SKILL_DISABLED_FILE}`, "");
    asUser(alice);
    const refused = await remove(name);
    assert.equal(refused.status, 403);
    assert.equal(await errorOf(refused), "forbidden_role");
    assert.ok(await has(root));

    asUser(carol);
    const deleted = await remove(name);
    assert.equal(deleted.status, 200);
    assert.deepEqual(await deleted.json(), { ok: true });
    const keys = [];
    for await (const { key } of blobs.objects().list(`${orgId}/team/${root}/`)) keys.push(key);
    assert.deepEqual(keys, []);
    for (const missing of [name, "broken", "other-secret"]) {
      const response = await remove(missing);
      assert.equal(response.status, 404);
      assert.equal(await errorOf(response), "not_found");
    }
    assert.ok(await has("skills/broken/SKILL.md"));
  });

  it("lets admins toggle skills while members can still list, read and export them", async t => {
    const events = captureProductEvents(t);
    const name = "daily-brief";
    asUser(alice);
    const refused = await patch(name, { enabled: false });
    assert.equal(refused.status, 403);
    assert.equal(await errorOf(refused), "forbidden_role");

    asUser(carol);
    for (const body of [null, {}, { enabled: "false" }]) {
      const invalid = await patch(name, body);
      assert.equal(invalid.status, 400);
      assert.equal(await errorOf(invalid), "invalid_input");
    }
    for (const missing of ["nope", "broken", "other-secret"]) {
      const response = await patch(missing, { enabled: false });
      assert.equal(response.status, 404);
      assert.equal(await errorOf(response), "not_found");
    }

    const limit = t.mock.property(process, "env", { ...process.env, FILE_MAX_PATHS: "1" });
    const full = await patch(name, { enabled: false });
    limit.mock.restore();
    assert.equal(full.status, 413);
    assert.equal(await errorOf(full), "path_limit_exceeded");
    assert.equal(await has(`skills/${name}/${SKILL_DISABLED_FILE}`), false);
    await events.none();
    let previous = true;
    const marker = `skills/${name}/${SKILL_DISABLED_FILE}`;
    for (const enabled of [false, false, true, true]) {
      asUser(carol);
      const response = await patch(name, { enabled });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { enabled });
      if (enabled !== previous) {
        const event = await events.next();
        assert.equal(event.event, "waka_skill_state_changed");
        assert.equal(event.distinct_id, carol);
        assert.equal(event.properties.action, enabled ? "enable" : "disable");
        assert.equal(event.properties.source_kind, "team");
        assert.ok(!JSON.stringify(event.properties).includes(name));
      } else {
        await events.none();
      }
      previous = enabled;
      assert.equal(await has(marker), !enabled);
      if (!enabled) assert.equal(await rawOf(marker), "");

      asUser(bob);
      const { skills } = await (await list()).json() as { skills: Array<{ name: string; enabled: boolean; paths: string[] }> };
      const entry = skills.find((skill) => skill.name === name);
      assert.equal(entry?.enabled, enabled);
      assert.deepEqual(entry?.paths, ["SKILL.md"]);
      const skill = await (await detail(name)).json() as { enabled: boolean; files: Array<{ path: string }> };
      assert.equal(skill.enabled, enabled);
      assert.deepEqual(skill.files.map(({ path }) => path), ["SKILL.md"]);
    }

    asUser(carol);
    assert.equal((await patch(name, { enabled: false })).status, 200);
    asUser(bob);
    try {
      assert.equal((await file(name, SKILL_DISABLED_FILE)).status, 404);
      assert.equal((await file(name, "SKILL.md")).status, 200);
      const exported = await exportOf(name);
      assert.equal(exported.status, 200);
      assert.deepEqual(listZipEntries(new Uint8Array(await exported.arrayBuffer())).map(({ path }) => path), [`${name}/SKILL.md`]);
    } finally {
      asUser(carol);
      assert.equal((await patch(name, { enabled: true })).status, 200);
    }
  });

  it("serves a listed file as text, and a binary file or download=1 as an attachment", async () => {
    asUser(alice);
    const text = await file("weekly-report", "scripts/sum");
    assert.equal(text.status, 200);
    assert.equal(await text.text(), "#!/bin/bash\necho sum\n");
    assert.equal(text.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(text.headers.get("content-disposition"), null);
    assert.equal(text.headers.get("x-content-type-options"), "nosniff");
    assert.equal(text.headers.get("cache-control"), "private, no-store");

    const download = await file("weekly-report", "scripts/sum", "&download=1");
    assert.equal(download.status, 200);
    assert.equal(download.headers.get("content-disposition"), `attachment; filename="sum"; filename*=UTF-8''sum`);

    const binary = await file("weekly-report", "logo.bin");
    assert.equal(binary.status, 200);
    assert.equal(binary.headers.get("content-type"), "application/octet-stream");
    assert.match(binary.headers.get("content-disposition") ?? "", /^attachment; filename="logo\.bin"/);
    assert.deepEqual([...new Uint8Array(await binary.arrayBuffer())], [0, 1, 2, 255, 254]);
  });

  it("counts how often Waka read a skill from the agent's counter, which lives outside the team's space", async () => {
    asUser(alice);
    await recordSkillRead(blobs.objects(), orgId, "daily-brief", new Date("2026-11-17T01:02:03.000Z"));
    await recordSkillRead(blobs.objects(), orgId, "daily-brief", new Date("2026-11-17T04:05:06.000Z"));
    const body = (await (await detail("daily-brief")).json()) as { reads: unknown };
    assert.deepEqual(body.reads, { count: 2, lastReadAt: "2026-11-17T04:05:06.000Z" });
    assert.deepEqual(await readSkillReads(blobs.objects(), orgId, "weekly-report"), { count: 0, lastReadAt: null });
    // It is not a file of the team's space, so it is not one of the skill's files.
    assert.deepEqual(((await (await detail("daily-brief")).json()) as { files: Array<{ path: string }> }).files.map((f) => f.path), ["SKILL.md"]);
    assert.equal(await has("/meta"), false);
  });

  it("sends a file's etag, which changes when the file does", async () => {
    asUser(alice);
    const first = (await file("weekly-report", "scripts/sum")).headers.get("etag");
    assert.match(first ?? "", /^"[0-9a-f]{32}"$/);
    assert.equal((await file("weekly-report", "scripts/sum")).headers.get("etag"), first);
    assert.notEqual((await file("weekly-report", "logo.bin")).headers.get("etag"), first);
    assert.equal((await file("weekly-report", "scripts/sum", "&download=1")).headers.get("etag"), first);
  });

  it("refuses a path that is not one of the folder's files", async () => {
    asUser(alice);
    const paths: Array<[string, string]> = [
      ["weekly-report", "scripts/missing"],
      ["weekly-report", "scripts"],
      ["weekly-report", "./scripts/sum"],
      ["weekly-report", "scripts//sum"],
      ["weekly-report", "../daily-brief/SKILL.md"],
      ["weekly-report", "../other/SKILL.md"],
      ["weekly-report", "/etc/passwd"],
      ["weekly-report", "/team/skills/daily-brief/SKILL.md"],
      ["weekly-report", "scripts/../../daily-brief/SKILL.md"],
      ["weekly-report", "../../other-secret/key.txt"],
      ["other-secret", "key.txt"],
      ["no-skill-md", "notes.md"],
      ["broken", "SKILL.md"],
      ["nope", "scripts/sum"],
    ];
    for (const [name, path] of paths) {
      const response = await file(name, path);
      assert.equal(response.status, 404, `${name} ${path}`);
      assert.equal(await errorOf(response), "not_found");
    }
    const missing = await getSkillFile(new Request("http://localhost/api"), { params: Promise.resolve({ orgId, name: "weekly-report" }) });
    assert.equal(missing.status, 400);
  });

  it("tells text from binary content", () => {
    assert.equal(isTextContent(new TextEncoder().encode("echo 你好\n")), true);
    assert.equal(isTextContent(new Uint8Array([104, 0, 105])), false);
    assert.equal(isTextContent(new Uint8Array([0xff, 0xfe, 0xfd])), false);
  });
});

describe("saving a skill's file", () => {
  const create = async (name: string, extra: Record<string, string | Uint8Array> = {}) => {
    await team.mkdir(`skills/${name}/scripts`, { recursive: true });
    await team.writeFile(`skills/${name}/SKILL.md`, skillMd(name, "Edit me.", "Old body."));
    await team.writeFile(`skills/${name}/scripts/run`, "#!/bin/bash\necho one\n");
    await team.chmod(`skills/${name}/scripts/run`, 0o755);
    await team.writeFile(`skills/${name}/notes.txt`, "notes v1\n");
    await team.writeFile(`skills/${name}/blob.bin`, new Uint8Array([0, 1, 2]));
    for (const [path, data] of Object.entries(extra)) await team.writeFile(`skills/${name}/${path}`, data);
  };

  it("needs an admin: a member gets 403, a stranger 404, no session 401, and nothing is written", async () => {
    await create("guarded");
    const etag = await etagOf("guarded", "notes.txt");
    const before = await rawOf("skills/guarded/notes.txt");
    assert.equal((await put("guarded", "notes.txt", { content: "x", etag }, alice)).status, 403);
    assert.equal(await errorOf(await put("guarded", "notes.txt", { content: "x", etag }, bob)), "forbidden_role");
    assert.equal((await put("guarded", "notes.txt", { content: "x", etag }, stranger)).status, 404);
    assert.equal((await put("guarded", "notes.txt", { content: "x", etag }, null)).status, 401);
    assert.equal(await rawOf("skills/guarded/notes.txt"), before);
  });

  it("rejects a body without content and etag, and a request without a path", async () => {
    await create("shape");
    for (const body of [null, {}, { content: "x" }, { etag: "e" }, { content: 1, etag: "e" }, { content: "x", etag: "" }]) {
      const response = await put("shape", "notes.txt", body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.equal(await errorOf(response), "invalid_input");
    }
    asUser(carol);
    const noPath = await putSkillFile(new Request("http://localhost/api", { method: "PUT", body: JSON.stringify({ content: "x", etag: "e" }) }), { params: Promise.resolve({ orgId, name: "shape" }) });
    assert.equal(noPath.status, 400);
  });

  it("only edits a file the folder lists: an unknown skill, a missing path, a directory or an escaping path is 404", async () => {
    await create("only-listed");
    const etag = await etagOf("only-listed", "notes.txt");
    for (const [name, path] of [
      ["nope", "notes.txt"],
      ["only-listed", "new.txt"],
      ["only-listed", "scripts"],
      ["only-listed", "../guarded/notes.txt"],
      ["only-listed", "/etc/passwd"],
      ["no-skill-md", "notes.md"],
      ["other-secret", "key.txt"],
    ] as const) {
      const response = await put(name, path, { content: "x", etag });
      assert.equal(response.status, 404, `${name} ${path}`);
      assert.equal(await errorOf(response), "not_found");
    }
    assert.equal(await has("skills/only-listed/new.txt"), false);
  });

  it("does not edit a file that is not text", async () => {
    await create("binary");
    const etag = await etagOf("binary", "blob.bin");
    const response = await put("binary", "blob.bin", { content: "text now", etag });
    assert.equal(response.status, 400);
    assert.equal(await errorOf(response), "not_text");
    assert.deepEqual([...(await team.readFileBuffer("skills/binary/blob.bin"))], [0, 1, 2]);
    const text = await put("binary", "notes.txt", { content: "a\0b", etag: await etagOf("binary", "notes.txt") });
    assert.equal(await errorOf(text), "not_text");
  });

  it("limits a file to 1MB and SKILL.md to 64KB", async () => {
    await create("limits");
    const notes = await etagOf("limits", "notes.txt");
    const big = await put("limits", "notes.txt", { content: "a".repeat(1024 * 1024 + 1), etag: notes });
    assert.equal(big.status, 413);
    assert.equal(await errorOf(big), "too_large");
    assert.equal((await put("limits", "notes.txt", { content: "a".repeat(1024 * 1024), etag: notes })).status, 200);
    const md = await etagOf("limits", "SKILL.md");
    const long = await put("limits", "SKILL.md", { content: skillMd("limits", "d", "b".repeat(64 * 1024)), etag: md });
    assert.equal(long.status, 413);
    assert.equal(await errorOf(long), "too_large");
    assert.match(await rawOf("skills/limits/SKILL.md"), /Old body\./);
  });

  it("refuses a SKILL.md that would stop being a skill, with the validator's reason, and writes nothing", async () => {
    await create("valid-md");
    const etag = await etagOf("valid-md", "SKILL.md");
    const before = await rawOf("skills/valid-md/SKILL.md");
    for (const [content, reason] of [
      ["# no frontmatter\n", /must start with YAML frontmatter/],
      [skillMd("renamed", "d", "b"), /name "renamed" must match the folder name "valid-md"/],
      ["---\nname: valid-md\n---\nbody\n", /needs a description/],
    ] as const) {
      const response = await put("valid-md", "SKILL.md", { content, etag });
      assert.equal(response.status, 400);
      const body = (await response.json()) as { error: string; reason: string };
      assert.equal(body.error, "invalid_skill_file");
      assert.match(body.reason, reason);
    }
    assert.equal(await rawOf("skills/valid-md/SKILL.md"), before);
    // Other files are not checked as skill files.
    assert.equal((await put("valid-md", "notes.txt", { content: "---\nnot a skill\n", etag: await etagOf("valid-md", "notes.txt") })).status, 200);
  });

  it("writes only a file that still has the etag the editor read: a stale etag is 409 and nothing is written", async () => {
    await create("stale");
    const first = await etagOf("stale", "notes.txt");
    await team.writeFile("skills/stale/notes.txt", "changed by chat\n");
    const refused = await put("stale", "notes.txt", { content: "editor text\n", etag: first });
    assert.equal(refused.status, 409);
    assert.equal(await errorOf(refused), "conflict");
    assert.equal(await rawOf("skills/stale/notes.txt"), "changed by chat\n");
    // Reading again gives the current etag, and that one saves.
    const second = await etagOf("stale", "notes.txt");
    assert.notEqual(second, first);
    assert.equal((await put("stale", "notes.txt", { content: "editor text\n", etag: second })).status, 200);
    // The etag the first save returned is consumed: saving again with the old one conflicts.
    assert.equal((await put("stale", "notes.txt", { content: "again\n", etag: second })).status, 409);
    assert.equal(await rawOf("skills/stale/notes.txt"), "editor text\n");
  });

  it("saves, answers the new etag, keeps the file's mode, and the change shows in the list and the detail", async () => {
    await create("saved");
    const etag = await etagOf("saved", "scripts/run");
    assert.equal(await modeOf("skills/saved/scripts/run"), 0o755);
    const response = await put("saved", "scripts/run", { content: "#!/bin/bash\necho two\n", etag });
    assert.equal(response.status, 200);
    const body = (await response.json()) as { etag: string };
    assert.deepEqual(Object.keys(body), ["etag"]);
    assert.notEqual(body.etag, etag);
    assert.equal(await rawOf("skills/saved/scripts/run"), "#!/bin/bash\necho two\n");
    assert.equal(await modeOf("skills/saved/scripts/run"), 0o755);
    // The answer's etag is the one the next read sends, so the editor can save again without reading.
    assert.equal(await etagOf("saved", "scripts/run"), body.etag);
    assert.equal((await put("saved", "scripts/run", { content: "#!/bin/bash\necho three\n", etag: body.etag })).status, 200);

    const md = await put("saved", "SKILL.md", { content: skillMd("saved", "New description.", "New body."), etag: await etagOf("saved", "SKILL.md") });
    assert.equal(md.status, 200);
    asUser(alice);
    const one = (await (await detail("saved")).json()) as { description: string; instructions: string };
    assert.equal(one.description, "New description.");
    assert.equal(one.instructions.trim(), "New body.");
    const listed = ((await (await list()).json()) as { skills: Array<{ name: string; description: string }> }).skills.find((skill) => skill.name === "saved");
    assert.equal(listed?.description, "New description.");
  });
});

describe("importing a skill", () => {
  const md = (name: string, body = "Do it.") => skillMd(name, `The ${name} skill.`, body);
  const filesOf = (result: Imported) => result.files.map((file) => file.path);

  it("needs an admin and a multipart body with exactly one of zip and file", async () => {
    const form = () => zipForm([{ path: "SKILL.md", data: md("needs-admin") }]);
    assert.equal((await importSkillWith(form(), "", alice)).status, 403);
    assert.equal((await importSkillWith(form(), "", stranger)).status, 404);
    assert.equal((await importSkillWith(form(), "", null)).status, 401);
    assert.equal(await has("skills/needs-admin"), false);

    const empty = await importSkillWith(new FormData());
    assert.equal(empty.status, 400);
    assert.equal(await errorOf(empty), "invalid_input");
    const both = folderForm({ "SKILL.md": md("needs-admin") });
    both.append("zip", new File([new Uint8Array([1])], "x.zip"));
    assert.equal((await importSkillWith(both)).status, 400);
    const text = new FormData();
    text.append("zip", "not a file");
    assert.equal((await importSkillWith(text)).status, 400);
    const notForm = await importSkillWith(JSON.stringify({ zip: "x" }), "", carol, { "content-type": "application/json" });
    assert.equal(notForm.status, 400);
    assert.equal(await errorOf(notForm), "invalid_input");
    const huge = await importSkillWith(form(), "", carol, { "content-length": String(50 * 1024 * 1024) });
    assert.equal(huge.status, 413);
  });

  it("imports a ZIP with SKILL.md at its root, or inside its one folder", async () => {
    const root = await importSkillWith(zipForm([
      { path: "SKILL.md", data: md("zip-root") },
      { path: "references/guide.md", data: "guide" },
    ]));
    assert.equal(root.status, 200);
    const result = (await root.json()) as Imported;
    assert.deepEqual(result, {
      name: "zip-root",
      description: "The zip-root skill.",
      scripts: [],
      files: [
        { path: "SKILL.md", size: Buffer.byteLength(md("zip-root")) },
        { path: "references/guide.md", size: 5 },
      ],
      skipped: [],
    });
    assert.equal(await rawOf("skills/zip-root/references/guide.md"), "guide");

    const folder = await importSkillWith(zipForm([
      { path: "whatever-name", directory: true },
      { path: "whatever-name/SKILL.md", data: md("zip-folder") },
      { path: "whatever-name/scripts/run.sh", data: "#!/bin/sh\necho hi\n" },
    ]));
    assert.equal(folder.status, 200);
    const inner = (await folder.json()) as Imported;
    // The skill is named by SKILL.md, not by the zip's folder.
    assert.equal(inner.name, "zip-folder");
    assert.deepEqual(filesOf(inner), ["SKILL.md", "scripts/run.sh"]);
    assert.equal(await rawOf("skills/zip-folder/scripts/run.sh"), "#!/bin/sh\necho hi\n");
    // It is a skill now: any member sees it.
    asUser(bob);
    assert.deepEqual(((await (await detail("zip-folder")).json()) as { files: Array<{ path: string }> }).files.map((f) => f.path), ["SKILL.md", "scripts/run.sh"]);
  });

  it("imports the files of a picked folder, whose first path segment is the folder's own name", async () => {
    const response = await importSkillWith(folderForm({
      "picked/SKILL.md": md("picked"),
      "picked/scripts/go": "#!/bin/bash\necho go\n",
      "picked/assets/logo.bin": new Uint8Array([0, 255, 1]),
    }));
    assert.equal(response.status, 200);
    const result = (await response.json()) as Imported;
    assert.equal(result.name, "picked");
    assert.deepEqual(filesOf(result), ["SKILL.md", "assets/logo.bin", "scripts/go"]);
    assert.deepEqual([...(await team.readFileBuffer("skills/picked/assets/logo.bin"))], [0, 255, 1]);

    // Files with no shared folder name are the skill's own top level.
    const flat = await importSkillWith(folderForm({ "SKILL.md": md("picked-flat"), "extra.txt": "x" }));
    assert.equal(flat.status, 200);
    assert.deepEqual(filesOf((await flat.json()) as Imported), ["SKILL.md", "extra.txt"]);
    // A picked folder that holds one skill folder is that skill.
    const parent = await importSkillWith(folderForm({ "skills/picked-parent/SKILL.md": md("picked-parent"), "skills/picked-parent/a.txt": "a" }));
    assert.equal(parent.status, 200);
    assert.deepEqual(filesOf((await parent.json()) as Imported), ["SKILL.md", "a.txt"]);
  });

  it("preserves external fields and reports dependencies and executable files before import", async () => {
    const source = skillMd("external-skill", "external", "Use Gmail.", "version: 1\nmetadata:\n  flags: [one]\n  waka-connectors: gmail\n");
    const files = [
      { path: "SKILL.md", data: source }, { path: "scripts/data", data: "x" },
      { path: "process.PY", data: "pass" }, { path: "start", data: "#!/bin/sh\nexit" },
      { path: "tool", mode: 0o100755, data: "x" }, { path: "notes.txt", data: "plain" },
    ];
    const response = await importSkillWith(zipForm(files), "?dryRun=1");
    assert.equal(response.status, 200);
    const preview = await response.json();
    assert.deepEqual(preview.ignoredFields, ["version", "metadata.flags"]);
    assert.deepEqual(preview.connectors, ["gmail"]);
    assert.deepEqual(preview.scripts, ["process.PY", "scripts/data", "start", "tool"]);
    assert.equal((await importSkillWith(zipForm(files))).status, 200);
    assert.equal(await rawOf("skills/external-skill/SKILL.md"), source);
    const installed = await (await detail("external-skill")).json();
    assert.deepEqual(installed.ignoredFields, preview.ignoredFields);
    assert.deepEqual(installed.connectors, preview.connectors);
  });

  it("checks without writing on dryRun=1 and answers what the real import answers", async () => {
    const entries = [
      { path: "dry/SKILL.md", data: md("dry-run") },
      { path: "dry/.DS_Store", data: "junk" },
      { path: "dry/a.txt", data: "a" },
    ];
    const dry = await importSkillWith(zipForm(entries), "?dryRun=1");
    assert.equal(dry.status, 200);
    const checked = (await dry.json()) as Imported;
    assert.equal(await has("skills/dry-run"), false);
    const real = (await (await importSkillWith(zipForm(entries))).json()) as Imported;
    assert.deepEqual(real, checked);
    assert.equal(await has("skills/dry-run"), true);
    // A collision is shown in preview and requires explicit replacement at confirmation.
    const again = await importSkillWith(zipForm(entries), "?dryRun=1");
    assert.equal(again.status, 200);
    assert.equal((await again.json()).exists, true);
    const bad = await importSkillWith(zipForm([{ path: "SKILL.md", data: "# nope" }]), "?dryRun=1");
    assert.equal(bad.status, 400);
  });

  it("holds exactly one skill: SKILL.md at the top, or at the top of the one folder", async () => {
    const cases: Array<[string, Parameters<typeof zipFixture>[0], RegExp]> = [
      ["no SKILL.md", [{ path: "a.txt", data: "a" }], /there is no SKILL\.md/],
      ["only junk", [{ path: ".DS_Store", data: "j" }], /there is no SKILL\.md/],
      ["too deep", [{ path: "a/b/SKILL.md", data: md("deep") }], /at the top level of the upload/],
      ["two skills", [{ path: "a/SKILL.md", data: md("one") }, { path: "b/SKILL.md", data: md("two") }], /holds 2 skills \(a\/SKILL\.md, b\/SKILL\.md\)/],
      ["a file beside the folder", [{ path: "a/SKILL.md", data: md("beside") }, { path: "README.md", data: "r" }], /at the top level of the upload/],
    ];
    for (const [label, entries, reason] of cases) {
      const response = await importSkillWith(zipForm(entries));
      assert.equal(response.status, 400, label);
      const body = (await response.json()) as { error: string; reason: string };
      assert.equal(body.error, "invalid_input", label);
      assert.match(body.reason, reason, label);
    }
    // The same rule for a picked folder holding two skills.
    const picked = await importSkillWith(folderForm({ "all/a/SKILL.md": md("one"), "all/b/SKILL.md": md("two") }));
    assert.equal(picked.status, 400);
    assert.match(((await picked.json()) as { reason: string }).reason, /holds 2 skills/);
    assert.equal(await has("skills/one"), false);
    assert.equal(await has("skills/beside"), false);
  });

  it("skips junk and symlinks and lists them", async () => {
    const response = await importSkillWith(zipForm([
      { path: "junky/SKILL.md", data: md("junky") },
      { path: "junky/.DS_Store", data: "j" },
      { path: "junky/Thumbs.db", data: "j" },
      { path: "junky/.hidden", data: "j" },
      { path: "junky/.git/config", data: "j" },
      { path: "junky/node_modules/pkg/index.js", data: "j" },
      { path: "junky/__pycache__/a.cpython-312.pyc", data: "j" },
      { path: "junky/lib/mod.pyc", data: "j" },
      { path: "junky/link", data: "SKILL.md", mode: 0o120777 },
      { path: "junky/keep.txt", data: "keep" },
      { path: "__MACOSX/junky/._SKILL.md", data: "j" },
    ]));
    assert.equal(response.status, 200);
    const result = (await response.json()) as Imported;
    assert.deepEqual(filesOf(result), ["SKILL.md", "keep.txt"]);
    assert.deepEqual([...result.skipped].sort(), [
      ".DS_Store",
      ".git/config",
      ".hidden",
      "Thumbs.db",
      "__MACOSX/junky/._SKILL.md",
      "__pycache__/a.cpython-312.pyc",
      "lib/mod.pyc",
      "link",
      "node_modules/pkg/index.js",
    ]);
    assert.equal(await has("skills/junky/.DS_Store"), false);
    assert.equal(await has("skills/junky/link"), false);
  });

  it("refuses a SKILL.md that is not a valid skill file, and a built-in skill's name", async () => {
    const cases: Array<[string, string, RegExp]> = [
      ["no frontmatter", "# nope\n", /must start with YAML frontmatter/],
      ["no name", "---\ndescription: d\n---\nb\n", /needs a name/],
      ["bad name", skillMd("Bad Name", "d", "b"), /must be 1-64 lowercase letters/],
      ["no description", "---\nname: no-desc\n---\nb\n", /needs a description/],
    ];
    for (const [label, content, reason] of cases) {
      const response = await importSkillWith(zipForm([{ path: "SKILL.md", data: content }]));
      assert.equal(response.status, 400, label);
      const body = (await response.json()) as { error: string; reason: string };
      assert.equal(body.error, "invalid_skill_file", label);
      assert.match(body.reason, reason, label);
    }
    const binary = await importSkillWith(zipForm([{ path: "SKILL.md", data: new Uint8Array([0xff, 0xfe, 0xfd]) }]));
    assert.equal(await errorOf(binary), "invalid_skill_file");

    const reserved = await importSkillWith(zipForm([{ path: "SKILL.md", data: md("skill-creator") }]));
    assert.equal(reserved.status, 400);
    assert.deepEqual(await reserved.json(), {
      error: "name_reserved",
      reason: '"skill-creator" is the name of a built-in skill; change name in SKILL.md',
      name: "skill-creator",
    });
    assert.equal(await has("skills/skill-creator"), false);
  });

  it("without confirmation, preserves every folder of that name: a skill, a broken folder or one that is not a skill is 409", async () => {
    const before = await rawOf("skills/weekly-report/SKILL.md");
    const sizes = (await team.listFilesUnder("skills/weekly-report/")).map((row) => `${row.path}:${row.size}`);
    for (const name of ["weekly-report", "broken", "no-skill-md"]) {
      const content = md(name, "Replaced!");
      const response = await importSkillWith(zipForm([{ path: "SKILL.md", data: content }, { path: "extra.txt", data: "new" }]));
      assert.equal(response.status, 409, name);
      assert.equal(((await response.json()) as { error: string; name: string }).error, "skill_exists");
      assert.equal(await has(`skills/${name}/extra.txt`), false);
    }
    assert.equal(await rawOf("skills/weekly-report/SKILL.md"), before);
    assert.deepEqual((await team.listFilesUnder("skills/weekly-report/")).map((row) => `${row.path}:${row.size}`), sizes);
    assert.equal(await rawOf("skills/broken/SKILL.md"), "# no frontmatter\n");
    // The same name in another team is no conflict: the folder is the actor's own team's.
    const other = await otherTeam.exists("skills/other-secret");
    assert.equal(other, true);
  });

  it("preserves the entire old package after a failed replacement, then installs the confirmed package with its original switch", async (t) => {
    const root = "skills/replacement";
    await team.mkdir(root + "/empty", { recursive: true });
    await team.chmod(root + "/empty", 0o750);
    await team.mkdir(root + "/was-dir", { recursive: true });
    const old = md("replacement", "Old body");
    await team.writeFile(root + "/SKILL.md", old);
    await team.writeFile(root + "/was-dir/extra", "old extra");
    await team.writeFile(root + "/was-file", "old file");
    await team.chmod(root + "/was-file", 0o751);
    await team.writeFile(root + "/.disabled", "keep marker");
    await team.chmod(root + "/.disabled", 0o600);
    const replacement = () => {
      const form = folderForm({ "SKILL.md": md("replacement", "New body"), "was-dir": "now a file", "was-file/new": "new child", ".disabled": "untrusted" });
      form.append("overwrite", "1");
      return form;
    };
    const original = ObjectFileSystem.prototype.writeFile;
    const fail = t.mock.method(ObjectFileSystem.prototype, "writeFile", async function (this: ObjectFileSystem, ...args: Parameters<typeof original>) {
      if (args[0].endsWith("/SKILL.md")) throw new Error("failed to publish");
      await original.apply(this, args);
    });
    assert.equal((await importSkillWith(replacement())).status, 500);
    fail.mock.restore();
    assert.equal(await rawOf(root + "/SKILL.md"), old);
    assert.equal(await rawOf(root + "/was-dir/extra"), "old extra");
    assert.equal(await rawOf(root + "/was-file"), "old file");
    assert.equal(await modeOf(root + "/was-file"), 0o751);
    assert.equal(await modeOf(root + "/empty"), 0o750);
    assert.equal(await has(root + "/was-file/new"), false);
    assert.equal((await importSkillWith(replacement())).status, 200);
    team.forgetCached();
    assert.equal(await rawOf(root + "/SKILL.md"), md("replacement", "New body"));
    assert.equal(await rawOf(root + "/was-dir"), "now a file");
    assert.equal(await rawOf(root + "/was-file/new"), "new child");
    assert.equal(await has(root + "/empty"), false);
    assert.equal(await rawOf(root + "/.disabled"), "keep marker");
    assert.equal(await modeOf(root + "/.disabled"), 0o600);
    for (const name of ["broken", "skill-creator", "aisa"]) {
      const form = folderForm({ "SKILL.md": md(name) });
      form.append("overwrite", "1");
      assert.equal((await importSkillWith(form)).status, name === "broken" ? 409 : 400);
    }
  });

  it("rolls back even if removal of an obsolete file fails after publishing SKILL.md", async (t) => {
    const name = "late-failure";
    const root = "skills/" + name;
    await team.mkdir(root, { recursive: true });
    await team.writeFile(root + "/SKILL.md", md(name));
    await team.writeFile(root + "/a", "saved");
    await team.writeFile(root + "/b", "saved");
    const original = LocalDirObjectStore.prototype.delete;
    t.mock.method(LocalDirObjectStore.prototype, "delete", async function (this: LocalDirObjectStore, key: string) {
      if (key.endsWith(root + "/b")) throw new Error("could not remove b");
      return original.call(this, key);
    });
    const form = folderForm({ "SKILL.md": md(name, "new body"), "new/data": "new" });
    form.append("overwrite", "1");
    assert.equal((await importSkillWith(form)).status, 500);
    assert.equal(await rawOf(root + "/SKILL.md"), md(name));
    assert.equal(await rawOf(root + "/a"), "saved");
    assert.equal(await rawOf(root + "/b"), "saved");
    assert.equal(await has(root + "/new"), false);
  });

  it("refuses competing console writes until the same skill finishes publishing", async (t) => {
    const name = "concurrent-import";
    const original = ObjectFileSystem.prototype.writeFile;
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    t.mock.method(ObjectFileSystem.prototype, "writeFile", async function (this: ObjectFileSystem, ...args: Parameters<typeof original>) {
      if (args[0].endsWith(name + "/first")) {
        entered.resolve();
        await resume.promise;
      }
      return original.apply(this, args);
    });
    const first = importSkillWith(folderForm({ "SKILL.md": md(name), first: "first" }));
    try {
      await entered.promise;
      const form = folderForm({ "SKILL.md": md(name, "second"), second: "second" });
      form.append("overwrite", "1");
      assert.equal((await importSkillWith(form)).status, 409);
      assert.equal((await remove(name)).status, 409);
      assert.equal((await patch(name, { enabled: false })).status, 409);
      assert.equal((await put(name, "SKILL.md", { content: md(name), etag: "stale" })).status, 409);
    } finally {
      resume.resolve();
    }
    assert.equal((await first).status, 200);
    assert.equal(await rawOf("skills/" + name + "/first"), "first");
    assert.equal(await has("skills/" + name + "/second"), false);
  });

  it("discovers a slash ref, selects one package, and installs exactly the previewed commit after a branch moves", async (t) => {
    const commit = "1".repeat(40);
    const api = "https://api.github.com/repos/example/skills";
    const github = "https://github.com/example/skills";
    const raw = `https://raw.githubusercontent.com/example/skills/${commit}/packs/`;
    const data: Record<string, string> = { "SKILL.md": md("from-github"), "run.sh": "run", "nested/SKILL.md": md("other"), ".agents/skills/hidden/SKILL.md": md("hidden") };
    const entries = Object.entries(data).map(([path, text]) => ({
      path, type: "blob", mode: "100644", size: Buffer.byteLength(text),
      sha: createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex"),
    }));
    let moved = false;
    let listed = 0;
    const fetched: string[] = [];
    const fetchMock = t.mock.method(globalThis, "fetch", async (input: string, options: RequestInit) => {
      assert.equal(options.redirect, "error");
      if (input === api + "/commits/feature") return new Response(null, { status: 422 });
      if (input === api + "/commits/feature%2Fweekly") {
        assert.equal(moved, false, "only an initial preview resolves the branch");
        return new Response(commit);
      }
      if (input === api + "/git/trees/" + commit + "%3Apacks?recursive=1") {
        listed++;
        return Response.json({ tree: entries, truncated: false });
      }
      assert.ok(input.startsWith(raw));
      const path = input.slice(raw.length);
      assert.ok(path in data);
      fetched.push(path);
      return new Response(data[path]);
    });
    const form = (url: string, pin?: string, directory?: string) => {
      const body = new FormData();
      body.append("github", url);
      if (pin !== undefined) body.append("commit", pin);
      if (directory !== undefined) body.append("directory", directory);
      return body;
    };
    assert.equal((await importSkillWith(form(github))).status, 400);
    const url = github + "/tree/feature/weekly/packs";
    const choices = await (await importSkillWith(form(url), "?dryRun=1")).json();
    const pinned = github + "/tree/" + commit + "/packs";
    assert.deepEqual(choices, { github: pinned, commit, directories: ["packs", "packs/nested", "packs/.agents/skills/hidden"] });
    assert.deepEqual(fetched, []);
    moved = true;
    assert.equal((await importSkillWith(form(pinned, commit, "outside"), "?dryRun=1")).status, 400);
    const selected = await (await importSkillWith(form(pinned, commit, "packs"), "?dryRun=1")).json();
    assert.equal(selected.name, "from-github");
    assert.deepEqual(selected.scripts, ["run.sh"]);
    assert.equal(await has("skills/from-github"), false);
    assert.equal((await importSkillWith(form(selected.github, selected.commit, selected.directory))).status, 200);
    team.forgetCached();
    assert.equal(await rawOf("skills/from-github/SKILL.md"), data["SKILL.md"]);
    assert.deepEqual(fetched, ["SKILL.md", "run.sh", "SKILL.md", "run.sh"]);
    assert.equal(listed, 4);
    const calls = fetchMock.mock.callCount();
    for (const bad of ["https://[", github + "/tree/main/%FF"]) {
      const response = await importSkillWith(form(bad), "?dryRun=1");
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: "invalid_input", reason: "Use a public github.com repository or directory URL." });
    }
    for (const bad of ["http://github.com/a/b", "https://github.com.example/a/b", "https://guest@github.com/a/b", github + "/blob/main/SKILL.md"]) {
      assert.equal((await importSkillWith(form(bad), "?dryRun=1")).status, 400);
    }
    for (const bad of ["", "HEAD", "2".repeat(40)]) assert.equal((await importSkillWith(form(pinned, bad, "packs"))).status, 400);
    assert.equal(fetchMock.mock.callCount(), calls);
  });

  it("imports decomposed Git names using their original bytes and validates only the selected package", async (t) => {
    const commit = "e".repeat(40);
    const directory = "cafe\u0301";
    const filename = "re\u0301sume\u0301.md";
    const manifest = md("unicode-import");
    function blob(path: string, content: string) {
      return { path, type: "blob", mode: "100644", size: Buffer.byteLength(content),
        sha: createHash("sha1").update(`blob ${Buffer.byteLength(content)}\0${content}`).digest("hex") };
    }
    const tree = [
      blob(directory + "/SKILL.md", manifest), blob(directory + "/" + filename, "notes"),
      blob("other/SKILL.md", md("other")), blob("other/bad\\path", ""),
      blob(directory + "/nested/SKILL.md", md("nested")), blob(directory + "/nested/../invalid", ""),
    ];
    const fetched: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
      if (url.startsWith("https://api.github.com/")) return Response.json({ tree, truncated: false });
      const raw = `https://raw.githubusercontent.com/example/skills/${commit}/${encodeURIComponent(directory)}/`;
      assert.ok(url.startsWith(raw), url);
      const file = url.slice(raw.length);
      fetched.push(file);
      assert.ok(file === "SKILL.md" || file === encodeURIComponent(filename), file);
      return new Response(file === "SKILL.md" ? manifest : "notes");
    });
    const form = new FormData();
    form.set("github", "https://github.com/example/skills/tree/" + commit);
    form.set("commit", commit);
    const choices = await importSkillWith(form, "?dryRun=1");
    assert.equal(choices.status, 200);
    assert.deepEqual((await choices.json()).directories, [directory, "other", directory + "/nested"]);
    form.set("directory", directory);
    const imported = await importSkillWith(form);
    assert.equal(imported.status, 200);
    assert.deepEqual(filesOf(await imported.json()), ["SKILL.md", filename.normalize("NFC")]);
    assert.deepEqual(fetched, ["SKILL.md", encodeURIComponent(filename)]);
    assert.equal(await rawOf("skills/unicode-import/" + filename.normalize("NFC")), "notes");

    tree.push(blob(directory + "/" + filename.normalize("NFC"), "duplicate"));
    const collision = await importSkillWith(form, "?dryRun=1");
    assert.equal(collision.status, 400);
    assert.match((await collision.json()).reason, /appears twice/);
    for (const selection of ["other", directory + "/nested"]) {
      form.set("directory", selection);
      const invalid = await importSkillWith(form, "?dryRun=1");
      assert.equal(invalid.status, 400);
      assert.match((await invalid.json()).reason, /invalid file entry/);
    }
    assert.equal(fetched.length, 2);
  });

  it("rejects incomplete listings, oversized files and corrupt GitHub content before writing", async (t) => {
    const commit = "a".repeat(40);
    const url = "https://github.com/example/skills/tree/" + commit;
    const body = new FormData();
    body.set("github", url);
    body.set("commit", commit);
    const mdFile = md("invalid-remote");
    const sha = createHash("sha1").update(`blob ${Buffer.byteLength(mdFile)}\0${mdFile}`).digest("hex");
    const tree = [{ path: "SKILL.md", mode: "100644", type: "blob", size: Buffer.byteLength(mdFile), sha }];
    let truncated = true;
    let content = mdFile;
    let fetched = 0;
    t.mock.method(globalThis, "fetch", async (input: string) => {
      if (input.startsWith("https://api.github.com/")) return Response.json({ truncated, tree });
      fetched++;
      return new Response(content);
    });
    assert.equal((await importSkillWith(body)).status, 400);
    truncated = false;
    tree[0]!.size = 65_537;
    assert.equal((await importSkillWith(body)).status, 413);
    assert.equal(fetched, 0);
    tree[0]!.size = Buffer.byteLength(mdFile);
    content = mdFile + "a";
    assert.equal((await importSkillWith(body)).status, 413);
    content = "x".repeat(Buffer.byteLength(mdFile));
    assert.equal((await importSkillWith(body)).status, 400);
    assert.equal(await has("skills/invalid-remote"), false);
  });

  it("enforces the multipart limit without a Content-Length", async () => {
    const response = await importSkillWith("x".repeat(6 * 1024 * 1024 + 1), "", carol, { "content-type": "multipart/form-data; boundary=x" });
    assert.equal(response.status, 413);
  });

  it("previews and imports a public skill at the same real GitHub commit", { skip: process.env.WAKA_REAL_GITHUB_SKILL !== "1" }, async () => {
    const body = new FormData();
    body.append("github", "https://github.com/anthropics/skills/tree/main/skills/brand-guidelines");
    const preview = await importSkillWith(body, "?dryRun=1");
    const selected = await preview.json();
    assert.equal(preview.status, 200, JSON.stringify(selected));
    assert.match(selected.commit, /^[a-f0-9]{40}$/);
    assert.equal(selected.name, "brand-guidelines");
    body.set("github", selected.github);
    body.set("directory", selected.directory);
    body.set("commit", selected.commit);
    const imported = await importSkillWith(body);
    const result = await imported.json();
    assert.equal(imported.status, 200, JSON.stringify(result));
    assert.deepEqual(result, selected);
    assert.ok((await rawOf("skills/brand-guidelines/SKILL.md")).includes("brand-guidelines"));
    console.info(`Public GitHub import verified at ${selected.commit} (${selected.files.length} files).`);
  });

  it("enforces the limits: 100 files, 1MB a file, 5MB in all, 64KB for SKILL.md, a 4MB ZIP", async () => {
    const many: Record<string, string> = { "SKILL.md": md("many-files") };
    for (let index = 0; index < 100; index += 1) many[`f/${index}.txt`] = "x";
    const tooMany = await importSkillWith(folderForm(many));
    assert.equal(tooMany.status, 413);
    assert.equal(await errorOf(tooMany), "too_large");
    delete many["f/0.txt"];
    assert.equal((await importSkillWith(folderForm(many))).status, 200);

    const MB = 1024 * 1024;
    const bigFile = await importSkillWith(folderForm({ "SKILL.md": md("big-file"), "big.bin": new Uint8Array(MB + 1) }));
    assert.equal(bigFile.status, 413);
    assert.match(((await bigFile.json()) as { reason: string }).reason, /big\.bin is larger than 1MB/);
    const total: Record<string, string | Uint8Array> = { "SKILL.md": md("big-total") };
    for (let index = 0; index < 5; index += 1) total[`part${index}.bin`] = new Uint8Array(MB);
    assert.equal((await importSkillWith(folderForm(total))).status, 413);
    const longMd = await importSkillWith(folderForm({ "SKILL.md": md("long-md", "b".repeat(64 * 1024)) }));
    assert.equal(longMd.status, 413);
    assert.match(((await longMd.json()) as { reason: string }).reason, /SKILL\.md is larger than 64KB/);
    const form = new FormData();
    form.append("zip", new File([new Uint8Array(4 * MB + 1)], "big.zip"));
    assert.equal((await importSkillWith(form)).status, 413);
    for (const name of ["big-file", "big-total", "long-md"]) assert.equal(await has(`skills/${name}`), false);
    // Exactly 1MB for a file is allowed.
    assert.equal((await importSkillWith(folderForm({ "SKILL.md": md("one-mb"), "one.bin": new Uint8Array(MB) }))).status, 200);
  });

  it("refuses unsafe paths and ZIPs it cannot read, and writes nothing", async () => {
    for (const path of ["../evil/SKILL.md", "/abs/SKILL.md", "C:\\x\\SKILL.md", "ok/../../SKILL.md"]) {
      const response = await importSkillWith(folderForm({ [path]: md("unsafe") }));
      assert.equal(response.status, 400, path);
      assert.equal(await errorOf(response), "invalid_input", path);
    }
    const escaping = await importSkillWith(zipForm([{ path: "SKILL.md", data: md("unsafe") }, { path: "../../evil.txt", data: "x" }]));
    assert.equal(escaping.status, 400);
    assert.equal(await errorOf(escaping), "invalid_input");
    const garbage = new FormData();
    garbage.append("zip", new File([new TextEncoder().encode("this is not a zip file at all")], "x.zip"));
    assert.equal((await importSkillWith(garbage)).status, 400);
    const encrypted = await importSkillWith(zipForm([{ path: "SKILL.md", data: md("unsafe"), flags: 1 }]));
    assert.equal(encrypted.status, 400);
    const lying = await importSkillWith(zipForm([{ path: "SKILL.md", data: md("unsafe"), declaredSize: 5 }]));
    assert.equal(lying.status, 400);
    assert.equal(await has("skills/unsafe"), false);
    assert.equal(await has("evil.txt"), false);
  });

  it("writes files under scripts/ and ZIP entries with the executable bit as 0755, and the rest as 0644", async () => {
    const response = await importSkillWith(zipForm([
      { path: "SKILL.md", data: md("modes") },
      { path: "scripts/plain", data: "#!/bin/sh\n" },
      { path: "bin/tool", data: "#!/bin/sh\n", mode: 0o100755 },
      { path: "references/doc.md", data: "doc" },
    ]));
    assert.equal(response.status, 200);
    assert.equal(await modeOf("skills/modes/scripts/plain"), 0o755);
    assert.equal(await modeOf("skills/modes/bin/tool"), 0o755);
    assert.equal(await modeOf("skills/modes/SKILL.md"), 0o644);
    assert.equal(await modeOf("skills/modes/references/doc.md"), 0o644);
    // A picked folder has no modes: only scripts/ is executable.
    await importSkillWith(folderForm({ "m/SKILL.md": md("modes-folder"), "m/scripts/run": "x", "m/bin/tool": "y" }));
    assert.equal(await modeOf("skills/modes-folder/scripts/run"), 0o755);
    assert.equal(await modeOf("skills/modes-folder/bin/tool"), 0o644);
  });

  it("removes what it wrote when a write fails midway, and answers 500", async () => {
    // A file that exists where the import needs a directory makes the write fail after other files were written.
    const originalWrite = ObjectFileSystem.prototype.writeFile;
    let writes = 0;
    ObjectFileSystem.prototype.writeFile = async function (this: ObjectFileSystem, ...args: Parameters<ObjectFileSystem["writeFile"]>) {
      writes += 1;
      if (writes === 3) throw new Error("disk on fire");
      return originalWrite.apply(this, args);
    };
    try {
      const response = await importSkillWith(zipForm([
        { path: "SKILL.md", data: md("midway") },
        { path: "a/one.txt", data: "1" },
        { path: "a/two.txt", data: "2" },
        { path: "b/three.txt", data: "3" },
      ]));
      assert.equal(response.status, 500);
      assert.equal(await errorOf(response), "import_failed");
    } finally {
      ObjectFileSystem.prototype.writeFile = originalWrite;
    }
    assert.deepEqual(await team.listFilesUnder("skills/midway/"), []);
    assert.equal(await has("skills/midway"), false);
    // The name is free again.
    assert.equal((await importSkillWith(zipForm([{ path: "SKILL.md", data: md("midway") }]))).status, 200);
  });

  it("reads, toggles and deletes a skill named import through the static import route", async () => {
    await team.mkdir("skills/import", { recursive: true });
    await team.writeFile("skills/import/SKILL.md", skillMd("import", "Imports data.", "Body."));
    asUser(alice);
    const context = { params: Promise.resolve({ orgId }) };
    const response = await getImportNamed(new Request("http://localhost/api"), context);
    assert.equal(response.status, 200);
    assert.equal(((await response.json()) as { name: string }).name, "import");
    asUser(carol);
    const updated = await patchImportNamed(patchRequest({ enabled: false }), context);
    assert.equal(updated.status, 200);
    assert.deepEqual(await updated.json(), { enabled: false });
    const deleted = await deleteImportNamed(new Request("http://localhost/api", { method: "DELETE" }), context);
    assert.equal(deleted.status, 200);
    assert.equal(await has("skills/import"), false);
  });
});

describe("exporting a skill", () => {
  const entriesOf = (bytes: Uint8Array) => listZipEntries(bytes).map((entry) => ({ entry, bytes: readZipEntry(bytes, entry) }));

  it("sends <name>.zip with the folder under <name>/: bytes, paths and executable bits as stored", async () => {
    asUser(alice);
    const response = await exportOf("weekly-report");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/zip");
    assert.equal(response.headers.get("content-disposition"), 'attachment; filename="weekly-report.zip"');
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const entries = entriesOf(bytes);
    assert.deepEqual(entries.map(({ entry }) => entry.path), ["weekly-report/SKILL.md", "weekly-report/logo.bin", "weekly-report/scripts/sum"]);
    assert.deepEqual(entries.map(({ entry }) => entry.executable), [false, false, true]);
    assert.equal(dec(entries[0]!.bytes), await rawOf("skills/weekly-report/SKILL.md"));
    assert.deepEqual([...entries[1]!.bytes], [0, 1, 2, 255, 254]);
    assert.equal(dec(entries[2]!.bytes), "#!/bin/bash\necho sum\n");
  });

  it("is open to any member, and 404 for an unknown or invalid skill, a stranger, or another team's skill", async () => {
    asUser(bob);
    assert.equal((await exportOf("daily-brief")).status, 200);
    for (const name of ["nope", "broken", "no-skill-md", "renamed", "other-secret", "..", "Weekly-Report"]) {
      const response = await exportOf(name);
      assert.equal(response.status, 404, name);
      assert.equal(await errorOf(response), "not_found");
    }
    asUser(stranger);
    assert.equal((await exportOf("weekly-report")).status, 404);
    asUser(null);
    assert.equal((await exportOf("weekly-report")).status, 401);
  });

  it("round-trips through the import: the same bytes, paths and modes", async () => {
    const imported = await importSkillWith(zipForm([
      { path: "round-trip/SKILL.md", data: skillMd("round-trip", "Round trip.", "Body ünï.") },
      { path: "round-trip/scripts/run", data: "#!/bin/bash\necho run\n" },
      { path: "round-trip/bin/tool", data: "#!/bin/sh\n", mode: 0o100755 },
      { path: "round-trip/assets/logo.bin", data: new Uint8Array([0, 1, 2, 250, 251, 252]) },
      { path: "round-trip/empty.txt", data: "" },
      { path: "round-trip/references/日本語.md", data: "unicode path" },
    ]));
    assert.equal(imported.status, 200);
    const files = (await team.listFilesUnder("skills/round-trip/")).map((row) => row.path).sort();
    const snapshot = async () => {
      team.forgetCached();
      return Promise.all(files.map(async (path) => ({ path, bytes: [...(await team.readFileBuffer(path))], mode: await modeOf(path) })));
    };
    const original = await snapshot();

    asUser(alice);
    const exported = new Uint8Array(await (await exportOf("round-trip")).arrayBuffer());
    await team.rm("skills/round-trip", { recursive: true });
    assert.equal(await has("skills/round-trip"), false);
    const again = new FormData();
    again.append("zip", new File([exported], "round-trip.zip"));
    assert.equal((await importSkillWith(again)).status, 200);
    assert.deepEqual(await snapshot(), original);
    assert.deepEqual(original.find((file) => file.path.endsWith("bin/tool"))?.mode, 0o755);
    assert.deepEqual(original.find((file) => file.path.endsWith("empty.txt"))?.bytes, []);
  });
});

it("enables the official report for every team and keeps team switches and copies independent", async () => {
  const name = "amazon-category-report";
  const params = { params: Promise.resolve({ orgId, name }) };
  const get = (query = "") => readManaged(new Request("http://localhost/api" + query), params);
  const change = (body: object) => changeManaged(new Request("http://localhost/api", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }), params);
  asUser(stranger);
  assert.equal((await readManaged(new Request("http://localhost/api"), { params: Promise.resolve({ orgId: otherOrgId, name }) })).status, 200);
  asUser(alice);
  assert.equal((await availableSkillNames(orgId, blobs)).includes(name), true);
  assert.equal((await get()).status, 200);
  assert.match(await (await get("?file=SKILL.md")).text(), /aisa_quote/);
  assert.equal((await get("?download")).headers.get("content-type"), "application/zip");
  assert.equal((await change({ enabled: false })).status, 403);
  asUser(carol);
  assert.equal((await change({ target: "report-copy" })).status, 200);
  assert.match(await (await file("report-copy", "SKILL.md")).text(), /name: report-copy/);
  assert.equal((await change({ target: "report-copy" })).status, 409);
  const managed = async () => (await (await list()).json()).managed.find((item: { name: string }) => item.name === name);
  assert.equal((await managed()).enabled, true);
  assert.equal((await change({ enabled: false })).status, 200);
  assert.equal((await managed()).enabled, false);
  assert.equal((await availableSkillNames(orgId, blobs)).includes(name), false);
  assert.equal((await availableSkillNames(otherOrgId, blobs)).includes(name), true);
  assert.equal((await change({ enabled: true })).status, 200);
  await team.mkdir("skills/" + name, { recursive: true });
  await team.writeFile("skills/" + name + "/SKILL.md", skillMd(name, "Custom", "Team instructions."));
  assert.equal((await managed()).shadowed, true);
  assert.equal((await patch(name, { enabled: false })).status, 200);
  assert.equal((await managed()).shadowed, false);
  assert.equal((await get()).status, 200);
});
