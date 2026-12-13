/**
 * The tools every session sees as `mcp__prifly__snapchat_*`. Reads run at once (paced). A send always
 * shows the reader a confirm card first (`api.confirm`, or `api.confirmEdit` where prifly has it) with
 * the recipient and the exact text, and goes out only on their click.
 */

import { join } from "node:path";
import type { ConfirmSpec, ExtensionApi, ExtensionTool } from "@prifly/extension-api";
import { debugReport } from "./debug";
import { chatsMarkdown, messageBlock, safeName, savePictures, threadMarkdown } from "./format";
import type { ChatRow } from "./results";
import { pickNew, worthOpening } from "./seen";
import type { Snapchat } from "./snapchat";

export const MAX_TEXT = 2000;

/** The answer to a cancelled card, word for word. */
export const CANCELLED = "Not done: you cancelled";

/**
 * `api.confirmEdit` is newer than the published extension-api: the same card as `confirm`, with
 * `content` drawn as a text area the reader may change. It resolves with the text as the reader left
 * it, or null where `confirm` would answer false. Advertised by the feature "confirm-edit".
 */
type EditableApi = ExtensionApi & {
  confirmEdit?: (spec: ConfirmSpec & { content: string }) => Promise<string | null>;
};

function text(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${key} must be a non-empty string.`);
  }
  return value;
}

function whole(
  args: Record<string, unknown>,
  key: string,
  range: { min: number; max: number; fallback: number },
): number {
  const value = args[key];
  if (value === undefined) return range.fallback;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < range.min ||
    value > range.max
  ) {
    throw new Error(`${key} must be a whole number from ${range.min} to ${range.max}.`);
  }
  return value;
}

/** The cursor of a page back: how many of the newest messages to skip; "" or absent is 0. */
export function cursorOf(args: Record<string, unknown>): number {
  const value = args["cursor"];
  if (value === undefined || value === "") return 0;
  if (typeof value !== "string" || !/^\d{1,5}$/.test(value)) {
    throw new Error('cursor must be a number as text, the "cursor" an earlier answer gave.');
  }
  return Number(value);
}

async function chats(m: Snapchat, args: Record<string, unknown>): Promise<string> {
  const limit = whole(args, "limit", { min: 1, max: 100, fallback: 30 });
  const unreadOnly = args["unreadOnly"] === true;
  const rows = await m.chats(100);
  return chatsMarkdown(rows.filter((row) => !unreadOnly || row.unread).slice(0, limit), unreadOnly);
}

async function thread(m: Snapchat, args: Record<string, unknown>): Promise<string> {
  const id = text(args, "id");
  const max = whole(args, "max", { min: 1, max: 100, fallback: 30 });
  const skip = cursorOf(args);
  const name = m.chat(id)?.name ?? "";
  const read = await m.thread({ id, name, skip, max });
  const dir = join(m.api.folder, "threads", safeName(id));
  const saved = await savePictures(dir, `from-${skip}-`, read.messages);
  const shown = { name: name || read.name || id, id };
  return threadMarkdown(shown, read.messages, { skip, hasMore: read.hasMore }, saved);
}

/** One chat's block of `snapchat_new`: its name, then the messages not shown before. */
type Opened = { chat: ChatRow; blocks: string[]; hidden: number };

async function openOne(m: Snapchat, chat: ChatRow, limit: number): Promise<Opened> {
  const seen = m.state.seen[chat.id];
  const read = await m.thread({ id: chat.id, name: chat.name, skip: 0, max: 50 }, { gap: false });
  const picked = pickNew(seen, read.messages, chat, limit);
  m.state.seen[chat.id] = picked.next;
  await m.save();
  return {
    chat,
    blocks: picked.fresh.map((message) => messageBlock(message)),
    hidden: picked.hidden,
  };
}

function newAnswer(opened: Opened[], skipped: number): string {
  const sections = opened.map(({ chat, blocks, hidden }) => {
    const head = `## ${chat.name} (${chat.isGroup ? "group" : "person"}) · id \`${chat.id}\``;
    if (blocks.length === 0) {
      return `${head}\nNothing new in text (maybe a snap or a picture; read it with snapchat_thread).`;
    }
    const extra =
      hidden === 0
        ? ""
        : `\n\n_${hidden} older unseen message(s) not shown; read them with snapchat_thread._`;
    return `${head}\n\n${blocks.join("\n\n")}${extra}`;
  });
  const more =
    skipped > 0 ? [`${skipped} more chat(s) have news; call snapchat_new again for them.`] : [];
  return ["# New in Snapchat", ...sections, ...more].join("\n\n");
}

