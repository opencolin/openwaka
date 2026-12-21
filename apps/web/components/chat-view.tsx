"use client";

import { reportReturnSurface } from "@/lib/analytics/access-flow";

import * as React from "react";
import Link from "next/link";
import { useChat } from "@chat-adapter/web/react";
import { APICallError, generateId, type UIMessage } from "ai";
import { ArrowUp, ArrowUpRight, CalendarClock, Paperclip, Square, X } from "lucide-react";
// Streamdown's word-by-word fade-in for the reply that is still streaming.
import "streamdown/styles.css";

import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { MessageResponse } from "@/components/ai-elements/message";
import { ChannelLogo } from "@/components/brand-icons";
import { webBatchCard } from "@/lib/batch-selection";
import { BatchApprovalChoices, ChatApprovalCard, ChatApprovalChoices } from "@/components/chat-approval-choices";
import { ChatCopyReply } from "@/components/chat-reply-parts";
import { ChatSignInCard } from "@/components/chat-sign-in-card";
import { COMPOSER_FIELD_CLASSES, ComposerSkillMirror, UserMessageText } from "@/components/chat-skill-highlight";
import { useModelSettings } from "@/components/model-picker";
import { PageLoadError } from "@/components/page-header";
import { WakaMark } from "@/components/waka-mark";
import { ChatSkeleton } from "@/components/workbench-loading";
import { ComposerAttachments, fileParts, UserAttachments, useChatAttachments } from "@/components/chat-attachments";
import { useWorkbenchOrg } from "@/components/workbench-state";
import { trackProductEvent } from "@/lib/analytics/product-client";
import type { ChatAppId } from "@/lib/chat-apps";
import { useLocale } from "@/lib/i18n";
import { MODEL_USE_DEFAULT, modelDisplayName } from "@/lib/model-catalog";
import { modelCommandPrefix, parseModelCommand, type ModelCommand } from "@/lib/model-command";
import type { Locale } from "@/lib/locale";
import { ChatStarterButton } from "@/components/chat-starter-button";
import { featuredChatStarters, skillCommandText } from "@/lib/skill-showcase";
import { useDemo } from "@/lib/state";
import { useSkillsList } from "@/lib/use-skills";
import { cn } from "@/lib/utils";
import {
  WEB_CHAT_INTRO,
  canRestoreDraft,
  stopWebSend,
  parseApprovalCardContent,
  parseChatSignIn,
  resolveChatMessagePrompt,
  scheduledReply,
  splitLeadingSkillCommand,
  webReplyPrefix,
  withoutNarration,
  type ChatPromptOption,
  type PromptHistoryEntry,
  type ResolvedMessagePrompt,
} from "@/lib/web-chat";

/** The Eve web channel (apps/web/agent/channels/web.ts): POST streams a reply, GET returns the thread's history. */
const CHAT_API = "/eve/v1/web";
/** How often an open, visible chat page rereads the history for scheduled results that arrived in the background. */
const HISTORY_REFRESH_MS = 30_000;
const PENDING_REFRESH_MS = 5_000;
const MAX_REPLY_WAIT_MS = 30 * 60_000;

type InterruptedSend = { user: UIMessage; priorId?: string; since: number; confirmed: boolean };
type ChatHistory = { messages: UIMessage[]; pending?: string[]; handled?: string[] };

/** Chat with the team's Waka in the browser. The server picks the conversation from the signed-in member and team. */
export function ChatView({ chatApps }: { chatApps: ChatAppId[] }) {
  const { t } = useLocale();
  const { orgId } = useWorkbenchOrg();
  const [attempt, setAttempt] = React.useState(0);
  const [history, setHistory] = React.useState<{ orgId: string; messages: UIMessage[] } | "error" | null>(null);

  React.useEffect(() => {
    if (!orgId) return;
    let live = true;
    fetch(CHAT_API, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: { messages: UIMessage[] }) => live && setHistory({ orgId, messages: body.messages }))
      .catch(() => live && setHistory("error"));
    return () => {
      live = false;
    };
  }, [orgId, attempt]);

  if (history === "error") {
    return <PageLoadError message={t("chatLoadError")} onRetry={() => { setHistory(null); setAttempt((n) => n + 1); }} />;
  }
  if (!orgId || history?.orgId !== orgId) return <ChatSkeleton />;
  // A team switch starts the other team's conversation.
  return <ChatConversation key={orgId} initialMessages={history.messages} chatApps={chatApps} />;
}

