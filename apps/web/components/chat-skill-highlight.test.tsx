import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { COMPOSER_FIELD_CLASSES, ComposerSkillMirror, UserMessageText } from "@/components/chat-skill-highlight";
import { splitLeadingSkillCommand } from "@/lib/web-chat";

const KNOWN = new Set(["ad-library-spy", "b2b-lead-finder", "aisa"]);

describe("UserMessageText", () => {
  it("highlights a recognized leading skill command with theme tokens and preserves the rest", () => {
    const html = renderToStaticMarkup(<UserMessageText text="/ad-library-spy Audit Meta & TikTok ads" knownSkills={KNOWN} />);
    assert.match(html, /^<span data-skill-command="ad-library-spy" class="[^"]*bg-primary\/12[^"]*text-primary[^"]*dark:text-\[var\(--code-keyword\)\][^"]*">\/ad-library-spy<\/span> Audit Meta &amp; TikTok ads$/);
    assert.equal(/#[0-9a-fA-F]{3,6}/.test(html), false, "uses theme tokens instead of hardcoded hex colors");
  });

  it("renders plain text when the command is unknown, uppercase, or not at the start", () => {
    for (const text of [
      "/unknown Audit Meta ads",
      "/AD-LIBRARY-SPY Audit Meta ads",
      "/ad-library-spy-extra Audit Meta ads",
      "Please run /ad-library-spy Audit Meta ads",
      " /ad-library-spy Audit Meta ads",
    ]) {
      const html = renderToStaticMarkup(<UserMessageText text={text} knownSkills={KNOWN} />);
      assert.equal(html.includes("data-skill-command"), false, text);
      assert.equal(html, text);
    }
  });
});

describe("ComposerSkillMirror", () => {
  it("renders an aria-hidden backdrop sharing composer field metrics without horizontal layout shift", () => {
    const parts = splitLeadingSkillCommand("/b2b-lead-finder Find 20 distributors", KNOWN);
    assert.ok(parts);
    const html = renderToStaticMarkup(<ComposerSkillMirror parts={parts} />);
    assert.match(html, /aria-hidden="true"/);
    assert.match(html, /pointer-events-none/);
    assert.match(html, /select-none/);
    assert.ok(html.includes(COMPOSER_FIELD_CLASSES));
    assert.match(html, /data-skill-command="b2b-lead-finder" class="[^"]*-mx-\[2\.5px\] px-\[2\.5px\][^"]*">\/b2b-lead-finder<\/span> Find 20 distributors<\/div>/);
    assert.equal(html.includes("\u200b"), false);
  });

  it("materializes a trailing newline so mirror scroll height matches the native textarea", () => {
    const parts = splitLeadingSkillCommand("/aisa\nline 2\n", KNOWN);
    assert.ok(parts);
    const html = renderToStaticMarkup(<ComposerSkillMirror parts={parts} />);
    assert.ok(html.endsWith("\nline 2\n\u200b</div>"));
  });
});

it("shares model pills between the mirror and history without highlighting code, quotes or conflicts", () => {
  const text = "/aisa !FAST now `!deep`\n> !deep";
  const models = ["fast", "deep"] as const;
  for (const view of [<ComposerSkillMirror key="draft" parts={splitLeadingSkillCommand(text, KNOWN)} models={models} />,
    <UserMessageText key="sent" text={text} knownSkills={KNOWN} models={models} />]) {
    const html = renderToStaticMarkup(view);
    assert.match(html, /data-skill-command="aisa"/);
    assert.match(html, /data-model-command="fast"[^>]*>!FAST/);
    assert.doesNotMatch(html, /data-model-command="deep"/);
  }
  assert.equal(renderToStaticMarkup(<UserMessageText text="!fast !deep" knownSkills={KNOWN} models={models} />), "!fast !deep");
});
