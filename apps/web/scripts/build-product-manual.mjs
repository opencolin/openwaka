// Compile the product manual in knowledge/ into one JSON bundle the agent imports at run time.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const MANUAL_SCHEMA_VERSION = 1;

const FIELDS = ["id", "title", "summary", "category", "visibility", "status", "coversTools", "coversSkills", "coversChannels", "ownerDoc"];
const LISTS = new Set(["coversTools", "coversSkills", "coversChannels"]);
const ENUMS = {
  category: ["getting-started", "chat-apps", "capabilities", "integrations", "automations", "workspace", "team-and-security", "billing", "boundaries"],
  visibility: ["public", "internal"],
  status: ["shipped", "beta", "deprecated"],
};
const CHANNELS = ["web", "whatsapp", "telegram", "imessage", "slack"];
export const BODY_SECTIONS = ["What it does", "Availability and prerequisites", "How to use it", "Limits and boundaries", "Common misconceptions"];
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NAME = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;
const SUMMARY_MAX = 200;
/** The manual tool returns whole articles, so the build keeps each body short enough for one lookup. */
export const BODY_MAX = 6000;

/**
 * Parses the restricted frontmatter the manual uses: one `key: value` per line, where a value is a
 * plain scalar, `null`, or a flow list `[a, b]`. Anything else is an error, so a typo cannot slip through.
 */
export function parseFrontmatter(text, file) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!match) throw new Error(`${file}: missing frontmatter`);
  const meta = {};
  for (const [index, line] of match[1].split("\n").entries()) {
    if (!line.trim()) continue;
    const field = /^([A-Za-z]+):(?:\s+(.*))?$/.exec(line);
    if (!field) throw new Error(`${file}: frontmatter line ${index + 2} is not "key: value"`);
    const [, key, raw = ""] = field;
    if (key in meta) throw new Error(`${file}: duplicate field "${key}"`);
    const value = raw.trim();
    if (LISTS.has(key)) {
      const list = /^\[(.*)\]$/.exec(value);
      if (!list) throw new Error(`${file}: "${key}" must be a list like [a, b]`);
      meta[key] = list[1].trim() ? list[1].split(",").map((item) => item.trim()) : [];
    } else {
      meta[key] = value === "null" ? null : value;
    }
  }
  return { meta, body: text.slice(match[0].length).trim() };
}

