import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  chatsMarkdown,
  decodeDataUrl,
  messagesMarkdown,
  safeName,
  savePictures,
  threadMarkdown,
} from "../format";
import { parseChats, parseThread } from "../results";
import { CHATS, THREAD } from "./fixtures";

let dir: string | undefined;
afterEach(async () => {
  if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

function rows() {
  const page = parseChats(CHATS);
  if (page.kind !== "data") throw new Error("not data");
  return page.value;
}

function thread() {
  const page = parseThread(THREAD);
  if (page.kind !== "data") throw new Error("not data");
  return page.value;
}

test("the chat list names people and groups, ids and unread markers", () => {
  const text = chatsMarkdown(rows(), false);
  expect(text).toContain("3 chats, as the list shows them (1 unread).");
  expect(text).toContain(
    "- **Ada Lovelace** (person · UNREAD) · id `11111111-1111-4111-8111-111111111111` — New Snap · 2h",
  );
  expect(text).toContain("- **Weekend crew** (group · read)");
  expect(chatsMarkdown([], true)).toBe("No unread chats.");
  expect(chatsMarkdown([], false)).toContain("No chats were found");
});

test("a thread is Markdown with a day heading, senders, and media marked", () => {
  const text = messagesMarkdown(thread().messages);
  expect(text.startsWith("### Today\n\n**Ada Lovelace** · 14:01\nare you coming?")).toBe(true);
  expect(text).toContain("**You** · 14:02\nyes, on my way");
  expect(text).toContain("**Ada Lovelace** · 14:04\n[snap]");
  expect(text).toContain("look at this\n[video]\n[picture]");
  // One day heading for a run of messages of one day.
  expect(text.match(/### Today/g)).toHaveLength(1);
});

test("a picture with bytes is saved and its path is in the text; one without stays [picture]", async () => {
  dir = await mkdtemp(join(tmpdir(), "snapchat-format-"));
  const read = thread();
  const saved = await savePictures(join(dir, "t"), "from-0-", read.messages);
  expect(saved.size).toBe(1);
  const path = [...saved.values()][0] ?? "";
  expect(path).toBe(join(dir, "t", "from-0-1.png"));
  expect(existsSync(path)).toBe(true);
  expect(readFileSync(path).subarray(1, 4).toString()).toBe("PNG");
  const text = threadMarkdown(
    { name: "Ada Lovelace", id: "abc" },
    read.messages,
    { skip: 0, hasMore: true },
    saved,
  );
  expect(text).toContain(`[picture: ${path}]`);
  expect(text).toContain("1 picture saved to disk");
  expect(text).toContain("\n[picture]");
});

test("the head says how to page back, or that the start was reached", () => {
  const messages = thread().messages;
  const more = threadMarkdown(
    { name: "Ada", id: "abc" },
    messages,
    { skip: 0, hasMore: true },
    new Map(),
  );
  expect(more).toContain("# Chat with Ada");
  expect(more).toContain('Older messages exist: call again with cursor "5".');
  const paged = threadMarkdown(
    { name: "Ada", id: "abc" },
    messages,
    { skip: 5, hasMore: false },
    new Map(),
  );
  expect(paged).toContain("after skipping the newest 5");
  expect(paged).toContain("start of the chat");
  expect(
    threadMarkdown({ name: "Ada", id: "abc" }, [], { skip: 0, hasMore: false }, new Map()),
  ).toContain("No messages could be read");
});

test("data urls and ids", () => {
  expect(decodeDataUrl("data:image/png;base64,AAAA")).toEqual({
    mediaType: "image/png",
    base64: "AAAA",
  });
  expect(decodeDataUrl("https://x")).toBeNull();
  expect(safeName("name:Ada Lovelace/../x")).toBe("name_Ada_Lovelace____x");
});
