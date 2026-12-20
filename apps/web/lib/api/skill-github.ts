import { createHash } from "node:crypto";
import { readImportBytes } from "./skill-import-body";
import { normalizeUploadPath, type UploadFile } from "./skill-upload";

type Entry = { path: string; type: string; mode: string; sha: string; size?: number };
type Result = { github: string; commit: string; directories: string[]; directory?: string; files?: UploadFile[] };

const SHA = /^[a-f0-9]{40}$/;
const MAX_LIST_BYTES = 12_000_000;

async function githubBytes(url: string, max: number, signal: AbortSignal, accept: string, allowMissing = false) {
  const response = await fetch(url, { headers: { Accept: accept }, redirect: "error", cache: "no-store", signal });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (allowMissing && [404, 422].includes(response.status)) return null;
    throw new Error(`GitHub could not read the public repository (HTTP ${response.status}).`);
  }
  return readImportBytes(response.body, max);
}

// Git preserves the original spelling of a path. Only Unicode composition may change when storing it.
const isRepositoryPath = (path: string) => path.length > 0 && normalizeUploadPath(path) === path.normalize("NFC");
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

function parseRepository(url: string) {
  const invalid = "Use a public github.com repository or directory URL.";
  if (url.length > 2048) throw new Error(invalid);
  let link: URL;
  let parts: string[];
  try {
    link = new URL(url);
    parts = link.pathname.replace(/\/$/, "").slice(1).split("/").map(decodeURIComponent);
  } catch (error) {
    if (error instanceof TypeError || error instanceof URIError) throw new Error(invalid);
    throw error;
  }
  const [owner, repo, kind, ...segments] = parts;
  // GitHub links can encode slashes inside the first (revision) segment.
  const components = segments.flatMap((segment, index) => index === 0 ? segment.split("/") : [segment]);
  if (link.origin !== "https://github.com" || link.username || link.password ||
      !owner || !/^[a-z\d-]+$/i.test(owner) || !repo || !/^[\w.-]+$/.test(repo) || /^\.+$/.test(repo) ||
      (kind !== undefined && (kind !== "tree" || !segments.length)) ||
      components.some((s) => !s || s === "." || s === ".." || /[\\/]/.test(s) || Array.from(s).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))) {
    throw new Error(invalid);
  }
  return { repository: `${owner}/${repo}`, segments };
}

/** A tree URL does not mark the end of a slash-containing branch or tag. Resolve prefixes only during discovery. */
async function resolveRevision(api: string, segments: string[], signal: AbortSignal) {
  for (let n = 1; n <= Math.min(Math.max(segments.length, 1), 16); n++) {
    const ref = segments.slice(0, n).join("/") || "HEAD";
    const bytes = await githubBytes(`${api}/commits/${encodeURIComponent(ref)}`, 64, signal, "application/vnd.github.sha", true);
    if (bytes === null) continue;
    const commit = bytes.toString().trim();
    if (!SHA.test(commit)) throw new Error("GitHub did not return a commit.");
    return { commit, root: segments.slice(n).join("/") };
  }
  throw new Error("GitHub could not resolve the branch or tag in this URL.");
}

/** Discover candidates and fetch only the selected skill, all from the same commit. */
export async function githubSkill(url: string, pinned?: string, selected?: string): Promise<Result> {
  const { repository, segments } = parseRepository(url);
  const api = `https://api.github.com/repos/${repository}`;
  const signal = AbortSignal.timeout(90_000);
  if (pinned !== undefined && (!SHA.test(pinned) || (segments.length && segments[0] !== pinned))) {
    throw new Error("Use the commit and repository URL returned by the preview.");
  }
  const { commit, root } = pinned !== undefined
    ? { commit: pinned, root: segments.slice(1).join("/") }
    : await resolveRevision(api, segments, signal);
  const github = `https://github.com/${repository}/tree/${commit}${root ? "/" + encodePath(root) : ""}`;
  const treeRef = root ? `${commit}:${root}` : commit;
  const treeBytes = await githubBytes(`${api}/git/trees/${encodeURIComponent(treeRef)}?recursive=1`, MAX_LIST_BYTES, signal, "application/vnd.github+json");
  const tree = JSON.parse(treeBytes!.toString()) as { tree: Entry[]; truncated: boolean };
  if (tree.truncated || !Array.isArray(tree.tree)) throw new Error("GitHub returned an incomplete file listing.");
  const entries = tree.tree.filter((entry) => entry?.type === "blob" && typeof entry.path === "string");

  // The repository can organize packages under .agents/skills or .claude/skills. Junk filtering is relative to the selected package.
  const paths = entries.filter((entry) => entry.mode !== "120000" && entry.path.split("/").pop() === "SKILL.md" && isRepositoryPath(entry.path))
    .map((entry) => entry.path.split("/").slice(0, -1).join("/"));
  const directories = paths.map((path) => [root, path].filter(Boolean).join("/"));
  if (!directories.length) throw new Error("This directory contains no SKILL.md.");
  const directory = selected ?? (directories.length === 1 ? directories[0] : undefined);
  if (directory === undefined) return { github, commit, directories };
  const index = directories.indexOf(directory);
  if (index === -1) throw new Error("Select one of the listed skill directories.");
  const prefix = paths[index] ? paths[index] + "/" : "";
  const skills = new Set(paths);
  const files: UploadFile[] = [];
  for (const entry of entries) {
    if (!entry.path.startsWith(prefix)) continue;
    const path = entry.path.slice(prefix.length);
    // A nested candidate is its own package.
    let parent = entry.path.lastIndexOf("/");
    while (parent > prefix.length && !skills.has(entry.path.slice(0, parent))) parent = entry.path.lastIndexOf("/", parent - 1);
    if (parent > prefix.length) continue;
    if (!isRepositoryPath(path) || !Number.isSafeInteger(entry.size) || entry.size! < 0 ||
        !SHA.test(entry.sha) || !["100644", "100755", "120000"].includes(entry.mode)) {
      throw new Error("GitHub returned an invalid file entry.");
    }
    files.push({
      path, size: entry.size!, executable: entry.mode === "100755", symlink: entry.mode === "120000",
      read: async () => {
        const raw = `https://raw.githubusercontent.com/${repository}/${commit}/${encodePath([root, entry.path].filter(Boolean).join("/"))}`;
        const bytes = (await githubBytes(raw, entry.size!, signal, "application/octet-stream"))!;
        const sha = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
        if (sha !== entry.sha) throw new Error("GitHub returned bytes that differ from the previewed commit.");
        return bytes;
      },
    });
  }
  return { github, commit, directories, directory, files };
}
