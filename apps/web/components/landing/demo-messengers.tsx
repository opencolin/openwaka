import type { CSSProperties } from "react";
import { Mic, Paperclip, Plus, Search, Smile } from "lucide-react";
import type { DemoFile, DemoMessage, DemoScene, LandingCopy } from "@/components/landing/copy";
import { fileKind, FileIcon, lastText, SceneChips, SceneStack, type SkinProps } from "@/components/landing/demo-parts";
import { WakaMark } from "@/components/waka-mark";

type Demo = LandingCopy["demo"];

/** WhatsApp's beige chat wallpaper, drawn with two offset dot grids instead of an image. */
const WHATSAPP_WALLPAPER: CSSProperties = {
  backgroundColor: "#EFEAE2",
  backgroundImage: "radial-gradient(rgba(84,70,52,0.07) 1.2px, transparent 1.6px), radial-gradient(rgba(84,70,52,0.05) 1px, transparent 1.4px)",
  backgroundSize: "24px 24px, 24px 24px",
  backgroundPosition: "0 0, 12px 12px",
};

/** Telegram's default light wallpaper is a soft blue-green gradient. */
const TELEGRAM_WALLPAPER: CSSProperties = { backgroundImage: "linear-gradient(150deg, #CFE6CF 0%, #A9D6CF 45%, #BFDDE8 100%)" };

/**
 * The demo as WhatsApp: the chat list, then the chat with Waka on the beige wallpaper. Your messages are green on the
 * right with ticks, Waka's white on the left. This example uses numbered options for approval and
 * you reply with a number.
 */
export function WhatsappSkin({ copy, scene, live, shown, pick }: SkinProps<Demo["whatsapp"]>) {
  return (
    <div className="grid h-full min-w-0 bg-white text-[#111B21] md:grid-cols-[280px_minmax(0,1fr)]">
      <ChatList title={copy.chats} scenes={copy.scenes} scene={scene} pick={pick} active="bg-[#F0F2F5]" />
      <div className="flex min-w-0 flex-col">
        <div className="flex h-[56px] items-center gap-3 border-b border-[#E3E7E4] bg-[#EEF2EF] px-4">
          <WakaMark aria-hidden className="size-9 shrink-0" />
          <b className="text-[16px] font-medium">Waka</b>
        </div>
        <SceneChips scenes={copy.scenes} scene={scene} pick={pick} active="border-[#D9FDD3] bg-[#D9FDD3] text-[#008069]" />
        <div className="flex-1" style={WHATSAPP_WALLPAPER}>
          <SceneStack
            scenes={copy.scenes}
            scene={scene}
            live={live}
            shown={shown}
            className="gap-2 px-3 py-4 sm:px-12"
            render={(message) => <WhatsappMessage message={message} />}
          />
        </div>
        <div className="flex items-center gap-3 bg-[#F0F2F5] px-4 py-2.5 text-[#54656F]">
          <Plus aria-hidden className="size-6 shrink-0" />
          <span className="flex h-10 min-w-0 flex-1 items-center truncate rounded-full bg-white px-4 text-[15px] text-[#667781]">{copy.composer}</span>
          <Mic aria-hidden className="size-6 shrink-0" />
        </div>
      </div>
    </div>
  );
}

function WhatsappMessage({ message }: { message: DemoMessage }) {
  if (message.kind === "divider") {
    return <span className="mx-auto rounded-[8px] bg-white px-3 py-1 text-[12.5px] text-[#54656F] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]">{message.text}</span>;
  }
  const mine = message.kind === "person";
  return (
    <div className={`flex w-full min-w-0 ${mine ? "justify-end" : ""}`}>
      <div className={`flex max-w-[85%] min-w-0 flex-col gap-1 rounded-[8px] px-2 pt-1.5 pb-1 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] sm:max-w-[75%] ${mine ? "rounded-tr-none bg-[#D9FDD3]" : "rounded-tl-none bg-white"}`}>
        {message.kind === "waka" && message.file ? <MessengerFile file={message.file} className="rounded-[6px] bg-[#F5F6F6] p-2.5" meta="text-[#667781]" /> : null}
        <p className="m-0 px-1 text-[14.5px] leading-[1.4] whitespace-pre-line">
          {message.text}
          {/* Eve's text form of an approval: numbered options, answered with the number. */}
          {message.kind === "waka" && message.options ? `\n\n${message.options.map((option, index) => `${index + 1}. ${option}`).join("\n")}` : null}
        </p>
        <span className="flex items-center justify-end gap-1 self-end text-[11px] text-[#667781]">
          {message.time}
          {mine ? <Ticks /> : null}
        </span>
      </div>
    </div>
  );
}

/** WhatsApp's blue double ticks: delivered and read. */
function Ticks() {
  return (
    <svg aria-hidden viewBox="0 0 16 11" className="h-[11px] w-4" fill="none" stroke="#53BDEB" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 6l3 3 6-7.5M6.5 8.5l.8.8 6-7.5" />
    </svg>
  );
}

/**
 * The demo as Telegram in its light theme: the chat list, then the chat with the Waka bot on a blue-green wallpaper.
 * Your messages are light green on the right, Waka's white on the left. Approvals are inline buttons under Waka's message.
 */
