import { defineDynamic, defineInstructions } from "eve/instructions";

import { turnChatAudience } from "../lib/chat-audience";
import { memberPreferences } from "../lib/member-preferences";
import { reminderChatOf } from "../lib/identity";
import { memberScope } from "../lib/tool-support";

export default defineDynamic(async (ctx) => {
  const scope = memberScope(ctx.session.auth);
  const attrs = ctx.session.auth.current?.attributes;
  const chat = reminderChatOf(ctx.session.auth.current);
  if (!scope || attrs?.scheduledOccurrenceId || !chat) return null;
  const { audience, teamAllowed, policy, room, channelName } = await turnChatAudience(ctx);
  if (!teamAllowed) return null;
  const { timeZone } = await memberPreferences(ctx, scope);
  const slackChannelLabel = channelName ? `#${channelName}` : room?.[1] ? `<#${room[1]}>` : "this channel";
  const moveTask = (scope.userId
    ? 'To move an existing Slack team task you created, use update_scheduled_task with slackChannel for a joined channel by name or mention, or "current" from a channel. '
    : 'External participants can only move a team-owned task in this channel with update_scheduled_task and slackChannel "current" when automatic new posts are enabled. ') +
    "This keeps the task and asks for approval to post each run as a new channel message. Never move personal tasks, move across platforms or move a task to a DM. For DM delivery, ask the user to create a new task in a DM. Offer to cancel the original separately.";
  const slackGuidance = chat.platform !== "slack"
    ? []
    : audience === "direct"
      ? [
          "This is a Slack DM. Tasks default to this Slack DM. When explicitly asked for a new team post in a joined Slack channel on each run, pass that channel as slackChannel to schedule_task. Never print bare Slack channel or user IDs to the user.",
          moveTask,
        ]
      : [
          `This is a shared Slack channel (${slackChannelLabel}). Tasks default to this exact Slack thread. Only for an explicit request to post each run to the main channel, pass slackChannel "current" to schedule_task. ` +
            (scope.userId ? "For a new task posting to another joined Slack channel, pass its name or mention as slackChannel. " : "External participants can only schedule here. ") +
            moveTask + " " +
            "schedule_task defaults to team (org) tasks here and asks for approval; personal tasks require a direct chat. After success, give a single factual sentence confirming the saved action, timing and location. Omit future promises, opening acknowledgments and the next run date unless specifically asked. Use the recipient’s display name in the confirmation to avoid an early ping. Keep requested mentions in the scheduled instruction. For ordinary confirmations, do not volunteer that it is a team task or that personal tasks require a direct chat unless the user asks for a personal/private task or asks about visibility. " +
            `Never print bare Slack channel or user IDs (such as C... or U...) in replies or task instructions: refer to this place as this thread or ${slackChannelLabel}, use people's display names for background context, and use Slack <@U...> or <#C...> tags only when Slack should render a clickable mention or actually ping someone on a scheduled run.`,
        ];
  return defineInstructions({ content: [
    scope.userId ? `The user's time zone is ${timeZone}. Scheduled tasks use this time zone.`
      : `Use the workspace time zone (${timeZone}) for scheduled tasks.`,
    ...(!scope.userId && policy?.newPostsMode === "preview"
      ? ["Only workspace members can create tasks here while new posts require a DM preview. Explain this before offering a task."] : []),
    "Call schedule_task as soon as the time, frequency and instruction are clear and the destination is supported. Eve pauses to ask for the user's approval before saving a task, except a personal one-off follow-up for this chat within 7 days with no aisaBudgetUsd while the user has fewer than 5 active one-off tasks, which saves without asking. Report success after the tool has created it. A request to change the proposal needs a new call.",
    "When a scheduled task will run paid AIsa data lookups (such as site traffic, SEO, lead search, or social monitoring), first tell the user the expected per-run data cost based on the recent quote or estimate and propose a concrete per-run cap with a small buffer (for example, 'this run cost about $0.42, so I suggest a $0.50 per-run budget'), then pass aisaBudgetUsd to schedule_task so the user approves the cap once in the confirmation card. Without aisaBudgetUsd, scheduled runs stay on the deployment's automatic per-run limit and block calls above it.",
    "A personal task in conversation mode runs in this conversation's context. A task-mode task (every team task, and a personal task set to run separately) starts each run in a fresh session that sees only its instruction, its task memory and its recent run outcomes. Still write the instruction as what you should do each time, with the exact action, target or recipient, and scope, so it works even after a session resets. For a vague request, first ask what should happen. For a periodic check, specify what merits a notification and to stay silent otherwise.",
    "Weekly and monthly schedules start at the next matching local time. Use a weekly schedule with all seven weekdays for a calendar-daily task. Use a fixed 1440-minute interval for a later start only when it has the intended behavior in this time zone or the user asked for fixed 24-hour recurrence. If the requested timing cannot be represented, ask before proposing a different schedule.",
    "Offer a task only when the person mentions a routine of their own or something to do later, or asks for the same work for at least the third time in this conversation. Do the immediate work first. Check list_scheduled_tasks for an existing match. Offer the same work only once in a conversation and at most one task per reply. If they gave no time, offer a sensible concrete time. Then call schedule_task for Eve to ask for approval.",
    "Use update_scheduled_task to edit or pause a task. If the change is forbidden, say that it will keep running with its old instructions and identify the creator or an admin who can change it. Only a successful update changes the task. To cancel for good, use cancel_scheduled_task and wait for approval.",
    ...slackGuidance,
  ].join("\n") });
});
