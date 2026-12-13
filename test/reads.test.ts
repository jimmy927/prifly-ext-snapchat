import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { SIGNED_OUT } from "../problem";
import { ADA, CREW, SIGNED_OUT_PAGE } from "./fixtures";
import { type Harness, start } from "./harness";

let h: Harness | undefined;
afterEach(async () => {
  await h?.cleanup();
  h = undefined;
});

test("snapchat_chats lists people and groups with ids and unread markers, in one page run", async () => {
  h = await start();
  const out = await h.api.callTool("snapchat_chats", {});
  expect(out).toContain(`**Ada Lovelace** (person · UNREAD) · id \`${ADA}\``);
  expect(out).toContain(`**Weekend crew** (group · read) · id \`${CREW}\``);
  expect(h.helper.runs()).toHaveLength(1);
  expect(h.helper.runs("chats")[0]?.options["retry"]).toBe("safe");
  expect(h.helper.tabs()).toHaveLength(1);
  expect(h.helper.tabs()[0]?.url).toBe("https://www.snapchat.com/web/");
  expect(h.api.statuses.at(-1)).toMatch(
    /^Connected through Chrome 154 · 3 chats · 1 unread · checked \d\d:\d\d$/,
  );
});

test("unreadOnly and limit narrow the list", async () => {
  h = await start();
  expect(await h.api.callTool("snapchat_chats", { unreadOnly: true })).not.toContain(
    "Weekend crew",
  );
  await h.wait(6000);
  const one = await h.api.callTool("snapchat_chats", { limit: 1 });
  expect(one).toContain("Ada Lovelace");
  expect(one).not.toContain("Weekend crew");
  await h.wait(6000);
  await expect(h.api.callTool("snapchat_chats", { limit: 0 })).rejects.toThrow(
    "whole number from 1 to 100",
  );
});

test("a second read inside 5 seconds answers with when to retry and never reaches the page", async () => {
  h = await start();
  await h.api.callTool("snapchat_chats", {});
  const err = await h.api.callTool("snapchat_chats", {}).catch((e: Error) => e.message);
  expect(err).toContain("one every 5 seconds");
  expect(err).toContain("Try again in 5 s");
  expect(h.helper.runs()).toHaveLength(1);
  await h.wait(5000);
  await h.api.callTool("snapchat_chats", {});
  expect(h.helper.runs()).toHaveLength(2);
});

test("90 reads an hour is the cap", async () => {
  h = await start();
  for (let i = 0; i < 90; i++) {
    await h.api.callTool("snapchat_chats", {});
    await h.wait(6000);
  }
  // 90 reads over 9 minutes: the 91st is refused for the rest of the hour.
  const err = await h.api.callTool("snapchat_chats", {}).catch((e: Error) => e.message);
  expect(err).toContain("90 an hour");
  expect(err).toMatch(/Try again in \d+ minutes/);
  expect(h.helper.runs()).toHaveLength(90);
});

test("snapchat_thread reads Markdown, saves pictures, and says how to page back", async () => {
  h = await start();
  const out = await h.api.callTool("snapchat_thread", { id: ADA, max: 5 });
  expect(out).toContain("# Chat with Ada Lovelace");
  expect(out).toContain("**You** · 14:02\nyes, on my way");
  expect(out).toContain("[snap]");
  expect(out).toContain("[video]");
  expect(out).toContain('call again with cursor "5"');
  const path = join(h.folder, "threads", ADA, "from-0-1.png");
  expect(out).toContain(`[picture: ${path}]`);
  expect(existsSync(path)).toBe(true);
  const code = h.helper.runs("thread")[0]?.code ?? "";
  expect(code).toContain(`"id":"${ADA}"`);
  expect(code).toContain('"skip":0');
  expect(code).toContain('"max":5');
});

test("a cursor pages back and a bad one is refused", async () => {
  h = await start();
  const out = await h.api.callTool("snapchat_thread", { id: ADA, max: 5, cursor: "5" });
  expect(out).toContain("after skipping the newest 5");
  expect(out).toContain('cursor "10"');
  expect(h.helper.runs("thread")[0]?.code).toContain('"skip":5');
  await expect(h.api.callTool("snapchat_thread", { id: ADA, cursor: "-1" })).rejects.toThrow(
    "cursor must be",
  );
});

test("a thread read uses the name the chat list gave, once it is known", async () => {
  h = await start();
  await h.api.callTool("snapchat_chats", {});
  await h.wait(6000);
  await h.api.callTool("snapchat_thread", { id: ADA });
  expect(h.helper.runs("thread")[0]?.code).toContain('"name":"Ada Lovelace"');
});

test("a conversation the page does not hold is said in words, not as a crash", async () => {
  h = await start();
  h.helper.answer("thread", { state: "signed-in", error: "not-found" });
  await expect(h.api.callTool("snapchat_thread", { id: "zzz" })).rejects.toThrow(
    "Use an id from snapchat_chats",
  );
});

test("a signed-out page says exactly how to sign in, on every read", async () => {
  h = await start();
  h.helper.answer("chats", SIGNED_OUT_PAGE);
  h.helper.answer("thread", SIGNED_OUT_PAGE);
  await expect(h.api.callTool("snapchat_chats", {})).rejects.toThrow(SIGNED_OUT);
  expect(SIGNED_OUT).toBe(
    "Not signed in: sign in to web.snapchat.com in your Chrome (with the prifly Helper loaded), then try again.",
  );
  expect(h.api.statuses.at(-1)).toBe("Sign in to web.snapchat.com in your Chrome");
  await h.wait(6000);
  await expect(h.api.callTool("snapchat_thread", { id: ADA })).rejects.toThrow(SIGNED_OUT);
  // Signed in again: the status recovers with the next read.
  await h.wait(6000);
  h.helper.answer("chats", { state: "signed-in", chats: [] });
  expect(await h.api.callTool("snapchat_chats", {})).toContain("No chats were found");
  expect(h.api.statuses.at(-1)).toMatch(/^Connected through/);
});

test("a page with neither chat list nor login says the selectors may be wrong", async () => {
  h = await start();
  h.helper.answer("chats", { state: "unknown" });
  await expect(h.api.callTool("snapchat_chats", {})).rejects.toThrow(
    "neither a chat list nor a login",
  );
});

test("an answer the plugin cannot read is said with the page code version", async () => {
  h = await start();
  h.helper.answer("chats", { weird: true });
  await expect(h.api.callTool("snapchat_chats", {})).rejects.toThrow(
    "cannot read (page code 2026-12-a)",
  );
});

test("a Helper that is not paired or has no user scripts stops every tool before the page", async () => {
  h = await start({ status: { state: "needs-pairing" } });
  await expect(h.api.callTool("snapchat_chats", {})).rejects.toThrow("Set up the prifly Helper");
  h.helper.setStatus({ state: "connected", userScripts: false });
  expect(h.api.statuses.at(-1)).toBe("Switch on user scripts for the prifly Helper");
  await expect(h.api.callTool("snapchat_chats", {})).rejects.toThrow("Allow user scripts");
  expect(h.helper.runs()).toEqual([]);
});

test("a Helper failure in a read is reported with its kind", async () => {
  h = await start();
  h.helper.failNext("timeout");
  await expect(h.api.callTool("snapchat_chats", {})).rejects.toThrow("(timeout)");
});
