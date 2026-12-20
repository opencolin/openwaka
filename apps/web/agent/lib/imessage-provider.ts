import type { ImessageSettings } from "@waka/db";
import type { Adapter, AdapterPostableMessage, Message, Thread } from "chat";

import { linqProvider } from "./imessage-linq";
import { photonProvider } from "./imessage-photon";

/** A GET for a health probe; the caller applies the timeout and turns a thrown error into `exception`. */
type ImessageProbe = (url: string, init?: RequestInit) => Promise<{ status: number; ok: boolean; body: Record<string, unknown> | null }>;

/** The provider's Chat SDK adapter, built when the channel first needs it. */
type ImessageConnection = {
  adapter: Adapter;
  post(threadId: string, message: AdapterPostableMessage): Promise<{ id: string }>;
  /** Best effort. */
  markRead(threadId: string, messageId: string): Promise<void>;
};

/** The service that carries the iMessage channel's messages: Linq or Photon. Everything above it is shared. */
export type ImessageProvider = {
  /** The adapter's key in Chat SDK, which finds a thread's adapter by the thread ID's prefix (`linq:`, `photon:`). */
  adapterName: "linq" | "photon";
  keyPrefix: string;
  /**
   * The sender's handle as the provider reports it, and the deployment line that received the message: its number, or the
   * Photon project on a shared line (null: no check).
   */
  parties(message: Message): { handle: string; line: string | null };
  /**
   * Whether the message may act as a linked member: a one-to-one chat, checked again after Chat SDK's routing. Linq's is
   * the adapter's own one-to-one test, over iMessage, RCS or SMS. Photon's also requires that the message came over
   * iMessage, the only one of these that verifies the sender.
   */
  isDirect(thread: Thread, message: Message): boolean;
  /**
   * Whether this provider accepts group chats for Stage 1 (Linq iMessage groups).
   * Non-iMessage transports (SMS/RCS) and unsupported providers return false.
   */
  isGroup(thread: Thread, message: Message): boolean;
  connect(): Promise<ImessageConnection>;
  health(probe: ImessageProbe): Promise<{ ok: boolean; reason?: string }>;
};

export function imessageProvider(settings: ImessageSettings): ImessageProvider {
  switch (settings.provider) {
    case "linq": return linqProvider(settings);
    case "photon": return photonProvider(settings);
  }
}
