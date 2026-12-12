import { expect, test } from "bun:test";
import type { Message } from "../results";
import { messageKey, pickNew, railSig, SEEN_MAX, worthOpening } from "../seen";

function msg(text: string, at = "14:00", mine = false): Message {
  return { from: mine ? "You" : "Ada", mine, day: "Today", at, text, media: [] };
}

const CHAT = { snippet: "hi", at: "2h" };

test("the first look shows the newest others' messages and keeps them as seen", () => {
  const messages = [msg("a", "1"), msg("mine", "2", true), msg("b", "3"), msg("c", "4")];
  const first = pickNew(undefined, messages, CHAT, 2);
  expect(first.fresh.map((m) => m.text)).toEqual(["b", "c"]);
  expect(first.hidden).toBe(1);
  expect(first.next.keys).toHaveLength(4);
});

test("each message is shown once: the second look shows only what arrived since", () => {
  const messages = [msg("a", "1"), msg("b", "2")];
  const first = pickNew(undefined, messages, CHAT, 10);
  expect(first.fresh).toHaveLength(2);
  const again = pickNew(first.next, messages, CHAT, 10);
  expect(again.fresh).toEqual([]);
  const later = pickNew(again.next, [...messages, msg("c", "3"), msg("mine", "4", true)], CHAT, 10);
  expect(later.fresh.map((m) => m.text)).toEqual(["c"]);
});

test("a picture or a snap is a message of its own with its own key", () => {
  const snap: Message = { ...msg("", "5"), media: [{ kind: "snap", src: "" }] };
  const picture: Message = { ...msg("", "5"), media: [{ kind: "picture", src: "blob:x" }] };
  expect(messageKey(snap)).not.toBe(messageKey(picture));
  const first = pickNew(undefined, [snap], CHAT, 10);
  expect(first.fresh).toEqual([snap]);
  expect(pickNew(first.next, [snap], CHAT, 10).fresh).toEqual([]);
});

test("the seen list is capped at the newest SEEN_MAX", () => {
  const many = Array.from({ length: SEEN_MAX + 30 }, (_, i) => msg(`m${i}`, String(i)));
  const first = pickNew(undefined, many, CHAT, 1);
  expect(first.next.keys).toHaveLength(SEEN_MAX);
  expect(first.next.keys.at(-1)).toBe(messageKey(many.at(-1) as Message));
});

test("a chat is worth opening when it shows unread, or changed since it was last seen", () => {
  const seen = { keys: [], sig: railSig(CHAT) };
  expect(worthOpening({ ...CHAT, unread: true }, undefined)).toBe(true);
  expect(worthOpening({ ...CHAT, unread: false }, undefined)).toBe(false);
  expect(worthOpening({ ...CHAT, unread: false }, seen)).toBe(false);
  expect(worthOpening({ snippet: "new line", at: "1m", unread: false }, seen)).toBe(true);
});