export function TelegramSkin({ copy, scene, live, shown, pick }: SkinProps<Demo["telegram"]>) {
  return (
    <div className="grid h-full min-w-0 bg-white text-[#000000] md:grid-cols-[280px_minmax(0,1fr)]">
      <ChatList title={copy.chats} scenes={copy.scenes} scene={scene} pick={pick} active="bg-[#3390EC] text-white [&_.preview]:text-white/80" />
      <div className="flex min-w-0 flex-col">
        <div className="flex h-[56px] flex-col justify-center border-b border-[#E7E7E7] px-4">
          <b className="text-[15px] font-semibold">Waka</b>
          <span className="text-[13px] text-[#707579]">{copy.bot}</span>
        </div>
        <SceneChips scenes={copy.scenes} scene={scene} pick={pick} active="border-[#3390EC] bg-[#3390EC] text-white" />
        <div className="flex-1" style={TELEGRAM_WALLPAPER}>
          <SceneStack
            scenes={copy.scenes}
            scene={scene}
            live={live}
            shown={shown}
            className="gap-2 px-3 py-4 sm:px-12"
            render={(message) => <TelegramMessage message={message} />}
          />
        </div>
        <div className="flex items-center gap-3 border-t border-[#E7E7E7] bg-white px-4 py-3 text-[#707579]">
          <Paperclip aria-hidden className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-[15px] text-[#A2ACB4]">{copy.composer}</span>
          <Smile aria-hidden className="size-5 shrink-0" />
          <Mic aria-hidden className="size-5 shrink-0" />
        </div>
      </div>
    </div>
  );
}

function TelegramMessage({ message }: { message: DemoMessage }) {
  if (message.kind === "divider") {
    return <span className="mx-auto rounded-full bg-[#4A7A6A]/40 px-2.5 py-0.5 text-[13px] font-medium text-white">{message.text}</span>;
  }
  const mine = message.kind === "person";
  return (
    <div className={`flex w-full min-w-0 flex-col gap-1 ${mine ? "items-end" : "items-start"}`}>
      <div className={`flex max-w-[85%] min-w-0 flex-col gap-1.5 rounded-[12px] px-2.5 pt-1.5 pb-1 shadow-[0_1px_2px_rgba(16,35,47,0.15)] sm:max-w-[75%] ${mine ? "rounded-br-[4px] bg-[#EEFFDE]" : "rounded-bl-[4px] bg-white"}`}>
        {message.kind === "waka" && message.file ? <MessengerFile file={message.file} round meta="text-[#707579]" /> : null}
        <p className="m-0 text-[14.5px] leading-[1.4]">{message.text}</p>
        <span className={`flex items-center justify-end gap-1 self-end text-[11.5px] ${mine ? "text-[#4FAE4E]" : "text-[#A0ACB6]"}`}>
          {message.time}
          {mine ? (
            <svg aria-hidden viewBox="0 0 12 9" className="h-[9px] w-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M1 4.5l3 3L11 1" />
            </svg>
          ) : null}
        </span>
      </div>
      {/* An approval's inline keyboard: one row of buttons attached under the message. */}
      {message.kind === "waka" && message.buttons ? (
        <div className="flex w-[85%] gap-1 sm:w-[75%] sm:max-w-[380px]">
          {message.buttons.map((label) => (
            <span key={label} className="flex h-9 flex-1 items-center justify-center rounded-[8px] bg-[#3F6E5E]/35 text-[14px] font-medium text-white">
              {label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A document attachment, as WhatsApp (a gray panel) and Telegram (a round icon) show one. */
function MessengerFile({ file, round = false, className = "", meta }: { file: DemoFile; round?: boolean; className?: string; meta: string }) {
  return (
    <span className={`flex w-[260px] max-w-full items-center gap-3 ${className}`}>
      {round ? (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#3390EC]">
          <FileIcon type={file.type} className="h-5 w-4" />
        </span>
      ) : (
        <FileIcon type={file.type} />
      )}
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[14px] font-medium">{file.name}</span>
        <span className={`text-xs ${meta}`}>{fileKind(file)} · {file.size}</span>
      </span>
    </span>
  );
}

/** The left chat list: Waka's avatar, the chat's name, its last message and time. Hidden on a phone (SceneChips instead). */
function ChatList({ title, scenes, scene, pick, active }: { title: string; scenes: readonly DemoScene[]; scene: number; pick: (index: number) => void; active: string }) {
  return (
    <div className="hidden min-w-0 flex-col border-r border-[#E9EDEF] md:flex">
      <span className="flex h-[56px] items-center px-4 text-[20px] font-bold">{title}</span>
      <span aria-hidden className="mx-3 mb-2 flex h-9 items-center gap-2 rounded-full bg-[#F0F2F5] px-3 text-[#667781]">
        <Search className="size-4" />
      </span>
      <ul className="m-0 flex list-none flex-col p-0 px-1.5">
        {scenes.map((s, index) => {
          const last = lastText(s);
          return (
            <li key={s.chat}>
              <button
                type="button"
                aria-pressed={index === scene}
                onClick={() => pick(index)}
                className={`flex w-full min-w-0 items-center gap-3 rounded-[10px] px-2.5 py-2.5 text-left transition-colors ${index === scene ? active : "hover:bg-[#F5F6F6]"}`}
              >
                <WakaMark aria-hidden className="size-11 shrink-0" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline justify-between gap-2">
                    <b className="truncate text-[15px] font-medium">{s.chat}</b>
                    <span className="preview shrink-0 text-[11.5px] text-[#667781]">{last.time}</span>
                  </span>
                  <span className="preview truncate text-[13px] text-[#667781]">{last.text}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