async function news(m: Snapchat, args: Record<string, unknown>): Promise<string> {
  const maxChats = whole(args, "max_chats", { min: 1, max: 5, fallback: 3 });
  const limit = whole(args, "limit", { min: 1, max: 50, fallback: 10 });
  const rows = await m.chats(100);
  const worth = rows.filter((chat) => worthOpening(chat, m.state.seen[chat.id]));
  // Each chat opened is one more paced read: never more than the hour has room for.
  const room = Math.max(0, m.pacer.left(m.now()));
  const take = worth.slice(0, Math.min(maxChats, room));
  if (worth.length === 0)
    return "Nothing new: no chat shows unread or a change since the last call.";
  const opened: Opened[] = [];
  for (const chat of take) opened.push(await openOne(m, chat, limit));
  const skipped = worth.length - take.length;
  return newAnswer(opened, skipped);
}

/**
 * Shows the card and answers with the text to send, or why nothing is. Where prifly has the
 * "confirm-edit" feature the reader may change the text on the card; otherwise it is the plain
 * confirm card, which shows the text in its content.
 */
async function askReader(
  api: EditableApi,
  chat: ChatRow,
  body: string,
): Promise<{ text: string } | { refused: string }> {
  const who = chat.isGroup ? `${chat.name} (group)` : chat.name;
  const card = {
    title: "Send a Snapchat message",
    details: `Conversation: ${chat.id}\n\n${body}`,
  };
  if (
    !(api.features as readonly string[] | undefined)?.includes("confirm-edit") ||
    !api.confirmEdit
  ) {
    const confirmed = await api.confirm?.({
      ...card,
      summary: `Send this message to ${who} on Snapchat.`,
      content: `To: ${who}\n\n${body}`,
    });
    return confirmed ? { text: body } : { refused: CANCELLED };
  }
  const edited = await api.confirmEdit({
    ...card,
    summary: `Send this message to ${who} on Snapchat.`,
    content: body,
  });
  if (edited === null) return { refused: CANCELLED };
  const final = edited.trim();
  if (final === "") return { refused: "Not done: you emptied the text, so nothing was sent." };
  if (final.length > MAX_TEXT) {
    return {
      refused: `Not done: the edited text is longer than ${MAX_TEXT} characters, so nothing was sent.`,
    };
  }
  return { text: final };
}

/** Who a conversation id is: from the last read of the list, else one paced read of it. */
async function recipient(m: Snapchat, id: string): Promise<ChatRow> {
  const known = m.chat(id);
  if (known !== undefined) return known;
  await m.chats(100);
  const found = m.chat(id);
  if (found === undefined) {
    throw new Error(
      `Not done: no chat with id ${id} in Snapchat's chat list. Use an id from snapchat_chats. Nothing was sent.`,
    );
  }
  return found;
}

async function send(m: Snapchat, args: Record<string, unknown>): Promise<string> {
  const id = text(args, "id");
  const body = text(args, "text").trim();
  if (body.length > MAX_TEXT) throw new Error(`text is longer than ${MAX_TEXT} characters.`);
  // Before the reader is asked: a send that cannot go out now is not worth a card.
  m.mustBeWritable(`${id}|${body}`);
  const chat = await recipient(m, id);
  if (m.api.confirm === undefined) {
    return "Not done: this prifly cannot show a confirm card, so nothing was sent. Update prifly.";
  }
  const asked = await askReader(m.api, chat, body);
  if ("refused" in asked) return asked.refused;
  const result = await m.send(chat, asked.text);
  const lines = [
    result.verified
      ? `Sent to ${chat.name} (conversation ${chat.id}).`
      : `Not confirmed: submitted to ${chat.name} (conversation ${chat.id}), but the message never showed in the chat.`,
  ];
  if (asked.text !== body)
    lines.push("The reader edited the text before sending. What was submitted:");
  lines.push(asked.text);
  if (!result.verified) {
    lines.push(
      "Do not say it was sent. Read the chat to check, and never send it again unless the reader asks.",
    );
  }
  return lines.join("\n");
}

