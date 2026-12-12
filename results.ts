/**
 * What the page code returns, read tolerantly: it crosses a boundary, so one odd value is repaired
 * or dropped, never allowed to blank the list. A result that is not even an object of the right
 * shape reads as null, and the caller treats that as a failed read.
 */

export type PageState = "signed-in" | "signed-out" | "unknown";
export type ChatRow = {
  id: string;
  name: string;
  snippet: string;
  at: string;
  unread: boolean;
  isGroup: boolean;
};
export type MediaKind = "picture" | "video" | "snap";
export type Media = { kind: MediaKind; src: string; dataUrl?: string };
export type Message = {
  from: string;
  mine: boolean;
  /** The date separator above it ("Today", "Monday"), when the page showed one. */
  day: string;
  at: string;
  text: string;
  media: Media[];
};
export type ThreadRead = { name: string; messages: Message[]; hasMore: boolean };
export type SendResult = { filled: boolean; sent: boolean; verified: boolean; reason: string };

/** What a page function answers: signed out, or its data, or why it could not. */
export type Page<T> =
  | { kind: "data"; value: T }
  | { kind: "signed-out" }
  | { kind: "unknown" }
  | { kind: "failed"; reason: string };

const STATES: readonly string[] = ["signed-in", "signed-out", "unknown"];
const MEDIA: readonly string[] = ["picture", "video", "snap"];

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  if (typeof value === "string") return value;
  return typeof value === "number" ? String(value) : "";
}

/** The state of a page function's answer; null when it is not an answer at all. */
export function stateOf(value: unknown): PageState | null {
  const state = text(record(value)?.["state"]);
  return STATES.includes(state) ? (state as PageState) : null;
}

export function parseRow(value: unknown): ChatRow | null {
  const found = record(value);
  const id = text(found?.["id"]);
  if (found === null || id === "") return null;
  return {
    id,
    name: text(found["name"]) || "Unnamed chat",
    snippet: text(found["snippet"]),
    at: text(found["at"]),
    unread: found["unread"] === true,
    isGroup: found["isGroup"] === true,
  };
}

function parseMedia(value: unknown): Media | null {
  const found = record(value);
  const kind = text(found?.["kind"]);
  if (found === null || !MEDIA.includes(kind)) return null;
  const dataUrl = text(found["dataUrl"]);
  return {
    kind: kind as MediaKind,
    src: text(found["src"]),
    ...(dataUrl.startsWith("data:") ? { dataUrl } : {}),
  };
}

export function parseMessage(value: unknown): Message | null {
  const found = record(value);
  if (found === null) return null;
  const media = Array.isArray(found["media"])
    ? found["media"].flatMap((m) => parseMedia(m) ?? [])
    : [];
  const body = text(found["text"]);
  if (body === "" && media.length === 0) return null;
  return {
    from: text(found["from"]) || "Unknown",
    mine: found["mine"] === true,
    day: text(found["day"]),
    at: text(found["at"]),
    text: body,
    media,
  };
}

/** A page function's answer, its data read by `read` when it is signed in and has some. */
export function parsePage<T>(
  value: unknown,
  read: (found: Record<string, unknown>) => T | null,
): Page<T> {
  const found = record(value);
  const state = stateOf(value);
  if (found === null || state === null) return { kind: "failed", reason: "unreadable" };
  if (state === "signed-out") return { kind: "signed-out" };
  const error = text(found["error"]);
  if (state === "unknown")
    return error === "" ? { kind: "unknown" } : { kind: "failed", reason: error };
  if (error !== "") return { kind: "failed", reason: error };
  const data = read(found);
  return data === null ? { kind: "failed", reason: "unreadable" } : { kind: "data", value: data };
}

export function parseChats(value: unknown): Page<ChatRow[]> {
  return parsePage(value, (found) => {
    const list = found["chats"];
    if (!Array.isArray(list)) return null;
    const seen = new Set<string>();
    const rows: ChatRow[] = [];
    for (const item of list) {
      const row = parseRow(item);
      if (row === null || seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
    }
    return rows;
  });
}

export function parseThread(value: unknown): Page<ThreadRead> {
  return parsePage(value, (found) => {
    const list = found["messages"];
    if (!Array.isArray(list)) return null;
    return {
      name: text(found["name"]),
      messages: list.flatMap((m) => parseMessage(m) ?? []),
      hasMore: found["hasMore"] === true,
    };
  });
}

/** A send's answer. A signed-out answer is a page with nothing sent; the reason says why not. */
export function parseSend(value: unknown): Page<SendResult> {
  const found = record(value);
  if (found !== null && stateOf(value) === "signed-out") return { kind: "signed-out" };
  if (found === null || typeof found["filled"] !== "boolean" || stateOf(value) === null) {
    return { kind: "failed", reason: "unreadable" };
  }
  return {
    kind: "data",
    value: {
      filled: found["filled"],
      sent: found["sent"] === true,
      verified: found["verified"] === true,
      reason: text(found["reason"]),
    },
  };
}
