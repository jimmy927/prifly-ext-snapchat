import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyState, loadState, parseState, saveState } from "../state";
import { statusLine, timeOfDay } from "../status";
import { CHATS } from "./fixtures";

test("a damaged or missing state file starts empty, and odd fields are repaired", async () => {
  const dir = await mkdtemp(join(tmpdir(), "snapchat-state-"));
  try {
    expect(await loadState(dir)).toEqual(emptyState());
    await writeFile(join(dir, "state.json"), "{not json");
    expect(await loadState(dir)).toEqual(emptyState());
    expect(
      parseState({ chats: "x", readAt: "y", seen: { a: { keys: [1, "k"], sig: 3 } } }),
    ).toEqual({
      chats: [],
      readAt: 0,
      lastWriteAt: 0,
      seen: { a: { keys: ["k"], sig: "" } },
    });
    const state = { ...emptyState(), chats: parseState({ chats: CHATS.chats }).chats, readAt: 5 };
    await saveState(dir, state);
    expect(await loadState(dir)).toEqual(state);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the status line counts chats and unread, or says what is in the way", () => {
  const state = {
    ...emptyState(),
    chats: parseState({ chats: CHATS.chats }).chats,
    readAt: 1_700_000_000_000,
  };
  expect(statusLine(null, "Chrome 154", state)).toBe(
    `Connected through Chrome 154 · 3 chats · 1 unread · checked ${timeOfDay(1_700_000_000_000)}`,
  );
  expect(statusLine(null, "", emptyState())).toContain("Not checked yet");
});
