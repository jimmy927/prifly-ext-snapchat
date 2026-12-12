/** Words about chats: lists, a thread as Markdown, and its pictures on disk. */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChatRow, Media, Message } from "./results";

/** A conversation id as a folder name. */
export function safeName(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) || "chat";
}

export function decodeDataUrl(url: string): { mediaType: string; base64: string } | null {
  const found = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(url);
  const mediaType = found?.[1]?.toLowerCase();
  const base64 = found?.[2];
  return mediaType === undefined || base64 === undefined ? null : { mediaType, base64 };
}

function extensionOf(mediaType: string): string {
  const sub = mediaType.split("/")[1] ?? "bin";
  return (sub === "jpeg" ? "jpg" : sub).replace(/[^a-z0-9]/g, "") || "bin";
}

/**
 * Saves every picture that came with its bytes under `dir`, numbered in message order (`prefix`
 * keeps one page back from overwriting another), and says where each went. Pictures that are only a
 * src (the page could not fetch them), videos and snaps are not in the map.
 */
export async function savePictures(
  dir: string,
  prefix: string,
  messages: Message[],
): Promise<Map<Media, string>> {
  const saved = new Map<Media, string>();
  let count = 0;
  for (const media of messages.flatMap((message) => message.media)) {
    const decoded = media.dataUrl === undefined ? null : decodeDataUrl(media.dataUrl);
    if (decoded === null) continue;
    count++;
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${prefix}${count}.${extensionOf(decoded.mediaType)}`);
    await writeFile(path, Buffer.from(decoded.base64, "base64"));
    saved.set(media, path);
  }
  return saved;
}

/** One chat of the list: `- **Ada** (person) · UNREAD · id `…` — last line · time`. */
export function chatLine(chat: ChatRow): string {
  const state = [chat.isGroup ? "group" : "person", chat.unread ? "UNREAD" : "read"].join(" · ");
  const said = [chat.snippet, chat.at].filter((part) => part !== "").join(" · ");
  return `- **${chat.name}** (${state}) · id \`${chat.id}\`${said === "" ? "" : ` — ${said}`}`;
}

export function chatsMarkdown(chats: ChatRow[], unreadOnly: boolean): string {
  if (chats.length === 0) {
    return unreadOnly ? "No unread chats." : "No chats were found in Snapchat's chat list.";
  }
  const unread = chats.filter((chat) => chat.unread).length;
  return [
    `# Snapchat chats`,
    `${chats.length} chat${chats.length === 1 ? "" : "s"}, as the list shows them (${unread} unread).`,
    "",
    ...chats.map(chatLine),
  ].join("\n");
}

function mediaLine(media: Media, saved: Map<Media, string>): string {
  const path = saved.get(media);
  if (media.kind === "picture") return path === undefined ? "[picture]" : `[picture: ${path}]`;
  return `[${media.kind}]`;
}

/** One message: a bold sender and time, then its text and one line per picture, snap or video. */
export function messageBlock(message: Message, saved: Map<Media, string> = new Map()): string {
  const head = `**${message.from}**${message.at === "" ? "" : ` · ${message.at}`}`;
  const lines = [message.text, ...message.media.map((m) => mediaLine(m, saved))];
  return [head, ...lines.filter((line) => line !== "")].join("\n");
}

/** Messages as Markdown, oldest first, with a heading where the day changes. */
export function messagesMarkdown(
  messages: Message[],
  saved: Map<Media, string> = new Map(),
): string {
  const blocks: string[] = [];
  let day = "";
  for (const message of messages) {
    if (message.day !== "" && message.day !== day) {
      day = message.day;
      blocks.push(`### ${day}`);
    }
    blocks.push(messageBlock(message, saved));
  }
  return blocks.join("\n\n");
}

export function threadMarkdown(
  chat: { name: string; id: string },
  messages: Message[],
  page: { skip: number; hasMore: boolean },
  saved: Map<Media, string>,
): string {
  const from = page.skip;
  const head = [
    `# Chat with ${chat.name}`,
    `Conversation id \`${chat.id}\`. ${messages.length} message${messages.length === 1 ? "" : "s"}, oldest first${from === 0 ? ", the newest" : `, after skipping the newest ${from}`}.`,
  ];
  const more = page.hasMore
    ? `Older messages exist: call again with cursor "${from + messages.length}".`
    : "This is the start of the chat as far as the page showed it.";
  const pictures =
    saved.size === 0
      ? ""
      : `${saved.size} picture${saved.size === 1 ? "" : "s"} saved to disk; the paths are in the text.`;
  const body =
    messages.length === 0 ? "_No messages could be read._" : messagesMarkdown(messages, saved);
  return [...head, more, ...(pictures === "" ? [] : [pictures]), "", body].join("\n");
}
