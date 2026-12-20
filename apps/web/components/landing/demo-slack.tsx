import { ChevronDown, Hash, Plus, SendHorizontal } from "lucide-react";
import { ChannelLogo } from "@/components/brand-icons";
import type { DemoMessage, DemoReaction, DemoScene, LandingCopy } from "@/components/landing/copy";
import type { ChatSample } from "@/components/landing/product-copy";
import { FileIcon, SceneChips, SceneStack, type SkinProps } from "@/components/landing/demo-parts";
import { SampleAvatar } from "@/components/landing/sample-avatar";
import { APPROVAL_COPY, localizeApprovalOutcome } from "@/lib/approval-copy";
import type { Locale } from "@/lib/locale";
import { WakaMark } from "@/components/waka-mark";

type Copy = LandingCopy["demo"]["slack"];

/**
 * The demo as Slack in its default Aubergine theme: the purple sidebar with the workspace's channels, then the selected
 * channel. Waka answers an @mention in a thread, so each scene is one thread: the first message with its reply count, the
 * replies indented under it. An approval is drawn as Eve's Slack card, which becomes the answered card once the next
 * message arrives.
 */
export function SlackSkin({ copy, scene, live, shown, pick, locale }: SkinProps<Copy> & { locale: Locale }) {
  const current = copy.scenes[scene];
  return (
    <div className="grid h-full min-w-0 bg-white text-[#1D1C1D] md:grid-cols-[220px_minmax(0,1fr)]">
      <div className="hidden flex-col gap-4 bg-[#3F0E40] py-4 text-white md:flex">
        <span className="flex items-center gap-1 px-4 text-[17px] font-extrabold">
          {copy.workspace}
          <ChevronDown aria-hidden className="size-4" />
        </span>
        <div className="flex flex-col gap-0.5 px-2">
          <span className="flex items-center gap-1 px-2 pb-1 text-[14px] text-white/70">
            <ChevronDown aria-hidden className="size-3.5" />
            {copy.channels}
          </span>
          {copy.scenes.map((s, index) => (
            <button
              key={s.chat}
              type="button"
              aria-pressed={index === scene}
              onClick={() => pick(index)}
              className={`flex h-8 items-center gap-2 rounded-[6px] px-3 text-left text-[15px] transition-colors ${index === scene ? "bg-[#1164A3] font-bold text-white" : "text-white/70 hover:bg-white/10"}`}
            >
              <Hash aria-hidden className="size-4 shrink-0" />
              <span className="truncate">{s.chat}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-col">
        <div className="flex h-[52px] items-center gap-1 border-b border-[#E8E8E8] px-5 text-[17px] font-extrabold">
          <span className="truncate"># {current.chat}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0" />
        </div>
        <SceneChips scenes={copy.scenes} scene={scene} pick={pick} name={(s) => `# ${s.chat}`} active="border-[#1164A3] bg-[#1164A3] text-white" />
        <div className="flex-1">
          <SceneStack
            scenes={copy.scenes}
            scene={scene}
            live={live}
            shown={shown}
            className="gap-4 px-4 py-4 sm:px-5"
            // Replies hang under the thread's first message, as in an open thread.
            item={(_, index) => (index > 0 ? "ml-[18px] border-l-2 border-[#E8E8E8] pl-3 sm:ml-[46px]" : "")}
            render={(message, index, s, answered) => (
              <SlackMessage
                message={message}
                replies={index === 0 ? s.messages.filter((m) => m.kind !== "divider").length - 1 : 0}
                repliesText={copy.replies}
                // Only the person who asked can answer the approval.
                approval={{ locale, answered, approver: lastPerson(s.messages.slice(0, index)) }}
              />
            )}
          />
        </div>
        <div className="m-4 mt-0 flex items-center gap-2 rounded-[8px] border border-[#BBBBBB] px-3 py-2.5 text-[15px] text-[#868686]">
          <Plus aria-hidden className="size-5 shrink-0 rounded-full bg-[#EDEDED] p-0.5" />
          <span className="min-w-0 flex-1 truncate">{copy.composer.replace("{chat}", `#${current.chat}`)}</span>
          <SendHorizontal aria-hidden className="size-4 shrink-0" />
        </div>
      </div>
    </div>
  );
}

/**
 * One scene as a still Slack thread: the channel name, then every message, replies indented and approvals answered. For
 * server-rendered pages (`/product`), which show the homepage demo's conversations without its animated window.
 */
export function SlackThreadStill({ copy, scene, sample, locale }: { locale: Locale; copy: Copy; scene: DemoScene; sample: string }) {
  const messages = scene.messages.filter((message) => message.kind !== "divider");
  return (
    <figure aria-label={scene.label} className="m-0 flex min-w-0 flex-col overflow-hidden rounded-[16px] border border-[#E5E5E5] bg-white text-sm text-[#1D1C1D]">
      <figcaption className="flex h-[52px] items-center gap-2 border-b border-[#E8E8E8] px-4 text-[17px] font-extrabold sm:px-5">
        <ChannelLogo id="slack" className="size-5 shrink-0" />
        <span className="truncate"># {scene.chat}</span>
        <span className="ml-auto shrink-0 rounded-full border border-[#E5E5E5] px-2 py-0.5 text-xs font-normal text-[#68645b]">{sample}</span>
      </figcaption>
      <ol className="flex flex-col gap-4 px-4 py-5 sm:px-5">
        {messages.map((message, index) => (
          <li key={index} className={index > 0 ? "ml-[18px] border-l-2 border-[#E8E8E8] pl-3 sm:ml-[46px]" : ""}>
            <SlackMessage
              message={message}
              replies={index === 0 ? messages.length - 1 : 0}
              repliesText={copy.replies}
              approval={{ locale, answered: true, approver: lastPerson(messages.slice(0, index)) }}
            />
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** A sheet cell that is a number (orders, stock, counts) sits on the right, like a spreadsheet. */
const NUMERIC = /^[\d.,%]+$/;

/**
 * An audience page's hero sample: one Slack thread (the @mention, then Waka's reply in the thread) whose spreadsheet opens
 * in place on click, showing the first rows Waka sent and a note on what the rest of the sheet holds. A native
 * `<details>`, so the page stays a Server Component and every row is in the HTML while closed.
 */
export function SlackSheetSample({ sample, sampleTag }: { sample: ChatSample; sampleTag: string }) {
  const { sheet } = sample;
  return (
    <figure aria-label={sample.label} className="m-0 flex min-w-0 flex-col overflow-hidden rounded-[16px] border border-[#E5E5E5] bg-white text-sm text-[#1D1C1D]">
      <figcaption className="flex h-[52px] items-center gap-2 border-b border-[#E8E8E8] px-4 text-[17px] font-extrabold sm:px-5">
        <ChannelLogo id="slack" className="size-5 shrink-0" />
        <span className="truncate"># {sample.chat}</span>
        <span className="ml-auto shrink-0 rounded-full border border-[#E5E5E5] px-2 py-0.5 text-xs font-normal text-[#68645b]">{sampleTag}</span>
      </figcaption>
      <ol className="flex flex-col gap-4 px-4 py-5 sm:px-5">
        <li>
          <SlackMessage message={{ kind: "person", who: sample.who, time: sample.askTime, mention: true, text: sample.ask }} />
        </li>
        <li className="ml-[18px] min-w-0 border-l-2 border-[#E8E8E8] pl-3 sm:ml-[46px]">
          <div className="flex w-full min-w-0 items-start gap-2.5">
            <span className="flex size-9 shrink-0 overflow-hidden rounded-[8px] bg-[#1029D6]">
              <WakaMark aria-hidden className="size-9" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col items-stretch gap-1">
              <span className="flex flex-wrap items-baseline gap-x-1.5">
                <b className="text-[15px] font-extrabold">Waka</b>
                <span className="rounded-[3px] bg-[#EBEBEB] px-1 text-[10px] font-bold text-[#616061]">APP</span>
                <span className="text-xs text-[#616061]">{sample.replyTime}</span>
              </span>
              <p className="m-0 text-[15px] leading-[1.47]">{sample.reply}</p>
              <details className="group mt-1 min-w-0 overflow-hidden rounded-[8px] border border-[#DDDDDD] bg-white">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-3 py-2.5 transition-colors hover:bg-[#F7F7F7] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1029D6] [&::-webkit-details-marker]:hidden">
                  <FileIcon type="sheet" />
                  <b className="min-w-0 flex-1 truncate text-sm font-bold">{sample.file}</b>
                  <ChevronDown aria-hidden className="size-4 shrink-0 text-[#616061] transition-transform group-open:rotate-180" />
                </summary>
                <div className="overflow-x-auto border-t border-[#E5E5E5]">
                  <table className="w-full border-collapse text-[13px] tabular-nums">
                    <thead>
                      <tr>
                        {sheet.columns.map((column, index) => (
                          <th key={column} scope="col" className={`border-b border-[#E5E5E5] px-3 py-2 font-medium whitespace-nowrap text-[#5E5E5E] ${NUMERIC.test(sheet.rows[0]?.cells[index] ?? "") ? "text-right" : "text-left"}`}>
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sheet.rows.map((row, rowIndex) => (
                        <tr key={rowIndex} className="border-b border-[#EDEDED]">
                          {row.cells.map((cell, index) => (
                            <td key={index} className={`px-3 py-2 whitespace-nowrap ${NUMERIC.test(cell) ? "text-right" : "text-left"}`}>
                              {row.mark === index ? <span className="bg-[#FFF3DC] px-1.5 py-0.5 font-medium text-[#8A5300]">{cell}</span> : cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="m-0 px-3 py-2 text-xs leading-[1.5] text-[#68645b]">{sheet.note}</p>
                </div>
              </details>
            </div>
          </div>
        </li>
      </ol>
    </figure>
  );
}

/** Slack's flat message: a rounded-square avatar, the bold name and a gray time, then the content. */
function SlackMessage({ message, replies = 0, repliesText, approval }: {
  message: DemoMessage;
  replies?: number;
  repliesText?: string;
  approval?: { locale: Locale; answered: boolean; approver?: string };
}) {
  if (message.kind === "divider") return null;
  const waka = message.kind === "waka";
  return (
    <div className="flex w-full min-w-0 items-start gap-2.5">
      {waka ? (
        <span className="flex size-9 shrink-0 overflow-hidden rounded-[8px] bg-[#1029D6]">
          <WakaMark aria-hidden className="size-9" />
        </span>
      ) : (
        <SampleAvatar name={message.who} className="size-9 rounded-[8px] text-xs" />
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span className="flex flex-wrap items-baseline gap-x-1.5">
          <b className="text-[15px] font-extrabold">{waka ? "Waka" : message.who}</b>
          {waka ? <span className="rounded-[3px] bg-[#EBEBEB] px-1 text-[10px] font-bold text-[#616061]">APP</span> : null}
          <span className="text-xs text-[#616061]">{message.time}</span>
        </span>
        {waka && message.buttons && approval ? (
          <ApprovalCard prompt={message.text} buttons={message.buttons} {...approval} />
        ) : (
          <p className="m-0 text-[15px] leading-[1.47]">
            {message.kind === "person" && message.mention ? <span className="rounded-[3px] bg-[#E8F5FA] px-0.5 text-[#1264A3]">@Waka</span> : null}
            {message.kind === "person" && message.mention ? " " : null}
            {message.text}
          </p>
        )}
        {waka && message.file ? (
          <span className="mt-1 flex w-[300px] max-w-full items-center gap-3 rounded-[8px] border border-[#DDDDDD] bg-white px-3 py-2.5">
            <FileIcon type={message.file.type} />
            <span className="flex min-w-0 flex-col">
              <b className="truncate text-sm font-bold">{message.file.name}</b>
              <span className="text-xs text-[#616061]">{message.file.size}</span>
            </span>
          </span>
        ) : null}
        {message.reactions ? <Reactions reactions={message.reactions} /> : null}
        {replies > 0 && repliesText ? (
          <span className="mt-0.5 flex items-center gap-1.5 text-[13px] font-bold text-[#1264A3]">
            <span className="flex size-5 overflow-hidden rounded-[4px] bg-[#1029D6]">
              <WakaMark aria-hidden className="size-5" />
            </span>
            {repliesText.replace("{n}", String(replies))}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Reactions({ reactions }: { reactions: readonly DemoReaction[] }) {
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {reactions.map((reaction) => (
        <span key={reaction.emoji} className="inline-flex h-6 items-center gap-1 rounded-full border border-[#1D9BD1]/40 bg-[#E8F5FA] px-2 text-xs font-semibold text-[#1264A3]">
          <span>{reaction.emoji}</span>
          {reaction.count}
        </span>
      ))}
    </span>
  );
}

/**
 * Eve's approval card: the request in bold, a gray note, then Deny and the green primary Approve (Block Kit's default and
 * primary buttons). When someone answers, Eve replaces the buttons with a check, the choice, and who answered.
 */
function ApprovalCard({ prompt, buttons, answered, approver, locale }: { locale: Locale; prompt: string; buttons: readonly string[]; answered: boolean; approver?: string }) {
  const [approve, deny] = buttons;
  return (
    <div className="mt-0.5 flex w-[440px] max-w-full flex-col gap-2 rounded-[8px] border border-[#DDDDDD] bg-white px-4 py-3">
      <b className="text-[15px] leading-[1.47] font-bold">{prompt}</b>
      {/* Keep the footprint of both states, including wrapped text at narrow widths. */}
      <div className="grid">
        <div aria-hidden={!answered} className={`col-start-1 row-start-1 flex flex-col gap-2 ${answered ? "" : "invisible"}`}>
          <span className="text-[15px]">
            <span aria-hidden>✅ </span>
            <b className="font-bold">{localizeApprovalOutcome("accepted", locale, approver ? `@${approver}` : undefined)}</b>
          </span>
        </div>
        <div aria-hidden={answered} className={`col-start-1 row-start-1 flex flex-col gap-2 ${answered ? "invisible" : ""}`}>
          <span className="text-[13px] text-[#616061]">{APPROVAL_COPY[locale].waitingStatus}</span>
          <span className="flex flex-wrap gap-2">
            <span className="inline-flex h-8 items-center rounded-[8px] border border-[#1D1C1D]/30 bg-white px-3 text-[14px] font-bold text-[#1D1C1D]">{deny}</span>
            <span className="inline-flex h-8 items-center rounded-[8px] border border-[#007A5A] bg-[#007A5A] px-3 text-[14px] font-bold text-white">{approve}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

function lastPerson(messages: readonly DemoMessage[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.kind === "person") return message.who;
  }
  return undefined;
}