export function snapchatTools(m: () => Snapchat | null): ExtensionTool[] {
  const need = (): Snapchat => {
    const found = m();
    if (found === null) throw new Error("The Snapchat plugin is not running.");
    return found;
  };
  return [
    {
      name: "snapchat_debug",
      description:
        "Diagnostics for fixing this plugin against the live page: the Helper's web.snapchat.com tab as it is (address, title, how many elements each selector matches, an outline of the DOM, the start of the visible text) and a screenshot saved to the session's scratchpad, its path in the answer. Read-only: clicks and types nothing. For debugging the plugin, not for reading chats.",
      inputSchema: {
        type: "object",
        properties: {
          maxLines: {
            type: "integer",
            minimum: 20,
            maximum: 1500,
            description: "At most this many lines of DOM outline; default 400.",
          },
        },
        additionalProperties: false,
      },
      call: (args, ctx) => {
        const s = need();
        const maxLines = whole(args, "maxLines", { min: 20, max: 1500, fallback: 400 });
        return debugReport(s.helper, () => ctx.scratchpad, maxLines, Date.now());
      },
    },
    {
      name: "snapchat_chats",
      description:
        "Lists the reader's recent Snapchat chats, people and groups (name, conversation id, unread marker, last line), as the chat list of web.snapchat.com shows them, read in the reader's own signed-in browser tab through the prifly Helper. One paced read (5 s apart, 90 an hour).",
      inputSchema: {
        type: "object",
        properties: {
          unreadOnly: { type: "boolean", description: "Only chats with something unread." },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 100,
            description: "At most this many; default 30.",
          },
        },
        additionalProperties: false,
      },
      call: (args) => chats(need(), args),
    },
    {
      name: "snapchat_thread",
      description:
        "Reads one Snapchat conversation by id (from snapchat_chats) as Markdown, oldest first: the newest `max` messages, or, with `cursor` from an earlier answer, the page before them. Pictures are saved to disk where the page exposes them (paths in the text); snaps and videos show as [snap] and [video]. Opens the conversation in the reader's Snapchat tab and scrolls back, paced.",
      inputSchema: {
        type: "object",
        properties: {
          id: {
            type: "string",
            minLength: 1,
            description: "The conversation id from snapchat_chats.",
          },
          max: {
            type: "integer",
            minimum: 1,
            maximum: 100,
            description: "How many messages; default 30.",
          },
          cursor: {
            type: "string",
            description:
              'The "cursor" an earlier answer gave: how many of the newest messages to skip, to read the page before. Left out: the newest messages.',
          },
        },
        required: ["id"],
        additionalProperties: false,
      },
      call: (args) => thread(need(), args),
    },
    {
      name: "snapchat_new",
      description:
        "What others sent in the reader's Snapchat chats since the last call to this tool, per chat, each message shown once. Reads the chat list, then opens the chats that show unread (or changed since last time), at most `max_chats` of them, each a paced read. The first call has no earlier call to compare with, so it shows the newest messages of the chats that show unread. Not for monitoring: call it when the reader asks what is new.",
      inputSchema: {
        type: "object",
        properties: {
          max_chats: {
            type: "integer",
            minimum: 1,
            maximum: 5,
            description: "At most this many chats opened per call; default 3.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 50,
            description: "At most this many new messages shown per chat (the newest); default 10.",
          },
        },
        additionalProperties: false,
      },
      call: (args) => news(need(), args),
    },
    {
      name: "snapchat_send",
      description:
        'Sends a text message in one Snapchat chat (one person or one group). The reader first sees a confirm card with the recipient and the exact text, which the reader may edit there; it is sent only if they confirm, exactly as they left it, and the answer says what was sent (and that the reader edited it, if so) or exactly "Not done: you cancelled". It is typed into the reader\'s Snapchat tab, which comes to the front. At most one message a minute; never to many recipients.',
      inputSchema: {
        type: "object",
        properties: {
          id: {
            type: "string",
            minLength: 1,
            description: "The conversation id from snapchat_chats.",
          },
          text: {
            type: "string",
            minLength: 1,
            maxLength: MAX_TEXT,
            description: "The message, exactly as it should be sent.",
          },
        },
        required: ["id", "text"],
        additionalProperties: false,
      },
      call: (args) => send(need(), args),
    },
  ];
}
