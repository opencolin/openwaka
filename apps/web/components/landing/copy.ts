/**
 * Landing page copy structure. next-intl loads Landing from messages/<locale>.json via components/landing/messages.ts.
 * Describe released features only. Labeled examples (demo, collab and trust group chats) may use fictional names,
 * files and numbers, but Waka's actions must be supported. Omit catalog service counts.
 */

/** The chat apps a deployment can connect. Web chat is how everyone starts, not shown as one of them. */
export const SURFACES = ["whatsapp", "telegram", "slack"] as const;
export type Surface = (typeof SURFACES)[number];

/** Chat apps the product pages name (`Channels.names`). */
export type ChannelId = "whatsapp" | "slack";

/** The homepage demo's tabs, in order: each re-skins the demo window as that app. Slack opens first. */
export const DEMO_APPS = ["slack", "whatsapp", "telegram"] as const;
export type DemoApp = (typeof DEMO_APPS)[number];

export type DemoFile = { name: string; size: string; type: "sheet" | "pdf" };
export type DemoReaction = { emoji: string; count: number };

/**
 * One message in the homepage demo. Each app draws approvals its own way, as the product does:
 * - `buttons`: Slack buttons or Telegram inline buttons under Waka's message, primary first (localized to the conversation).
 * - `options`: WhatsApp can also list numbered options and the person replies with a number.
 */
export type DemoMessage =
  | { kind: "person"; who: string; time: string; text: string; mention?: boolean; reactions?: readonly DemoReaction[] }
  | { kind: "waka"; time: string; text: string; file?: DemoFile; buttons?: readonly string[]; options?: readonly string[]; reactions?: readonly DemoReaction[] }
  | { kind: "divider"; text: string };

/** One chat or channel in an app's sidebar; the scenes play in this order. */
export type DemoScene = { chat: string; label: string; messages: readonly DemoMessage[] };

type DemoAppCopy = { scenes: readonly DemoScene[] };

/** A static confirmation card in the collaboration and safety samples. */
type SampleCard = { title: string; line: string; approver: string; confirm: string; cancel: string; tone: "pending" | "warning"; waiting?: string };

type Compare = { label: string; left: readonly string[]; leftResult: string; right: readonly string[]; rightResult: string };

export type LandingCopy = {
  signIn: string;
  openConsole: string;
  start: string;
  seeMore: string;
  source: { title: string; body: string; deploy: string; deployWasmer: string; releases: string };
  help: { search: string; empty: string };
  tagline: string;
  byAisa: string;
  nav: { joinDiscord: string; community: string; github: string; what: string; channels: string; integrations: string; pricing: string; faq: string; menu: string };
  hero: { repository: string; badge: string; title: readonly [string, string]; body: string; note: string };
  demo: {
    /** The tab list's name. */
    apps: string;
    sample: string;
    play: string;
    pause: string;
    /** The approver line on the collaboration and safety samples' still cards. */
    ask: string;
    /** `{n}` is the thread's reply count; `{chat}` is the open channel. */
    slack: DemoAppCopy & { workspace: string; channels: string; replies: string; composer: string };
    whatsapp: DemoAppCopy & { chats: string; composer: string };
    telegram: DemoAppCopy & { chats: string; bot: string; composer: string };
  };
  integrations: { search: string; empty: string; ask: string; prompt: string; title: string; body: string; all: string; categories: readonly string[]; mcp: string; builtin: string };
  rotate: { before: string; words: readonly string[]; after: string; sentence: string };
  collab: {
    title: string;
    body: string;
    label: string;
    who: string;
    where: string;
    ask: string;
    answer: string;
    card: SampleCard;
  };
  why: {
    kicker: string;
    title: string;
    items: readonly [{ title: string; body: string }, { title: string; body: string }, { title: string; body: string }];
    report: { line: string; title: string; meta: string };
    more: string;
    memory: { title: string; saved: string; items: readonly string[] };
  };
  compare: { kicker: string; title: string; body: string; pick: string; who: string; result: string; note: string; items: readonly Compare[] };
  steps: { title: string; items: readonly [{ title: string; body: string }, { title: string; body: string }, { title: string; body: string }]; connect: string; ask: string };
  trust: {
    title: string;
    points: readonly string[];
    label: string;
    ask: string;
    answer: string;
    card: SampleCard;
  };
  /** `demo` opens the homepage demo on that app's tab. */
  channels: { title: string; note: string; cards: Record<Surface, { name: string; body: string; demo: string }> };
  faq: { title: string; more: string; less: string; items: readonly { q: string; a: string }[] };
  cta: { title: string; body: string; other: string };
  footer: { followUs: string; product: string; resources: string; company: string; catalog: string; console: string; support: string; privacy: string; terms: string };
};
