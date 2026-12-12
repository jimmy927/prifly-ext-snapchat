/**
 * The seen-state of `snapchat_new`: which messages of each chat were already shown, so each is shown
 * once. A message has no id in the page, so it is known by a short hash of who, when, what and which
 * kind of media; two identical messages in the same minute count as one.
 */

import type { Message } from "./results";

/** What is kept per chat: hashes of the messages already shown, and the rail's last look at it. */
export type SeenChat = { keys: string[]; sig: string };

/** The most message hashes kept for one chat. */
export const SEEN_MAX = 200;

/** FNV-1a, in base 36: short and stable, not secret. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export function messageKey(message: Message): string {
  const media = message.media.map((m) => m.kind).join(",");
  return hash([message.from, message.day, message.at, message.text, media].join("|"));
}

/** What the rail shows of a chat, to tell when it changed: its last line and its time. */
export function railSig(chat: { snippet: string; at: string }): string {
  return hash(`${chat.snippet}|${chat.at}`);
}

/**
 * Whether a chat is worth opening for `snapchat_new`: it shows unread, or it was seen before and its
 * rail entry changed since.
 */
export function worthOpening(
  chat: { unread: boolean; snippet: string; at: string },
  seen: SeenChat | undefined,
): boolean {
  return chat.unread || (seen !== undefined && seen.sig !== railSig(chat));
}

export type Fresh = {
  /** The messages from others not shown before, oldest first, at most `limit` of the newest. */
  fresh: Message[];
  /** Unseen messages left out because of `limit`; they are marked seen all the same. */
  hidden: number;
  /** The seen-state after this look. */
  next: SeenChat;
};

/** The messages of others not seen before, and the seen-state once they are shown. */
export function pickNew(
  seen: SeenChat | undefined,
  messages: Message[],
  chat: { snippet: string; at: string },
  limit: number,
): Fresh {
  const known = new Set(seen?.keys ?? []);
  const unseen = messages.filter((m) => !m.mine && !known.has(messageKey(m)));
  const fresh = unseen.slice(-limit);
  const keys = [...new Set([...(seen?.keys ?? []), ...messages.map(messageKey)])];
  return {
    fresh,
    hidden: unseen.length - fresh.length,
    next: { keys: keys.slice(-SEEN_MAX), sig: railSig(chat) },
  };
}