function ChatConversation({ initialMessages, chatApps }: { initialMessages: UIMessage[]; chatApps: ChatAppId[] }) {
  const { t, locale } = useLocale();
  const [draft, setDraft] = React.useState(() =>
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("prompt") ?? "" : "",
  );
  const { state: skillsState } = useSkillsList();
  const [promptHistory, setPromptHistory] = React.useState<Record<string, PromptHistoryEntry>>({});
  const submittingOptionRef = React.useRef(false);
  const [interrupted, setInterrupted] = React.useState<InterruptedSend[]>([]);
  const pending = interrupted.find(send => send.confirmed);
  const [introReply, setIntroReply] = React.useState<string | null>(null);
  const [seenStarters] = React.useState(() => new Set<string>());
  const [rejected, setRejected] = React.useState<UIMessage[]>([]);
  const [sendFailed, setSendFailed] = React.useState(false);
  const timedOut = React.useRef(false);
  const [request, setRequest] = React.useState<{ id: string; started: number; reply?: string } | null>(null);
  const seenReply = React.useRef<string | null>(null);
  const seenApproval = React.useRef(new Set<string>());
  const [stopping, setStopping] = React.useState(false);
  const [stopFailed, setStopFailed] = React.useState(false);
  const { messages, setMessages, sendMessage, status, stop, error } = useChat({
    api: CHAT_API,
    threadId: "chat",
    messages: initialMessages,
    onError: error => {
      timedOut.current = error.name === "TimeoutError" || (APICallError.isInstance(error) && error.statusCode === 504);
    },
    onFinish: ({ messages: sent, isAbort, isDisconnect, isError }) => {
      submittingOptionRef.current = false;
      const timeout = timedOut.current;
      timedOut.current = false;
      const index = sent.findLastIndex(message => message.role === "user");
      const user = sent[index];
      if (isAbort || !user) return;
      const priorId = sent[index - 1]?.id;
      const last = sent.at(-1);
      if (last?.role === "assistant" && textOf(last)) {
        setRequest(current => current?.id === user.id ? { ...current, reply: last.id } : current);
      }
      if (isError && !isDisconnect && !timeout) {
        if (last?.role === "assistant" && textOf(last)) setSendFailed(true);
        else rejectSend(user, priorId, last?.role === "assistant" ? last.id : undefined);
        return;
      }
      if (last?.role === "assistant" && textOf(last)) {
        if (!isError && !isDisconnect && user.parts.some(isIntro)) setIntroReply(last.id);
        return;
      }
      // A clean EOF can race admission. Confirm the exact delivery before showing a background wait.
      setInterrupted(current => [...current, { user, priorId, since: Date.now(), confirmed: false }]);
    },
  });

  function rejectSend(user: UIMessage, priorId?: string, emptyReplyId?: string) {
    if (user.parts.some(isIntro)) return;
    trackProductEvent("waka_message_send_failed", { org_id: orgId, channel: "web", reason: "admission_unconfirmed" });
    setSendFailed(true);
    if (priorId) {
      setPromptHistory(prev => priorId in prev ? { ...prev, [priorId]: { selectedLabel: null } } : prev);
    }
    setMessages(current => current.filter(message => message.id !== user.id && message.id !== emptyReplyId));
    if (canRestore.current) restoreDraft(user);
    else setRejected(current => current.some(item => item.id === user.id) ? current : [...current, user]);
  }

  function restoreDraft(user: UIMessage) {
    // Reserve the composer synchronously when several interrupted sends settle together.
    canRestore.current = false;
    setDraft(textOf(user));
    attachments.restore(fileParts(user));
    setRejected(current => current.filter(item => item.id !== user.id));
  }

  const { orgId } = useWorkbenchOrg();
  const attachments = useChatAttachments(orgId);
  const emptyDraft = canRestoreDraft(draft, attachments.items.length, attachments.skipped);
  const canRestore = React.useRef(emptyDraft);
  React.useLayoutEffect(() => { canRestore.current = emptyDraft; });
  const filePicker = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);
  const input = React.useRef<HTMLTextAreaElement>(null);
  const mirror = React.useRef<HTMLDivElement>(null);
  const [names, setNames] = React.useState<string[]>([]);
  const [dismissed, setDismissed] = React.useState(false);
  const [selected, setSelected] = React.useState(-1);
  const [caret, setCaret] = React.useState<number | null>(null);
  const prefix = !dismissed && caret !== null ? modelCommandPrefix(draft, caret) : null;
  const { settings } = useModelSettings(orgId, !!prefix);
  const commands: ModelCommand[] = !settings?.multiModelEnabled ? []
    : settings.deepModel === MODEL_USE_DEFAULT ? ["fast"] : ["fast", "deep"];
  const modelMatches = prefix?.commands.filter(command => commands.includes(command)) ?? [];
  const completing = !dismissed && /^\/[a-z0-9-]*$/.test(draft);
  const loadedOrgRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!orgId) return;
    // Load once per team so history bubbles, ?prompt= prefills, and starter clicks highlight immediately,
    // and refresh whenever slash autocomplete opens.
    if (loadedOrgRef.current === orgId && !completing) return;
    const controller = new AbortController();
    fetch(`/api/orgs/${encodeURIComponent(orgId)}/skill-commands`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.ok) {
          const { names: fetched } = (await response.json()) as { names: string[] };
          if (!controller.signal.aborted) {
            loadedOrgRef.current = orgId;
            setNames(fetched);
          }
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [completing, orgId]);
  const knownSkills = React.useMemo(() => new Set(names), [names]);
  const skillCommand = React.useMemo(() => splitLeadingSkillCommand(draft, knownSkills), [draft, knownSkills]);
  const modelCommand = parseModelCommand(draft);
  const showMirror = !!skillCommand || (!!modelCommand && commands.includes(modelCommand));
  const syncMirror = React.useCallback(() => {
    const textarea = input.current;
    const backdrop = mirror.current;
    if (!textarea || !backdrop) return;
    backdrop.scrollTop = textarea.scrollTop;
    backdrop.scrollLeft = textarea.scrollLeft;
    const scrollbarWidth = Math.max(0, textarea.offsetWidth - textarea.clientWidth);
    backdrop.style.right = `${scrollbarWidth}px`;
  }, []);
  React.useLayoutEffect(() => {
    if (!showMirror) return;
    syncMirror();
    const textarea = input.current;
    if (!textarea || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncMirror);
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [draft, showMirror, syncMirror]);
  const matches = completing ? names.filter((name) => name.startsWith(draft.slice(1))) : modelMatches;
  function complete(name: string) {
    if (prefix && (name === "fast" || name === "deep")) {
      const token = `!${name} `;
      const position = prefix.start + token.length;
      setDraft(draft.slice(0, prefix.start) + token + draft.slice(prefix.end).replace(/^ /, ""));
      setCaret(null);
      setSelected(-1);
      input.current?.focus();
      requestAnimationFrame(() => input.current?.setSelectionRange(position, position));
      trackProductEvent("waka_model_command", { org_id: orgId, command: name, stage: "selected" });
      return;
    }
    trackProductEvent("waka_skill_selected", { origin: "composer", org_id: orgId });
    setDraft(`/${name} `);
    setSelected(-1);
    input.current?.focus();
  }
  const streaming = status === "submitted" || status === "streaming";
  const busy = streaming || stopping;
  useHistoryRefresh(messages, streaming, interrupted, (history) => {
    if (history && !streaming) {
      const known = new Map(messages.map(message => [message.id, textOf(message)]));
      if (history.messages.some(message => known.get(message.id) !== textOf(message))) setMessages(history.messages);
    }
    const next: InterruptedSend[] = [];
    for (const send of interrupted) {
      const id = send.user.id;
      const recovered = history?.messages.some(message => message.role === "assistant" && message.id.startsWith(webReplyPrefix(id)) && textOf(message));
      if (recovered) {
        if (!send.user.parts.some(isIntro)) trackProductEvent("waka_reply_stream_recovered", {
          org_id: orgId, recovery_method: "history", delay_ms: Date.now() - send.since,
        });
        continue;
      }
      if (history?.handled?.includes(id)) continue;
      if (history?.pending?.includes(id)) {
        next.push(send.confirmed ? send : { ...send, confirmed: true });
      } else if ((!history && send.confirmed) || Date.now() - send.since < PENDING_REFRESH_MS) {
        next.push(send);
      } else {
        rejectSend(send.user, send.priorId);
      }
    }
    if (next.length !== interrupted.length || next.some((send, i) => send !== interrupted[i])) setInterrupted(next);
  });
  React.useEffect(() => {
    if (!interrupted.length) return;
    const deadline = interrupted[0]!.since + MAX_REPLY_WAIT_MS;
    const timer = window.setTimeout(() =>
      setInterrupted(current => current.filter(send => send.since + MAX_REPLY_WAIT_MS > Date.now())), Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [interrupted]);
  const last = messages.at(-1);
  const working = Boolean(pending) || (streaming && (last?.role !== "assistant" || !textOf(last)));
  const visible = React.useMemo(
    () => messages.filter((message) => (textOf(message) || (message.role === "user" && fileParts(message).length)) &&
      !(message.role === "user" && message.parts.some(isIntro))),
    [messages],
  );
  const visibleItems = React.useMemo(
    () => visible.map((message) => ({ id: message.id, role: message.role, text: textOf(message) })),
    [visible],
  );
  const hasUserTurn = visible.some((message) => message.role === "user");
  const skillsData = skillsState.status === "ready" ? skillsState.data : null;
  const starters = hasUserTurn || !skillsData
    ? []
    : featuredChatStarters(skillsData.managed, skillsData.skills, locale, 4);

  const setKey = JSON.stringify(starters.map(card => [card.source, card.name]));
  const introReported = React.useRef(false);
  React.useEffect(() => {
    if (!introReply || introReported.current || !visible.some(message => message.id === introReply)) return;
    introReported.current = true;
    trackProductEvent("waka_intro_rendered", { org_id: orgId, surface: "chat" });
  }, [introReply, visible, orgId]);

  // Clean `?prompt=` from the URL and focus the composer after arriving from /skills.
  React.useEffect(() => {
    const url = new URL(window.location.href);
    reportReturnSurface(url.pathname + url.search, orgId);
    if (!url.searchParams.has("prompt")) return;
    url.searchParams.delete("prompt");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    input.current?.focus();
  }, [orgId]);

  // An empty conversation asks Waka to introduce itself; the server answers this at most once per conversation.
  // Sent after mount, so a mount React throws away (Strict Mode) never starts a request that gets cut off.
  const empty = initialMessages.length === 0;
  // Between mount and the introduction request, Waka already looks busy rather than the page looking empty.
  const waiting = working || (empty && messages.length === 0 && !error);
  const resolvedPrompts = React.useMemo(
    () =>
      visibleItems.map((_, index) =>
        resolveChatMessagePrompt({ messages: visibleItems, index, busy, waiting, promptHistory }),
      ),
    [visibleItems, busy, waiting, promptHistory],
  );
  const lastIndex = visibleItems.length - 1;
  const replyElement = React.useRef<HTMLDivElement>(null);
  const approvalElement = React.useRef<HTMLDivElement>(null);
  // Only a reply linked to our send, or the live bubble following that exact user message.
  const liveUser = messages.findLast(message => message.role === "user");
  const replyId = request && (visible.find(message => message.role === "assistant" && message.id.startsWith(webReplyPrefix(request.id)))?.id ??
    (streaming && liveUser?.id === request.id && last?.role === "assistant" ? last.id :
      request.reply ?? null));
  React.useEffect(() => {
    const element = replyElement.current?.querySelector("p, pre, li, table, h1, h2, h3, fieldset, [role=group]") ?? replyElement.current;
    if (!element || !request || !replyId || seenReply.current === request.id) return;
    return whenVisible(element, () => {
      if (seenReply.current === request.id) return;
      seenReply.current = request.id;
      trackProductEvent("waka_reply_first_visible", {
        org_id: orgId, elapsed_ms: Math.round(performance.now() - request.started), streaming, reply_kind: "text",
      });
    });
  }, [orgId, request, replyId, streaming]);

  const activePromptId = lastIndex >= 0 && resolvedPrompts[lastIndex] && !resolvedPrompts[lastIndex].disabled
    ? visibleItems[lastIndex]!.id
    : null;
  const approvalId = activePromptId && resolvedPrompts[lastIndex]?.prompt.kind === "approval" ? activePromptId : null;
  React.useEffect(() => {
    const card = approvalElement.current?.querySelector("[data-slot=chat-approval-card], [data-slot=chat-batch-approval], [role=group]");
    if (!card || !approvalId || seenApproval.current.has(approvalId)) return;
    return whenVisible(card, () => {
      seenApproval.current.add(approvalId);
      trackProductEvent("waka_approval_presented", { org_id: orgId, channel: "web", delivery_evidence: "viewport" });
    });
  }, [orgId, approvalId]);
  React.useEffect(() => {
    if (!busy) submittingOptionRef.current = false;
  }, [busy]);
  const askedIntro = React.useRef(false);
  React.useEffect(() => {
    if (!empty || askedIntro.current) return;
    const timer = window.setTimeout(() => {
      askedIntro.current = true;
      void sendMessage({ text: WEB_CHAT_INTRO });
    });
    return () => window.clearTimeout(timer);
  }, [empty, sendMessage]);

  function send() {
    const text = draft.trim();
    const files = attachments.files;
    if ((!text && !files.length) || busy || attachments.blocked) return;
    const options = activePromptId && !files.length ? resolvedPrompts[lastIndex]?.prompt.options : undefined;
    const choice = options?.[1]?.budget && options.find(option => text === String(option.index) || text === option.label);
    if (activePromptId) {
      setPromptHistory((prev) =>
        activePromptId in prev ? prev : { ...prev, [activePromptId]: { selectedLabel: choice?.label ?? null } },
      );
    }
    setDraft("");
    attachments.clear();
    setSendFailed(false);
    setStopFailed(false);
    const id = generateId();
    setRequest({ id, started: performance.now() });
    const parts: UIMessage["parts"] = [...files];
    if (text) parts.push({ type: "text", text: choice?.label ?? text });
    void sendMessage({ id, parts, metadata: choice?.budget });
  }

  const selectPromptOption = React.useCallback((messageId: string, option: ChatPromptOption) => {
    if (busy || submittingOptionRef.current) return;
    submittingOptionRef.current = true;
    setSendFailed(false);
    setStopFailed(false);
    setPromptHistory((prev) => ({ ...prev, [messageId]: { selectedLabel: option.label } }));
    const metadata = option.batch
      ? { batchInteraction: option.batch.interactionId, batchSelection: option.batch.selection, batchPreview: option.batch.preview }
      : option.budget;
    const id = generateId();
    setRequest({ id, started: performance.now() });
    void Promise.resolve(sendMessage({ id, parts: [{ type: "text", text: option.label }], metadata })).finally(() => {
      submittingOptionRef.current = false;
    });
  }, [busy, sendMessage, setRequest, setStopFailed]);

  const stopTarget = pending?.user.id ?? (streaming ? messages.findLast(message => message.role === "user")?.id : undefined);
  const currentTarget = React.useRef(stopTarget);
  React.useLayoutEffect(() => {
    currentTarget.current = stopTarget;
    return () => { currentTarget.current = undefined; };
  }, [stopTarget]);

  async function stopTurn() {
    const messageId = stopTarget;
    if (!messageId || stopping) return;
    setStopping(true);
    setStopFailed(false);
    try {
      if (!await stopWebSend(messageId, () => currentTarget.current === messageId)) return;
      if (!pending) await stop();
      setInterrupted(current => current.filter(send => send.user.id !== messageId));
    } catch {
      setStopFailed(true);
    } finally {
      setStopping(false);
    }
  }

  return (
    <div className="mx-auto flex h-[calc(100svh-7.5rem)] w-full max-w-3xl flex-col md:h-[calc(100svh-6rem)]">
      <h1 className="sr-only">{t("navChat")}</h1>
      {visible.length === 0 && !waiting ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 text-center">
          <span aria-hidden><WakaMark className="size-11" /></span>
          <p className="text-lg font-medium text-foreground">{t("chatEmptyTitle")}</p>
          {sendFailed ? <p role="alert" className="text-sm text-destructive">{t("chatSendError")}</p> : null}
        </div>
      ) : (
        <Conversation className="min-h-0 flex-1">
          <ConversationContent className="gap-7 px-0 pt-4 pb-10 md:px-2">
            {visible.map((message, index) =>
              message.role === "assistant" ? (
                <div key={message.id} className="is-assistant flex gap-3.5" ref={node => {
                  if (message.id === replyId) replyElement.current = node;
                  if (message.id === approvalId) approvalElement.current = node;
                }}>
                  <AssistantAvatar />
                  <AssistantText
                    messageId={message.id}
                    orgId={orgId}
                    text={textOf(message)}
                    isAnimating={streaming && message.id === last?.id}
                    resolvedPrompt={resolvedPrompts[index] ?? null}
                    optionsGroupLabel={t("chatResponseOptions")}
                    onSelectOption={(option) => selectPromptOption(message.id, option)}
                  />
                </div>
              ) : (
                <div key={message.id} className="is-user flex flex-col items-end gap-1.5">
                  <UserAttachments files={fileParts(message)} />
                  {textOf(message) ? (
                    <p className="max-w-[85%] rounded-2xl rounded-br-xs bg-muted px-4 py-2.5 text-[15px] leading-6 break-words whitespace-pre-wrap text-foreground">
                      <UserMessageText text={textOf(message)} knownSkills={knownSkills} models={commands} />
                    </p>
                  ) : null}
                </div>
              ),
            )}
            {waiting ? (
              <div role="status" className="flex items-center gap-3.5">
                <AssistantAvatar />
                <span aria-hidden className="flex h-7 items-center gap-1">
                  {[0, 1, 2].map((dot) => <span key={dot} className="chat-typing-dot size-1.5 rounded-full bg-muted-foreground" />)}
                </span>
                <span className={pending ? "text-sm text-muted-foreground" : "sr-only"}>{t(pending ? "chatStillWorking" : "chatWorking")}</span>
              </div>
            ) : null}
            {sendFailed ? <p role="alert" className="pl-[42px] text-sm text-destructive">{t("chatSendError")}</p> : null}
          </ConversationContent>
          {/* Replies scroll away under a short fade instead of being cut off at the composer. */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-background to-transparent" />
          <ConversationScrollButton aria-label={t("chatScrollToBottom")} className="bottom-3 size-8 border-border bg-card text-foreground shadow-overlay hover:bg-muted" variant="outline" />
        </Conversation>
      )}
      {!hasUserTurn && !busy && !draft.trim() && starters.length > 0 ? (
        <section aria-label={t("chatStartersTitle")} className="mb-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground">
            <span className="font-medium">{t("chatStartersTitle")}</span>
            <Link href="/skills" className="inline-flex items-center gap-0.5 font-medium text-foreground/80 hover:text-primary">
              {t("chatStartersBrowseAll")}
              <ArrowUpRight className="size-3" aria-hidden />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {starters.map((card, index) => (
              <ChatStarterButton card={card} slot={index + 1} orgId={orgId} impressionKey={`${setKey}:${index}`} seen={seenStarters}
                key={`${card.source}:${card.name}`}
                onSelect={() => {
                  trackProductEvent("waka_skill_selected", { origin: "starter", source_kind: card.source, org_id: orgId });
                  setDraft(skillCommandText(card.name, card.prompts[0]));
                  input.current?.focus();
                }}
              />
            ))}
          </div>
        </section>
      ) : null}
      {stopFailed && (busy || pending) ? <p role="alert" className="mb-2 text-sm text-destructive">{t("chatStopError")}</p> : null}
      <RejectedDrafts drafts={rejected} canRestore={emptyDraft}
        restore={user => { restoreDraft(user); input.current?.focus(); }}
        discard={id => setRejected(current => current.filter(item => item.id !== id))} />
      <ChatAppsHint chatApps={chatApps} />
      <form
        className={cn(
          "relative rounded-2xl border border-input bg-card transition-colors focus-within:border-input-hover dark:bg-input/30",
          dragging && "border-primary ring-2 ring-primary/30",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          setDragging(false);
          attachments.add(event.dataTransfer.files, "drop");
          input.current?.focus();
        }}
      >
        <ComposerAttachments items={attachments.items} skipped={attachments.skipped} onAcknowledgeSkipped={attachments.acknowledgeSkipped}
          onRemove={attachments.remove} onRetry={attachments.retry} />
        {matches.length > 0 && (
          <ul id="skill-suggestions" role="listbox" aria-label={t(prefix ? "modelCommands" : "navSkills")}
            className="absolute inset-x-0 bottom-full z-10 mb-1 max-h-48 overflow-y-auto rounded-lg border bg-popover p-1 shadow-overlay">
            {matches.map((name, index) => (
              <li key={name} id={`skill-option-${index}`} role="option" aria-selected={selected === index}
                className="cursor-pointer rounded-sm px-3 py-2 text-sm hover:bg-accent aria-selected:bg-accent"
                onMouseDown={(event) => event.preventDefault()} onClick={() => complete(name)}>
                {prefix && settings ? (
                  <span className="flex items-center justify-between gap-3">
                    <span className="font-medium">!{name}</span>
                    <span className="truncate text-[13px] text-muted-foreground">
                      {modelDisplayName(name === "fast" ? settings.effectiveFastModel : settings.effectiveDeepModel)}
                    </span>
                  </span>
                ) : `/${name}`}
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-1.5 py-2 pr-2 pl-2.5">
          <input
            ref={filePicker}
            className="hidden"
            multiple
            onChange={(event) => {
              attachments.add(event.currentTarget.files ?? [], "picker");
              event.currentTarget.value = "";
              input.current?.focus();
            }}
            tabIndex={-1}
            type="file"
          />
          <button
            type="button"
            onClick={() => filePicker.current?.click()}
            aria-label={t("chatAttach")}
            title={t("chatAttach")}
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Paperclip aria-hidden className="size-[18px]" />
          </button>
          <div className="relative min-w-0 flex-1">
            {showMirror ? <ComposerSkillMirror mirrorRef={mirror} parts={skillCommand} text={draft} models={commands} /> : null}
            <textarea
              ref={input}
              name="message"
              aria-autocomplete="list"
              aria-controls={matches.length ? "skill-suggestions" : undefined}
              aria-activedescendant={matches[selected] ? `skill-option-${selected}` : undefined}
              rows={1}
              value={draft}
              onScroll={syncMirror}
              onSelect={event => {
                const { selectionStart, selectionEnd } = event.currentTarget;
                if (selectionStart !== caret || selectionStart !== selectionEnd) setCaret(null);
              }}
              onBlur={() => setCaret(null)}
              onPaste={(event) => {
                const files = [...event.clipboardData.files];
                if (!files.length) return;
                // Pasting a screenshot attaches it; pasted text, if any, still goes into the box.
                if (!event.clipboardData.getData("text/plain")) event.preventDefault();
                attachments.add(files, "paste");
              }}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
                setCaret(event.currentTarget.selectionStart);
                setSelected(-1);
                setDismissed(false);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                if (matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                  event.preventDefault();
                  const next = event.key === "ArrowDown" ? (selected + 1) % matches.length
                    : (selected <= 0 ? matches.length - 1 : selected - 1);
                  setSelected(next);
                  document.getElementById(`skill-option-${next}`)?.scrollIntoView({ block: "nearest" });
                  return;
                }
                if (matches.length && event.key === "Escape") {
                  setDismissed(true);
                  return;
                }
                const choice = matches[selected] ?? (prefix ? matches[0] : undefined);
                if (choice && (event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
                  event.preventDefault();
                  complete(choice);
                  return;
                }
                if (event.key !== "Enter" || event.shiftKey) return;
                event.preventDefault();
                send();
              }}
              placeholder={t("chatPlaceholder")}
              aria-label={t("chatPlaceholder")}
              className={cn(
                "field-sizing-content relative z-10 block max-h-52 min-h-9 w-full resize-none overflow-x-hidden overflow-y-auto bg-transparent outline-none placeholder:text-subtle-foreground",
                COMPOSER_FIELD_CLASSES,
                showMirror ? "text-transparent caret-foreground selection:bg-primary/20 selection:text-transparent dark:selection:bg-primary/35" : "text-foreground",
              )}
            />
          </div>
          {(busy || pending) && (
            <button
              type="button"
              onClick={() => void stopTurn()}
              disabled={stopping}
              aria-label={t("chatStop")}
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-colors hover:bg-foreground/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Square aria-hidden className="size-3 fill-current" />
            </button>
          )}
          {!busy && (
            <button
              type="submit"
              disabled={(!draft.trim() && !attachments.files.length) || attachments.blocked}
              aria-label={t("chatSend")}
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:bg-muted disabled:text-subtle-foreground"
            >
              <ArrowUp aria-hidden className="size-[18px]" strokeWidth={2.25} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function RejectedDrafts({ drafts, canRestore, restore, discard }: {
  drafts: UIMessage[];
  canRestore: boolean;
  restore: (user: UIMessage) => void;
  discard: (id: string) => void;
}) {
  const { t } = useLocale();
  if (!drafts.length) return null;
  return (
    <div className="mb-2 max-h-44 space-y-2 overflow-auto">
      {drafts.map(user => (
        <div key={user.id} className="rounded-xl border p-3 text-sm">
          <p className="whitespace-pre-wrap break-words">{textOf(user)}</p>
          <p className="break-all text-muted-foreground">{fileParts(user).map(file => file.filename).join(" · ")}</p>
          <div className="mt-2 flex gap-4">
            <button type="button" disabled={!canRestore} className="font-medium disabled:opacity-50"
              onClick={() => restore(user)}>{t("chatRestoreDraft")}</button>
            <button type="button" className="text-muted-foreground"
              onClick={() => discard(user.id)}>{t("chatDiscardDraft")}</button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Both the document and the content itself must be visible. */
function whenVisible(element: Element, report: () => void) {
  if (typeof IntersectionObserver === "undefined") return;
  let intersecting = false;
  const check = () => {
    if (intersecting && document.visibilityState === "visible") {
      cleanup();
      report();
    }
  };
  const observer = new IntersectionObserver(([entry]) => {
    intersecting = !!entry?.isIntersecting;
    check();
  });
  const cleanup = () => {
    observer.disconnect();
    document.removeEventListener("visibilitychange", check);
  };
  document.addEventListener("visibilitychange", check);
  observer.observe(element);
  return cleanup;
}

/** A reply as markdown. A scheduled task's result shows its heading line as a small label above the reply. */
function AssistantText({
  messageId,
  orgId,
  text,
  isAnimating,
  resolvedPrompt,
  optionsGroupLabel,
  onSelectOption,
}: {
  messageId: string;
  orgId?: string | null;
  text: string;
  isAnimating: boolean;
  resolvedPrompt: ResolvedMessagePrompt | null;
  optionsGroupLabel: string;
  onSelectOption: (option: ChatPromptOption) => void;
}) {
  const scheduled = isAnimating ? null : scheduledReply(text);
  const signIn = scheduled || resolvedPrompt ? null : parseChatSignIn(text);
  const markdown = scheduled ? scheduled.body : resolvedPrompt ? resolvedPrompt.prompt.body : signIn ? signIn.body : text;
  const batch = resolvedPrompt && webBatchCard(markdown);
  const approvalCard = resolvedPrompt && !batch && resolvedPrompt.prompt.kind === "approval"
    ? parseApprovalCardContent(markdown)
    : null;
  const prose = batch ? batch.intro : approvalCard ? approvalCard.intro : markdown;
  return (
    <div className="min-w-0 flex-1 pt-[3px] text-[15px] leading-7 text-foreground">
      {scheduled ? (
        <p className="mb-1 flex items-center gap-1.5 text-[13px] leading-6 text-muted-foreground">
          <CalendarClock aria-hidden className="size-3.5 shrink-0" strokeWidth={1.7} />
          {scheduled.heading}
        </p>
      ) : null}
      {prose ? (
        <MessageResponse animated caret="block" isAnimating={isAnimating}>{prose}</MessageResponse>
      ) : null}
      {signIn ? <ChatSignInCard messageId={messageId} orgId={orgId} service={signIn.service} url={signIn.url} settled={signIn.settled} /> : null}
      {batch && resolvedPrompt ? (
        <BatchApprovalChoices key={batch.id} card={batch} disabled={resolvedPrompt.disabled} onSelect={onSelectOption} />
      ) : approvalCard && resolvedPrompt ? (
        <ChatApprovalCard
          heading={approvalCard.heading}
          details={approvalCard.details}
          options={resolvedPrompt.prompt.options}
          disabled={resolvedPrompt.disabled}
          selectedLabel={resolvedPrompt.selectedLabel}
          groupLabel={optionsGroupLabel}
          onSelect={onSelectOption}
          className={prose ? "mt-3" : "mt-0.5"}
        />
      ) : resolvedPrompt ? (
        <ChatApprovalChoices
          options={resolvedPrompt.prompt.options}
          disabled={resolvedPrompt.disabled}
          selectedLabel={resolvedPrompt.selectedLabel}
          groupLabel={optionsGroupLabel}
          onSelect={onSelectOption}
        />
      ) : null}
      {prose && !isAnimating && !signIn && !resolvedPrompt ? <ChatCopyReply text={prose} /> : null}
    </div>
  );
}

/**
 * Read visible, idle conversations on focus and at the selected interval. A pending send waits for its own
 * answer, even when another tab or schedule also adds a reply. The stored and streamed copies have different ids.
 */
function useHistoryRefresh(messages: UIMessage[], streaming: boolean, interrupted: InterruptedSend[],
  onRead: (history: ChatHistory | null) => void) {
  const latest = React.useRef(messages);
  const deferred = React.useRef(false);
  React.useEffect(() => { latest.current = messages; }, [messages]);
  const apply = React.useEffectEvent(onRead);

  React.useEffect(() => {
    if (streaming && !interrupted.length) return;
    let reading = false;
    const controller = new AbortController();
    const query = new URLSearchParams();
    for (const { user } of interrupted) query.append("watch", user.id);
    const url = query.size ? `${CHAT_API}?${query}` : CHAT_API;
    async function refresh() {
      if (reading || document.visibilityState !== "visible") return;
      reading = true;
      const shown = latest.current;
      let history: ChatHistory | null = null;
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (response.ok) history = await response.json() as ChatHistory;
      } catch {
        // Confirmed deliveries keep polling through a temporary loss of connectivity.
      } finally {
        reading = false;
      }
      if (!controller.signal.aborted && latest.current === shown) apply(history);
    }
    // Keep tracking earlier sends during a follow-up, and replace the transcript once its live stream ends.
    if (interrupted.length || deferred.current) void refresh();
    deferred.current = streaming;
    const timer = window.setInterval(() => void refresh(), interrupted.length ? PENDING_REFRESH_MS : HISTORY_REFRESH_MS);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [streaming, interrupted]);
}

function AssistantAvatar() {
  return (
    <span aria-hidden className="shrink-0">
      <WakaMark className="size-7" />
    </span>
  );
}

const HINT_DISMISSED_KEY = "waka:chat-apps-hint-dismissed";

/**
 * A quiet, dismissible pointer to the chat apps this deployment has set up that the member hasn't linked yet.
 * Nothing when none is set up (admins find setup on Chat apps) or once dismissed in this browser.
 * Slack has no per-member link, so it counts whenever the team has connected its app.
 */
function ChatAppsHint({ chatApps }: { chatApps: ChatAppId[] }) {
  const { locale, t } = useLocale();
  const { channelViews, channelsReady, organizationId } = useDemo();
  const [dismissed, setDismissed] = React.useState(true);
  const telegramLinked = useOwnChatAppLinked(chatApps.includes("telegram") && organizationId ? `/api/orgs/${organizationId}/channels/telegram` : null);
  const imessageLinked = useOwnChatAppLinked(chatApps.includes("imessage") && organizationId ? `/api/orgs/${organizationId}/channels/imessage` : null);

  React.useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(HINT_DISMISSED_KEY);
    } catch {}
    const timer = window.setTimeout(() => setDismissed(stored === "1"));
    return () => window.clearTimeout(timer);
  }, []);

  if (dismissed || chatApps.length === 0) return null;
  if (chatApps.includes("whatsapp") && !channelsReady) return null;
  if (chatApps.includes("telegram") && telegramLinked === null) return null;
  if (chatApps.includes("imessage") && imessageLinked === null) return null;
  const whatsapp = channelViews.find((view) => view.platform === "whatsapp");
  const unlinked = chatApps.filter((app) =>
    app === "whatsapp" ? whatsapp?.phase !== "connected" : app === "telegram" ? telegramLinked === false : app === "imessage" ? imessageLinked === false : true,
  );
  if (unlinked.length === 0) return null;

  function dismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(HINT_DISMISSED_KEY, "1");
    } catch {}
  }

  return (
    <div role="note" className="mx-auto mb-2.5 flex max-w-full items-center gap-2.5 rounded-2xl bg-muted py-1 pr-1 pl-3 text-[13px] text-muted-foreground">
      <span aria-hidden className="flex shrink-0 items-center gap-1">
        {unlinked.map((app) => <ChannelLogo key={app} id={app} className="size-4" />)}
      </span>
      <span className="min-w-0">
        {t("chatAppsHint", { apps: listApps(unlinked, locale) })}{" "}
        <Link
          href={unlinked.length === 1 && unlinked[0] === "whatsapp" ? "/channels?connect=whatsapp" : "/channels"}
          className="font-medium whitespace-nowrap text-foreground underline-offset-4 hover:underline"
        >
          {t("navBots")} →
        </Link>
      </span>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t("chatAppsHintDismiss")}
        className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * Whether the member linked their own account in a chat app whose status route answers `{ available, linked }`
 * (Telegram, iMessage). Null while unknown or when `path` is null.
 */
function useOwnChatAppLinked(path: string | null): boolean | null {
  const [linked, setLinked] = React.useState<{ path: string; linked: boolean } | null>(null);
  React.useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    fetch(path, { signal: controller.signal, cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: { available: boolean; linked: boolean }) => setLinked({ path, linked: !body.available || body.linked }))
      .catch(() => {
        // Unknown counts as linked: the hint never nags on a guess.
        if (!controller.signal.aborted) setLinked({ path, linked: true });
      });
    return () => controller.abort();
  }, [path]);
  return path && linked?.path === path ? linked.linked : null;
}

const APP_NAMES: Record<ChatAppId, string> = { whatsapp: "WhatsApp", telegram: "Telegram", imessage: "iMessage", slack: "Slack" };

function listApps(apps: ChatAppId[], locale: Locale) {
  const names = apps.map((app) => APP_NAMES[app]);
  // Chinese copy spaces Latin names by hand; Intl's Chinese list has no spaces.
  if (locale === "zh") return names.join(" 或 ");
  return new Intl.ListFormat(locale, { type: "disjunction" }).format(names);
}

function isIntro(part: UIMessage["parts"][number]) {
  return part.type === "text" && part.text.trim() === WEB_CHAT_INTRO;
}

function textOf(message: UIMessage) {
  const text = message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
  return message.role === "assistant" ? withoutNarration(text) : text;
}
