import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateSkillFile, webThreadId } from "@waka/db";
import type { DynamicContext } from "eve/tools";

import { aisaTools } from "../tools/aisa";
import { connectorTools } from "../tools/connectors";
import { docTools } from "../tools/docs";
import { reminderTools } from "../tools/reminders";
import { workspaceInstructionTools } from "../tools/workspace_instructions";
import { memberAuth } from "./whatsapp-auth";
import { managedPackage } from "../../lib/api/managed-skills";

const packages = fileURLToPath(new URL("../../../../skills/", import.meta.url));
const tools = fileURLToPath(new URL("../tools/", import.meta.url));

test("every managed skill has a valid manifest and references available OpenWaka tools", async () => {
  const env = { NODE_ENV: "test" as const, AISA_API_KEY: "test", OOMOL_PERSONAL_API_KEY: "test" };
  const identity = { orgId: "org", memberId: "member", userId: "user" };
  const current = memberAuth("waka-web", identity, { webThreadId: webThreadId(identity.memberId) });
  const reminders = await reminderTools({ session: { auth: { current } }, memo: async () => ({ timeZone: "UTC", locale: "en", replyLanguage: "en" }) } as unknown as DynamicContext);
  const available = new Set([
    ...Object.keys(aisaTools(env)!),
    ...Object.keys(connectorTools(env)!),
    ...Object.keys(docTools()),
    ...Object.keys(workspaceInstructionTools()),
    ...Object.keys(reminders!),
  ]);
  // Eve names individual tools after their file. Collections register their own names.
  const collections = new Set(["aisa.ts", "connectors.ts", "docs.ts", "reminders.ts", "workspace_instructions.ts"]);
  for (const file of await readdir(tools)) {
    if (file.endsWith(".ts") && !collections.has(file)) available.add(file.slice(0, -3));
  }

  for (const dir of await readdir(packages, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name.startsWith(".")) continue;
    const root = join(packages, dir.name);
    const source = await readFile(join(root, "SKILL.md"), "utf8");
    assert.equal(managedPackage(dir.name)?.source, source,
      dir.name + "/SKILL.md is stale in the runtime bundle. Run node apps/web/scripts/build-managed-skills.mjs.");
    const manifest = validateSkillFile(source, dir.name);
    assert.ok(manifest.ok, dir.name + ": " + (manifest.ok ? "" : manifest.reason));
    for (const name of manifest.allowedTools) {
      assert.ok(available.has(name), dir.name + "/SKILL.md declares unknown tool " + name);
    }

    for (const path of await readdir(root, { recursive: true })) {
      if (!path.endsWith(".md")) continue;
      const markdown = await readFile(join(root, path), "utf8");
      // In code examples a bare function can also belong to a Python or Node library.
      // Check Waka tool namespaces and explicit tool calls in prose.
      const references = [
        ...markdown.matchAll(/`((?:aisa_|connector_|docs_|eve__|publish_|send_|schedule_)[a-z0-9_]+)\(/g),
        ...markdown.matchAll(/(?:call|invoke) +`([a-z][a-z0-9_]*)`/gi),
        ...markdown.matchAll(/`((?:docs_|aisa_|connector_|eve__)[a-z0-9_]+)\./g),
      ];
      for (const match of references) {
        assert.ok(available.has(match[1]!), dir.name + "/" + path + " references unknown tool " + match[1]);
      }
    }
  }
});

test("pptx managed skill bundles chart fallback script and visual design system reference", () => {
  const pkg = managedPackage("pptx");
  assert.ok(pkg, "pptx managed skill should be bundled");
  assert.ok("scripts/embed_chart_fallbacks.py" in pkg.files, "missing scripts/embed_chart_fallbacks.py");
  assert.ok(pkg.executable.includes("scripts/embed_chart_fallbacks.py"), "embed_chart_fallbacks.py should be executable");
  assert.ok("references/design-system.md" in pkg.files, "missing references/design-system.md");
  assert.ok("scripts/apply_theme.js" in pkg.files, "missing scripts/apply_theme.js");
});
