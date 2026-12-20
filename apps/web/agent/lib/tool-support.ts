import { db } from "@waka/db";
import type { z } from "zod";

import { reminderChannelName, sessionIdentity } from "./identity";
import { resolveSlackChannelPolicy } from "../../lib/slack-channel-policy";
import { slackConnectionForTeam } from "../../lib/slack-connection";
import { readSlackRoom } from "./slack-channel-meta";
import { slackThreadTarget, verifySlackScheduledRun } from "./slack-auth";
import { currentImessageLink, verifyImessageScheduledRun } from "./imessage-auth";
import { currentTelegramLink, verifyTelegramScheduledRun } from "./telegram-auth";
import { verifyWebScheduledRun } from "./web-scheduled";
import { MEMBER_AUTHENTICATORS, verifyInteractiveWhatsapp, verifyScheduledRun } from "./whatsapp-auth";

export type MemberAuth = {
  current?: {
    principalType: string;
    principalId: string;
    issuer?: string;
    authenticator: string;
    attributes: Record<string, unknown>;
  } | null;
};

export function isExternalSlackSender(auth: MemberAuth) {
  const principal = auth.current;
  return principal?.authenticator === "waka-slack" && principal.principalType === "service" &&
    principal.attributes.slackExternalSender === "true";
}

export function isExternalImessageSender(auth: MemberAuth) {
  const principal = auth.current;
  return principal?.authenticator === "waka-imessage" && principal.principalType === "service" &&
    principal.attributes.imessageChatType === "group" &&
    principal.attributes.imessageExternalSender === "true";
}

export function memberScope(auth: MemberAuth) {
  const principal = auth.current;
  if (!principal || !(MEMBER_AUTHENTICATORS as readonly string[]).includes(principal.authenticator) || typeof principal.attributes.orgId !== "string" || !principal.attributes.orgId) return null;
  const scope = sessionIdentity({ current: principal });
  if (isExternalSlackSender(auth) || isExternalImessageSender(auth)) {
    return principal.principalId === scope.orgId && !principal.attributes.scheduledOccurrenceId &&
      scope.memberId === null && scope.userId === null ? scope : null;
  }
  if (principal.principalType === "user" && scope.userId === principal.principalId) return scope;
  return principal.principalType === "service" && principal.attributes.scheduledOccurrenceId && scope.userId === null && scope.memberId === null ? scope : null;
}

export async function verifiedExternalSlackRoom(auth: MemberAuth, signal?: AbortSignal) {
  const scope = memberScope(auth);
  const { slackTeamId, slackThreadId, slackUserId } = auth.current?.attributes ?? {};
  if (!scope || !isExternalSlackSender(auth) || typeof slackTeamId !== "string" || typeof slackThreadId !== "string" ||
      typeof slackUserId !== "string" || !slackUserId) return;
  const { channelId } = slackThreadTarget(slackThreadId);
  if (channelId.startsWith("D")) return;
  const connection = await slackConnectionForTeam(slackTeamId, true);
  if (connection?.organizationId !== scope.orgId) return;
  const policy = await resolveSlackChannelPolicy(scope.orgId, slackTeamId, channelId);
  if (!policy.enabled || !policy.workspaceAllowExternal || !policy.allowExternalPrompt) return;
  if ((await readSlackRoom(connection.botToken, channelId, signal)).audience !== "external") return;
  return { room: [slackTeamId, channelId] as [string, string], policy, personalAccountsOnly: !connection.allowTeamAccountsInChannels };
}