function validate({ meta, body }, file, names) {
  const unknown = Object.keys(meta).filter((key) => !FIELDS.includes(key));
  if (unknown.length) throw new Error(`${file}: unknown field(s) ${unknown.join(", ")}`);
  for (const key of FIELDS) if (!(key in meta)) throw new Error(`${file}: missing field "${key}"`);
  for (const key of ["id", "title", "summary", "category", "visibility", "status"]) {
    if (!meta[key]) throw new Error(`${file}: "${key}" must not be empty`);
  }
  if (!ID.test(meta.id)) throw new Error(`${file}: id "${meta.id}" must be kebab-case`);
  if (meta.id + ".md" !== names.file) throw new Error(`${file}: id "${meta.id}" must match the file name`);
  if (meta.summary.length > SUMMARY_MAX) throw new Error(`${file}: summary is longer than ${SUMMARY_MAX} characters`);
  for (const [key, allowed] of Object.entries(ENUMS)) {
    if (!allowed.includes(meta[key])) throw new Error(`${file}: ${key} "${meta[key]}" is not one of ${allowed.join(", ")}`);
  }
  for (const key of LISTS) {
    const seen = new Set();
    for (const item of meta[key]) {
      if (!NAME.test(item)) throw new Error(`${file}: "${key}" has an invalid entry "${item}"`);
      if (seen.has(item)) throw new Error(`${file}: "${key}" lists "${item}" twice`);
      seen.add(item);
    }
  }
  const channel = meta.coversChannels.find((item) => !CHANNELS.includes(item));
  if (channel) throw new Error(`${file}: coversChannels has unknown channel "${channel}"`);
  if (!meta.coversChannels.length) throw new Error(`${file}: coversChannels must name at least one channel`);
  if (/^#\s/m.test(body)) throw new Error(`${file}: the body must not have an H1; the title comes from frontmatter`);
  const headings = [...body.matchAll(/^## (.+)$/gm)].map((heading) => heading[1].trim());
  if (headings.join("\n") !== BODY_SECTIONS.join("\n")) {
    throw new Error(`${file}: the body must have exactly these H2 sections in order: ${BODY_SECTIONS.join(" / ")}`);
  }
  if (body.length > BODY_MAX) throw new Error(`${file}: the body is ${body.length} characters; keep it within ${BODY_MAX} or split the article`);
  return { ...meta, body };
}

function validateUnreleased(entries, topics) {
  if (!Array.isArray(entries)) throw new Error("unreleased.json: must be a JSON array");
  const ids = new Set();
  const list = entries.map((entry, index) => {
    const where = `unreleased.json entry ${index}`;
    const keys = Object.keys(entry ?? {}).sort().join(",");
    if (keys !== "id,reason,terms") throw new Error(`${where}: needs exactly id, reason and terms`);
    if (!ID.test(entry.id)) throw new Error(`${where}: id "${entry.id}" must be kebab-case`);
    if (ids.has(entry.id)) throw new Error(`${where}: duplicate id "${entry.id}"`);
    ids.add(entry.id);
    if (typeof entry.reason !== "string" || !entry.reason.trim()) throw new Error(`${where}: reason must not be empty`);
    if (!Array.isArray(entry.terms) || !entry.terms.length || entry.terms.some((term) => typeof term !== "string" || term.trim().length < 3)) {
      throw new Error(`${where}: terms must be a non-empty list of phrases of at least 3 characters`);
    }
    return { id: entry.id, reason: entry.reason.trim(), terms: entry.terms.map((term) => term.trim()) };
  });
  // A topic that is not shipped yet must say why, so it can be released by editing two lines.
  for (const topic of topics) {
    if (topic.status === "beta" && !ids.has(topic.id)) throw new Error(`unreleased.json: beta topic "${topic.id}" needs an entry`);
  }
  return list;
}

/**
 * Lists every place a public, shipped topic names a feature that is not released yet, as
 * `{ file, id, term }`. The test suite and a future public docs build both refuse a non-empty result.
 */
export function unreleasedMentions(manual) {
  const found = [];
  for (const topic of manual.topics) {
    if (topic.visibility !== "public" || topic.status !== "shipped") continue;
    const text = [topic.title, topic.summary, topic.body].join("\n").toLowerCase();
    for (const entry of manual.unreleased) {
      for (const term of entry.terms) {
        if (text.includes(term.toLowerCase())) found.push({ file: `knowledge/manual/${topic.id}.md`, id: entry.id, term });
      }
    }
  }
  return found;
}

/** Reads and validates `<root>/knowledge`, returning the bundle written to product-manual.json. */
export async function compileManual(root) {
  const directory = join(root, "knowledge", "manual");
  const files = (await readdir(directory)).filter((name) => name.endsWith(".md")).sort();
  const topics = [];
  for (const name of files) {
    const file = "knowledge/manual/" + name;
    const text = (await readFile(join(directory, name), "utf8")).replace(/\r\n/g, "\n");
    topics.push(validate(parseFrontmatter(text, file), file, { file: name }));
  }
  topics.sort((left, right) => left.id.localeCompare(right.id));
  const unreleased = validateUnreleased(JSON.parse(await readFile(join(root, "knowledge", "unreleased.json"), "utf8")), topics);
  return { schemaVersion: MANUAL_SCHEMA_VERSION, topics, unreleased };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const destination = fileURLToPath(new URL("../lib/generated/product-manual.json", import.meta.url));
  // No top-level await: tests load this file through tsx as CommonJS.
  compileManual(root)
    .then(async (manual) => {
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, JSON.stringify(manual));
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
