"use client";

import * as React from "react";

import { modelCommandMatches, type ModelCommand } from "@/lib/model-command";
import { cn } from "@/lib/utils";
import { splitLeadingSkillCommand, type SkillCommandParts } from "@/lib/web-chat";

/**
 * Shared typography, padding, and wrapping between the composer `<textarea>` and its highlight mirror.
 * Keeping one class list prevents cursor drift and line-wrap mismatch across viewports.
 */
export const COMPOSER_FIELD_CLASSES =
  "border-0 px-1.5 py-1.5 text-base leading-6 whitespace-pre-wrap break-words md:text-[15px]";

/**
 * Shared inline pill tokens for a recognized leading `/<skill>` command.
 * Uses existing theme tokens (`--primary` in light mode, `--code-keyword` in dark mode for WCAG AA contrast).
 */
const SKILL_TAG_BASE =
  "inline rounded-[6px] bg-primary/12 py-0.5 text-primary box-decoration-clone dark:bg-primary/20 dark:text-[var(--code-keyword)]";

/** Zero horizontal layout shift (`-mx` cancels `px`) so the transparent `<textarea>` caret stays aligned. */
const COMPOSER_SKILL_TAG_CLASS = `${SKILL_TAG_BASE} -mx-[2.5px] px-[2.5px]`;

/** Same inline pill inside a sent user message bubble, with comfortable horizontal padding. */
const BUBBLE_SKILL_TAG_CLASS = `${SKILL_TAG_BASE} px-1.5 font-medium`;

/** The mirror and bubbles use the same source offsets, including when a skill precedes a model command. */
function highlighted(text: string, parts: SkillCommandParts | null, models: readonly ModelCommand[], className: string) {
  const result: React.ReactNode[] = [];
  let cursor = 0;
  if (parts) {
    result.push(<span key="skill" data-skill-command={parts.name} className={className}>{parts.command}</span>);
    cursor = parts.command.length;
  }
  for (const { start, end, command } of modelCommandMatches(text)) {
    if (!models.includes(command)) continue;
    result.push(text.slice(cursor, start),
      <span key={start} data-model-command={command} className={className}>{text.slice(start, end)}</span>);
    cursor = end;
  }
  result.push(text.slice(cursor));
  return result;
}

/**
 * Backdrop mirror stacked beneath the transparent `<textarea>` when the draft starts with a known `/<skill>` command.
 * Scroll position and scrollbar-adjusted width are kept in sync with the `<textarea>` by the parent composer.
 */
export function ComposerSkillMirror({
  parts,
  text = parts ? parts.command + parts.rest : "",
  models = [],
  mirrorRef,
}: {
  parts: SkillCommandParts | null;
  text?: string;
  models?: readonly ModelCommand[];
  mirrorRef?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={mirrorRef}
      aria-hidden="true"
      data-slot="composer-skill-mirror"
      className={cn(
        "pointer-events-none select-none absolute inset-y-0 left-0 right-0 overflow-hidden text-foreground",
        COMPOSER_FIELD_CLASSES,
      )}
    >
      {highlighted(text, parts, models, COMPOSER_SKILL_TAG_CLASS)}
      {/* Materialize a trailing newline so mirror scrollHeight matches the native `<textarea>`. */}
      {text.endsWith("\n") ? "\u200b" : null}
    </div>
  );
}

/** Render a sent user message, styling a recognized leading `/<skill>` token as an inline tag. */
export function UserMessageText({
  text,
  knownSkills,
  models = [],
}: {
  models?: readonly ModelCommand[];
  text: string;
  knownSkills: ReadonlySet<string> | readonly string[];
}) {
  const parts = splitLeadingSkillCommand(text, knownSkills);
  return highlighted(text, parts, models, BUBBLE_SKILL_TAG_CLASS);
}
