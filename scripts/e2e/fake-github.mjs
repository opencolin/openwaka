// Fake GitHub archive downloads. The web process preloads fetch-redirect.mjs to redirect https://codeload.github.com
// here without changing app URLs. Specs register repos with repo(). Return a codeload-style ZIP with
// one <repo>-<ref>/ root, directory entries and the commit in the archive comment. Unknown repos or branches return GitHub's "404: Not Found" body.
// Listen only on 127.0.0.1. Specs also use zipFiles() to build ZIPs for browser uploads.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { deflateRawSync } from "node:zlib";

export async function startFakeGithub() {
  /** "owner/repo/ref" → ZIP bytes */
  const archives = new Map();
  /** Requested download paths in order. */
  const downloads = [];
  const responses = new Map();
  const server = createServer((req, res) => {
    if (["api.github.com", "raw.githubusercontent.com"].includes(req.headers["x-e2e-host"])) {
      const fixture = responses.get(req.headers["x-e2e-host"] + req.url);
      res.writeHead(fixture === undefined ? 404 : 200).end(fixture);
      return;
    }
    const match = /^\/([^/]+)\/([^/]+)\/zip\/(.+)$/.exec(req.url ?? "");
    if (req.method !== "GET" || !match) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404: Not Found");
      return;
    }
    const key = `${match[1]}/${match[2]}/${decodeURIComponent(match[3])}`;
    downloads.push(key);
    const bytes = archives.get(key);
    if (!bytes) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404: Not Found");
      return;
    }
    res.writeHead(200, { "content-type": "application/zip", "content-disposition": `attachment; filename=${match[2]}-${match[3]}.zip` }).end(bytes);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    env: { WAKA_E2E_GITHUB_ORIGIN: origin },
    downloads,
    registered(url) { return responses.has(url.host + url.pathname + url.search); },
    /** Register a public repository ref (HEAD is the default branch). files maps repository paths to contents. */
    repo(owner, repo, ref, files) {
      archives.set(`${owner}/${repo}/${ref}`, githubArchive(repo, ref, files));
    },
    /** Register immutable Git tree and raw file responses for the skill import preview and its confirmation. */
    revision(repository, ref, commit, files) {
      const api = "api.github.com/repos/" + repository;
      responses.set(api + "/commits/" + encodeURIComponent(ref), commit);
      const tree = Object.entries(files).map(([path, content]) => {
        const bytes = Buffer.from(content);
        const sha = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
        responses.set(`raw.githubusercontent.com/${repository}/${commit}/${path}`, bytes);
        return { path, type: "blob", mode: "100644", size: bytes.length, sha };
      });
      responses.set(api + "/git/trees/" + commit + "?recursive=1", JSON.stringify({ tree, truncated: false }));
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function githubArchive(repo, ref, files) {
  const top = `${repo}-${ref.replace(/\//g, "-")}`;
  const folders = new Set([top]);
  for (const path of Object.keys(files)) {
    const parts = path.split("/");
    for (let index = 1; index < parts.length; index += 1) folders.add(`${top}/${parts.slice(0, index).join("/")}`);
  }
  return zipFiles(
    [...[...folders].sort().map((path) => ({ path, directory: true })), ...Object.entries(files).map(([path, data]) => ({ path: `${top}/${path}`, data }))],
    "2c5958ecac7cee2b583967a2c4981d0f4a75c579",
  );
}

/** Build a standard deflated ZIP with UTF-8 filenames and Unix permissions from entries shaped as { path, data?, directory?, mode? }. */
export function zipFiles(entries, comment = "") {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.directory ? `${entry.path.replace(/\/+$/, "")}/` : entry.path, "utf8");
    const raw = Buffer.from(entry.data ?? "");
    const data = entry.directory ? raw : deflateRawSync(raw);
    const method = entry.directory ? 0 : 8;
    const crc = crc32(raw);
    const mode = entry.mode ?? (entry.directory ? 0o040755 : 0o100644);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, data);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE((3 << 8) | 20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0x0800, 8);
    record.writeUInt16LE(method, 10);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(data.length, 20);
    record.writeUInt32LE(raw.length, 24);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE((mode * 0x10000) >>> 0, 38);
    record.writeUInt32LE(offset, 42);
    central.push(record, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const note = Buffer.from(comment, "utf8");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(note.length, 20);
  return Buffer.concat([...parts, directory, end, note]);
}

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