export async function requireMember(auth: MemberAuth) {
  const scope = memberScope(auth);
  if (!scope) throw new Error("A current workspace identity is required.");
  if (isExternalSlackSender(auth)) {
    if (!await verifiedExternalSlackRoom(auth)) throw new Error("External Slack access is no longer available.");
    return scope;
  }
  if (isExternalImessageSender(auth)) {
    if (!await currentImessageLink(auth.current)) {
      throw new Error("External iMessage group access is no longer available.");
    }
    return scope;
  }
  const attrs = auth.current?.attributes;
  if (attrs?.scheduledOccurrenceId) {
    if (typeof attrs.threadId !== "string" || typeof attrs.scheduledSegmentId !== "string") {
      throw new Error("This scheduled run has no verified recipient.");
    }
    if (auth.current?.authenticator === "waka-slack") {
      const recipient = await verifySlackScheduledRun(scope, attrs.scheduledSegmentId, attrs.threadId,
        typeof attrs.slackTeamId === "string" ? attrs.slackTeamId : null);
      if (recipient === null) {
        if (attrs.scheduledRecipientMemberId || attrs.scheduledVisibility !== "org" || auth.current.principalId !== scope.orgId) {
          throw new Error("slack_member_unavailable");
        }
      } else if ((attrs.scheduledVisibility === "org" || attrs.scheduledRecipientMemberId) && recipient !== attrs.scheduledRecipientMemberId) {
        // A member-bound team task must never fall back to installation-only access.
        throw new Error("slack_member_unavailable");
      }
      return scope;
    }
    if (auth.current?.authenticator === "waka-web") {
      const { segment } = await verifyWebScheduledRun(scope, attrs.scheduledSegmentId, attrs.threadId);
      if (attrs.webRecipientUserId !== undefined && attrs.webRecipientUserId !== segment.turn.createdByUserId) {
        throw new Error("This scheduled run has no verified web recipient.");
      }
      return scope;
    }
    if (auth.current?.authenticator === "waka-telegram") {
      if (typeof attrs.telegramUserId !== "string" ||
          !await verifyTelegramScheduledRun(auth.current, attrs.telegramUserId, attrs.scheduledSegmentId)) {
        throw new Error("This scheduled run has no verified Telegram recipient.");
      }
      return scope;
    }
    if (auth.current?.authenticator === "waka-imessage") {
      if (!await verifyImessageScheduledRun(auth.current, attrs.scheduledSegmentId)) {
        throw new Error("This scheduled run has no verified iMessage recipient.");
      }
      return scope;
    }
    if (typeof attrs.waUserId !== "string") {
      throw new Error("This scheduled run has no verified WhatsApp recipient.");
    }
    await verifyScheduledRun(scope, attrs.scheduledSegmentId, attrs.waUserId, attrs.threadId);
  } else if (auth.current?.authenticator === "waka-whatsapp") {
    // The binding lookup joins the current membership.
    await verifyInteractiveWhatsapp(auth.current);
  } else {
    const member = scope.userId && await db.query.member.findFirst({ where: { organizationId: scope.orgId, userId: scope.userId }, columns: { id: true } }).then((row) => row ?? null);
    if (!member || member.id !== scope.memberId) throw new Error("A current workspace member is required.");
    if (auth.current?.authenticator === "waka-telegram" &&
        (typeof attrs?.telegramUserId !== "string" || !await currentTelegramLink(auth.current, attrs.telegramUserId))) {
      throw new Error("Your Telegram account is no longer linked.");
    }
    if (auth.current?.authenticator === "waka-imessage" && !await currentImessageLink(auth.current)) {
      throw new Error("Your iMessage number is no longer linked.");
    }
  }
  return scope;
}

// External service principals share an organization ID. Bind each answer to the original Slack sender and thread.
export function sameInteractiveRequester(requester: MemberAuth["current"], responder: MemberAuth["current"]) {
  if (!requester || !responder || requester.principalId !== responder.principalId ||
      requester.authenticator !== responder.authenticator || requester.issuer !== responder.issuer ||
      requester.attributes.scheduledOccurrenceId || responder.attributes.scheduledOccurrenceId) return false;
  if (requester.principalType === "user" && responder.principalType === "user") {
    return typeof requester.attributes.memberId === "string" && requester.attributes.memberId === responder.attributes.memberId;
  }
  if (isExternalImessageSender({ current: requester }) && isExternalImessageSender({ current: responder })) {
    return requester.attributes.orgId === requester.principalId &&
      ["orgId", "imessageHandle", "imessageThreadId"].every((key) =>
        typeof requester.attributes[key] === "string" && !!requester.attributes[key] &&
        requester.attributes[key] === responder.attributes[key]);
  }
  return isExternalSlackSender({ current: requester }) && isExternalSlackSender({ current: responder }) &&
    requester.attributes.orgId === requester.principalId &&
    ["orgId", "slackTeamId", "slackUserId", "slackThreadId"].every(key =>
      typeof requester.attributes[key] === "string" && !!requester.attributes[key] &&
      requester.attributes[key] === responder.attributes[key]);
}

export function needsUserApproval(auth: MemberAuth) {
  if (auth.current?.attributes.scheduledOccurrenceId) {
    const channel = reminderChannelName(auth.current.authenticator);
    return { type: "denied" as const, reason: `This action needs approval. Ask the person to request it in their ${channel} chat.` };
  }
  if (auth.current?.authenticator === "waka-imessage" && auth.current.attributes.imessageChatType === "group") {
    return { type: "denied" as const, reason: "Actions that need approval cannot be approved in an iMessage group chat. Ask me in your 1:1 iMessage chat instead." };
  }
  return "user-approval" as const;
}

export function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function parseToolInput<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new Error("Invalid tool arguments. Check the input schema.");
  return result.data;
}

export const CALL_FAILED = "This call failed. Tell the user it could not be checked. Treat only a successful empty response as no results.";
export const WRITE_UNKNOWN = "The outcome is unknown and may already have taken effect. Check the result before retrying.";
