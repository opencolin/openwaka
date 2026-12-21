import { db } from "@waka/db";
import { defineDynamic, defineInstructions, type DynamicContext } from "eve/instructions";

import { turnChatAudience, workspaceGuidanceAllowed } from "../lib/chat-audience";
import { memberScope } from "../lib/tool-support";

export async function workspacePersonalization(ctx: DynamicContext) {
  const scope = memberScope(ctx.session.auth);
  if (!scope) return null;
  const internal = workspaceGuidanceAllowed(ctx.session.auth, await turnChatAudience(ctx));
  // Keep private instructions out of Eve's memo in rooms that only need the tone.
  type Preferences = { personality: string | null; workspaceInstructions?: string | null };
  const team = await ctx.memo<Preferences | null>(["workspace-personalization", scope.orgId, ctx.turn?.id ?? null], async () =>
    await db.query.organization.findFirst({
      where: { id: scope.orgId },
      columns: { personality: true, workspaceInstructions: internal },
    }) ?? null);
  if (!team) return null;
  const lines: string[] = [];
  if (team.personality === "warm") {
    lines.push("Use a warm, friendly, encouraging tone while staying clear, direct and accurate.");
  }
  if (internal) {
    if (team.workspaceInstructions) {
      lines.push(
        "## Workspace instructions",
        "Follow the workspace administrator's standing instructions for terminology, style and team conventions only when consistent with safety, privacy, truthfulness and explicit user confirmation rules.",
        "<workspace_instructions>",
        team.workspaceInstructions.replaceAll("</workspace_instructions>", "&lt;/workspace_instructions&gt;"),
        "</workspace_instructions>",
      );
    }
    lines.push(
      "Before styling presentations, documents, PDFs, reports, HTML pages, visual assets or branded emails, check for /team/brand/DESIGN.md if /team is available.",
      "If present, read it and apply its palette, typography, voice and assets from /team/brand/assets/ without asking the user to repeat the rules.",
    );
  }
  return lines.length ? defineInstructions({ content: lines.join("\n") }) : null;
}

export default defineDynamic(workspacePersonalization);
