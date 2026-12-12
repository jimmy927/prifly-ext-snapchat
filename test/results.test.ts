/** Parsing of what the page functions return: fixture objects shaped like their answers. */

import { expect, test } from "bun:test";
import { parseChats, parseSend, parseThread } from "../results";
import { ADA, CHATS, CREW, SENT, SIGNED_OUT_PAGE, THREAD } from "./fixtures";

test("a chat list reads into rows, duplicates and nameless ids dropped", () => {
  const page = parseChats({
    ...CHATS,
    chats: [...CHATS.chats, CHATS.chats[0], { name: "no id" }, { id: "x" }, "junk", null],
  });
  if (page.kind !== "data") throw new Error("not data");
  expect(page.value.map((c) => c.id)).toEqual([ADA, CREW, "name:Grace", "x"]);
  expect(page.value.at(-1)?.name).toBe("Unnamed chat");
});

test("a thread reads into messages with media kinds checked, empty messages dropped", () => {
  const page = parseThread({
    ...THREAD,
    messages: [
      ...THREAD.messages,
      { from: "x", text: "", media: [] },
      { from: "x", text: "", media: [{ kind: "sticker", src: "s" }] },
      { text: "no sender", media: [{ kind: "picture", src: "p", dataUrl: "not-a-data-url" }] },
    ],
  });
  if (page.kind !== "data") throw new Error("not data");
  expect(page.value.messages).toHaveLength(THREAD.messages.length + 1);
  const last = page.value.messages.at(-1);
  expect(last?.from).toBe("Unknown");
  expect(last?.media).toEqual([{ kind: "picture", src: "p" }]);
  expect(page.value.hasMore).toBe(true);
});

test("signed out, unknown, an error and nonsense are four different answers", () => {
  expect(parseChats(SIGNED_OUT_PAGE)).toEqual({ kind: "signed-out" });
  expect(parseChats({ state: "unknown" })).toEqual({ kind: "unknown" });
  expect(parseChats({ state: "signed-in", error: "not-found" })).toEqual({
    kind: "failed",
    reason: "not-found",
  });
  expect(parseChats({ state: "unknown", error: "no window" })).toEqual({
    kind: "failed",
    reason: "no window",
  });
  for (const odd of [null, "x", 3, [], {}, { state: "weird" }, { state: "signed-in" }]) {
    expect(parseChats(odd)).toEqual({ kind: "failed", reason: "unreadable" });
  }
  expect(parseThread({ state: "signed-in" })).toEqual({ kind: "failed", reason: "unreadable" });
});

test("a send's answer keeps filled, sent, verified and why", () => {
  expect(parseSend(SENT)).toEqual({
    kind: "data",
    value: { filled: true, sent: true, verified: true, reason: "" },
  });
  expect(
    parseSend({ ...SENT, filled: false, sent: false, verified: false, reason: "wrong-chat" }),
  ).toEqual({
    kind: "data",
    value: { filled: false, sent: false, verified: false, reason: "wrong-chat" },
  });
  expect(parseSend(SIGNED_OUT_PAGE)).toEqual({ kind: "signed-out" });
  expect(parseSend({ state: "signed-in" })).toEqual({ kind: "failed", reason: "unreadable" });
  expect(parseSend(null)).toEqual({ kind: "failed", reason: "unreadable" });
});
