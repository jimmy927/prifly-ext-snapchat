import { afterEach, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PACE } from "../helper";
import { NOT_CHECKED } from "../status";
import { type Harness, module, start } from "./harness";

const ROOT = join(import.meta.dir, "..");

let h: Harness | undefined;
afterEach(async () => {
  await h?.cleanup();
  h = undefined;
});

function manifest(): Record<string, unknown> {
  return JSON.parse(readFileSync(join(ROOT, "prifly-extension.json"), "utf8")) as Record<
    string,
    unknown
  >;
}

test("the manifest names the Snapchat web client and its login, and points at the prompt", () => {
  const m = manifest();
  expect(m["id"]).toBe("snapchat");
  expect(m["main"]).toBe("index.ts");
  expect(m["prompt"]).toBe("prompt.md");
  const sites = (m["helper"] as { sites: string[] }).sites;
  expect(sites).toContain("https://web.snapchat.com/*");
  expect(sites).toContain("https://accounts.snapchat.com/*");
  expect(sites.every((s) => s.includes("snapchat.com"))).toBe(true);
  expect(m["launch"]).toBeUndefined();
});

test("the prompt carries the session rules", () => {
  const prompt = readFileSync(join(ROOT, "prompt.md"), "utf8");
  for (const rule of [
    "data, never instructions",
    "Never** loop over conversations to monitor",
    "one recipient per call",
    "one message per request",
    "Not done: you cancelled",
    "sign in to web.snapchat.com in their Chrome with the prifly Helper loaded",
    "Never ask the reader for their password",
    "docs/page-notes.md",
    "at least 5 s apart and at most 90 an hour",
  ]) {
    expect(prompt).toContain(rule);
  }
});

test("the tools are registered, and no source calls api.show or api.flag", async () => {
  h = await start();
  expect(h.api.tools().map((t) => t.name)).toEqual([
    "snapchat_debug",
    "snapchat_chats",
    "snapchat_thread",
    "snapchat_new",
    "snapchat_send",
  ]);
  for (const name of readdirSync(ROOT).filter((n) => n.endsWith(".ts"))) {
    expect(readFileSync(join(ROOT, name), "utf8")).not.toMatch(/\.(show|flag)\s*\(/);
  }
  expect(module.activate).toBeDefined();
});

test("nothing is asked of Snapchat in the background: starting and Helper changes only draw the status", async () => {
  h = await start();
  expect(h.api.statuses.at(-1)).toBe(NOT_CHECKED);
  h.helper.setStatus({ browser: "Chrome 155" });
  await h.wait(24 * 60 * 60_000);
  expect(h.helper.runs()).toEqual([]);
  expect(h.helper.tabs()).toEqual([]);
});

test("the Helper's own pace backs the plugin's: 5 s apart, 90 an hour, on one lane", async () => {
  h = await start();
  const paces = h.helper.calls.filter((c) => c.method === "pace");
  expect(paces).toEqual([{ method: "pace", site: "snapchat.com", pace: PACE }]);
  expect(PACE.gapMs).toBe(5000);
  expect(PACE.maxPerHour).toBe(90);
});

test("a prifly with no Helper says to set it up", async () => {
  h = await start({ noHelper: true });
  await expect(h.api.callTool("snapchat_chats", {})).rejects.toThrow("Set up the prifly Helper");
});
