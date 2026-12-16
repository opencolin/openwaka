import { BUILTIN_SKILL_NAMES, isSkillName, listSkillFolders, ObjectFileSystem, type BlobStore } from "@waka/db";
import type { MessageContent } from "eve/channels";

import { workspaceBlobStore } from "../../lib/api/blob-runtime";
import { disabledManagedSkills, managedSkillNames } from "../../lib/api/managed-skills";

export async function availableSkills(orgId: string, blobs: BlobStore = workspaceBlobStore(), includeTeam = true) {
  const fs = new ObjectFileSystem({ blobs, scope: { kind: "org", organizationId: orgId } });
  const [folders, disabled] = await Promise.all([includeTeam ? listSkillFolders(fs) : [], disabledManagedSkills(blobs.objects(), orgId)]);
  const team = folders.filter(folder => folder.valid && folder.enabled).map(folder => folder.name).sort();
  const managed = managedSkillNames.filter(name => !disabled.includes(name) && !team.includes(name)).sort();
  return { builtin: [...BUILTIN_SKILL_NAMES], managed, team };
}

export async function availableSkillNames(orgId: string, blobs?: BlobStore, includeTeam = true) {
  const { builtin, managed, team } = await availableSkills(orgId, blobs, includeTeam);
  return [...new Set([...builtin, ...managed, ...team])].sort();
}

// Eve includes verified bot identity, thread metadata and possibly earlier thread messages.
// Limit matching to the current message's content and retain the rest of Eve's envelope.
function slackBody(text: string) {
  const current = text.lastIndexOf("<slack_message>\n");
  if (current < 0 || !text.endsWith("\n</content>\n</slack_message>")) return null;
  const start = text.indexOf("\n<content>\n", current);
  if (start < 0) return null;
  const bot = /\n<bot>\nid: ([A-Z0-9_]+)\n/.exec(text.slice(current, start))?.[1];
  const bodyStart = start + "\n<content>\n".length;
  const bodyEnd = text.length - "\n</content>\n</slack_message>".length;
  const mention = /^<@([A-Z0-9_]+)(?:\|[^>\n]+)?>\s+/.exec(text.slice(bodyStart, bodyEnd));
  if (!mention || mention[1] !== bot) return null;
  return { prefix: text.slice(0, bodyStart), body: text.slice(bodyStart + mention[0].length, bodyEnd), suffix: text.slice(bodyEnd) };
}

export async function applySkillCommand(
  message: MessageContent,
  orgId: unknown,
  platform: "web" | "whatsapp" | "telegram" | "slack" | "imessage",
  namesForOrg = availableSkillNames,
): Promise<MessageContent> {
  const first = typeof message === "string" ? { type: "text", text: message } as const : message[0];
  if (typeof orgId !== "string" || first?.type !== "text") return message;
  const parts = platform === "slack" ? slackBody(first.text) : { prefix: "", body: first.text, suffix: "" };
  if (!parts) return message;
  const match = /^\/([^\s]+)(?:\s+|$)/.exec(parts.body);
  const name = match?.[1];
  if (!name || !isSkillName(name) || !(await namesForOrg(orgId)).includes(name)) return message;
  const request = parts.body.slice(match[0].length);
  const instruction = `First load the "${name}" skill with eve__skill and follow its instructions for this request.`;
  const text = parts.prefix + instruction + (request ? "\n\n" + request : "") + parts.suffix;
  return typeof message === "string" ? text : [{ type: "text", text }, ...message.slice(1)];
}
