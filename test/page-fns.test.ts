/**
 * The page functions against INVENTED html (test/fixtures/html): they show the code does what it
 * says on a page shaped like selectors.ts guesses, not that Snapchat looks like that.
 */

import { expect, test } from "bun:test";
import { chatsCode, sendCode, threadCode } from "../page";
import { parseChats, parseSend, parseThread } from "../results";
import { ADA } from "./fixtures";
import { html, pageEnv, runCode } from "./page-env";

/** Makes a click on a rail entry open its conversation, as the web client would. */
function wireRail(window: ReturnType<typeof pageEnv>): void {
  const names = ["Ada Lovelace", "Weekend crew", "Grace"];
  window.document.querySelectorAll("nav li").forEach((li, index) => {
    li.addEventListener("click", () => {
      const title = window.document.querySelector("main h2");
      if (title !== null) title.textContent = names[index] ?? "";
    });
  });
}

/** Enter in the box sends: a new message of the reader's own appears, and the box empties. */
function wireComposer(window: ReturnType<typeof pageEnv>): void {
  const box = window.document.querySelector("textarea") as unknown as HTMLTextAreaElement;
  box.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).key !== "Enter") return;
    const log = window.document.querySelector('[role="log"]');
    const row = window.document.createElement("div");
    row.setAttribute("data-testid", "message");
    row.innerHTML = `<h4>Me</h4><span></span>`;
    row.querySelector("span")?.append(box.value);
    log?.append(row);
    box.value = "";
  });
}

test("chats: the rail's entries, with ids from attributes and a name id as the last resort", async () => {
  const window = pageEnv(html("signed-in"));
  const page = parseChats(await runCode(chatsCode(50), window));
  if (page.kind !== "data") throw new Error(`not data: ${page.kind}`);
  expect(page.value.map((c) => c.id)).toEqual([
    ADA,
    "22222222-2222-4222-8222-222222222222",
    "name:Grace",
  ]);
  const [ada, crew, grace] = page.value;
  expect(ada).toMatchObject({ name: "Ada Lovelace", unread: true, isGroup: false, at: "2h" });
  expect(crew).toMatchObject({
    name: "Weekend crew",
    unread: false,
    isGroup: true,
    snippet: "see you at 6",
  });
  expect(grace?.unread).toBe(false);
});

test("a login page is signed out, from its form and from its host", async () => {
  const form = pageEnv(html("signed-out"));
  expect(parseChats(await runCode(chatsCode(5), form)).kind).toBe("signed-out");
  const host = pageEnv("<p>nothing</p>", "https://accounts.snapchat.com/v2/login");
  expect(parseChats(await runCode(chatsCode(5), host)).kind).toBe("signed-out");
});

test("a page with neither a chat list nor a login is unknown after the polls", async () => {
  const window = pageEnv("<p>loading</p>");
  const code = chatsCode(5).replace(/"stateTries":\d+/g, '"stateTries":2');
  expect(parseChats(await runCode(code, window)).kind).toBe("unknown");
});

test("thread: opens the chat, reads who said what, marks snaps and pictures", async () => {
  const window = pageEnv(html("signed-in"));
  wireRail(window);
  const request = { id: ADA, name: "Ada Lovelace", skip: 0, max: 30 };
  const code = threadCode(request, { min: 0, max: 0 });
  const page = parseThread(await runCode(code, window));
  if (page.kind !== "data") throw new Error(`not data: ${page.kind}`);
  expect(page.value.name).toBe("Ada Lovelace");
  const messages = page.value.messages;
  expect(messages.map((m) => [m.from, m.mine, m.text])).toEqual([
    ["Ada Lovelace", false, "are you coming?"],
    ["You", true, "yes, on my way"],
    ["Ada Lovelace", false, ""],
    ["Ada Lovelace", false, ""],
  ]);
  expect(messages[0]).toMatchObject({ day: "Today", at: "14:01" });
  expect(messages[2]?.media.map((m) => m.kind)).toEqual(["snap"]);
  expect(messages[3]?.media.map((m) => m.kind)).toEqual(["picture"]);
});

test("thread: skip and max take a page back from the newest", async () => {
  const window = pageEnv(html("signed-in"));
  wireRail(window);
  const request = { id: ADA, name: "Ada Lovelace", skip: 1, max: 2 };
  const page = parseThread(await runCode(threadCode(request, { min: 0, max: 0 }), window));
  if (page.kind !== "data") throw new Error(`not data: ${page.kind}`);
  expect(page.value.messages.map((m) => m.text)).toEqual(["yes, on my way", ""]);
  expect(page.value.hasMore).toBe(true);
});

test("thread: an id the rail does not hold is not-found, nothing is clicked", async () => {
  const window = pageEnv(html("signed-in"));
  const request = { id: "33333333-3333-4333-8333-333333333333", name: "", skip: 0, max: 5 };
  const page = parseThread(await runCode(threadCode(request, { min: 0, max: 0 }), window));
  expect(page).toEqual({ kind: "failed", reason: "not-found" });
});

test("send: fills the box, presses Enter, and sees its own bubble", async () => {
  const window = pageEnv(html("signed-in"));
  wireRail(window);
  wireComposer(window);
  const result = parseSend(await runCode(sendCode(ADA, "Ada Lovelace", "on my way!"), window));
  expect(result).toEqual({
    kind: "data",
    value: { filled: true, sent: true, verified: true, reason: "" },
  });
});

test("send: a conversation whose header does not name the recipient gets nothing typed", async () => {
  const window = pageEnv(html("signed-in"));
  window.document.querySelectorAll("nav li").forEach((li) => {
    li.addEventListener("click", () => {
      const title = window.document.querySelector("main h2");
      if (title !== null) title.textContent = "Someone else";
    });
  });
  const code = sendCode(ADA, "Ada Lovelace", "hello").replace(/"openTries":\d+/g, '"openTries":2');
  const result = parseSend(await runCode(code, window));
  expect(result).toEqual({
    kind: "data",
    value: {
      filled: false,
      sent: false,
      verified: false,
      reason: expect.stringMatching(/^timeout/),
    },
  });
  expect((window.document.querySelector("textarea") as unknown as HTMLTextAreaElement).value).toBe(
    "",
  );
});

test("send: a box that already holds the reader's own words is left alone", async () => {
  const window = pageEnv(html("signed-in"));
  wireRail(window);
  (window.document.querySelector("textarea") as unknown as HTMLTextAreaElement).value =
    "half a thought";
  const result = parseSend(await runCode(sendCode(ADA, "Ada Lovelace", "hello"), window));
  expect(result).toMatchObject({ kind: "data", value: { filled: false, reason: "box-not-empty" } });
});

test("send: a login page answers signed out and types nothing", async () => {
  const window = pageEnv(html("signed-out"));
  expect(parseSend(await runCode(sendCode(ADA, "Ada", "hi"), window))).toEqual({
    kind: "signed-out",
  });
});

test("send: a rail entry named 'Ada' whose click changes nothing never types into 'Ada Lovelace'", async () => {
  const window = pageEnv(html("signed-in"));
  const heading = window.document.querySelector("main h2");
  if (heading !== null) heading.textContent = "Ada Lovelace";
  const code = sendCode("name:Ada", "Ada", "hello").replace(/"openTries":\d+/g, '"openTries":2');
  const list = window.document.querySelector("nav ul");
  list?.insertAdjacentHTML(
    "beforeend",
    "<li role=listitem tabindex=0><span>Ada</span><span>hi</span></li>",
  );
  const result = parseSend(await runCode(code, window));
  expect(result).toMatchObject({
    kind: "data",
    value: { filled: false, sent: false, reason: expect.stringMatching(/^timeout/) },
  });
  expect((window.document.querySelector("textarea") as unknown as HTMLTextAreaElement).value).toBe(
    "",
  );
});

test("send: a header that changed to a longer name is wrong-chat, nothing typed", async () => {
  const window = pageEnv(html("signed-in"));
  // The click lands on a chat whose header only contains the recipient's name.
  window.document.querySelectorAll("nav li").forEach((li) => {
    li.addEventListener("click", () => {
      const title = window.document.querySelector("main h2");
      if (title !== null) title.textContent = "Ada Lovelace's birthday";
    });
  });
  const code = sendCode(ADA, "Ada Lovelace", "hello").replace(/"openTries":\d+/g, '"openTries":2');
  const result = parseSend(await runCode(code, window));
  expect(result).toMatchObject({ kind: "data", value: { filled: false, sent: false } });
  expect((window.document.querySelector("textarea") as unknown as HTMLTextAreaElement).value).toBe(
    "",
  );
});

test("thread: text that merely starts with 'snap' stays text, a tile stays a snap", async () => {
  const window = pageEnv(html("signed-in"));
  wireRail(window);
  window.document
    .querySelector('[role="log"]')
    ?.insertAdjacentHTML(
      "beforeend",
      '<div data-testid="message"><span>snap me later</span></div>',
    );
  const code = threadCode({ id: ADA, name: "Ada Lovelace", skip: 0, max: 30 }, { min: 0, max: 0 });
  const page = parseThread(await runCode(code, window));
  if (page.kind !== "data") throw new Error("not data");
  const last = page.value.messages.at(-1);
  expect(last?.text).toBe("snap me later");
  expect(last?.media).toEqual([]);
  expect(page.value.messages.filter((m) => m.media.some((x) => x.kind === "snap"))).toHaveLength(1);
});

test("live markup: an open chat is read without a click, day and texts right", async () => {
  const window = pageEnv(html("live"));
  let clicks = 0;
  for (const el of window.document.querySelectorAll("nav [role=button]")) {
    el.addEventListener("click", () => clicks++);
  }
  const code = threadCode({ id: ADA, name: "Ada Lovelace", skip: 0, max: 30 }, { min: 0, max: 0 });
  const page = parseThread(await runCode(code, window));
  if (page.kind !== "data") throw new Error(JSON.stringify(page));
  expect(clicks).toBe(0);
  expect(page.value.name).toBe("Ada Lovelace");
  expect(page.value.messages.map((m) => [m.day, m.text])).toEqual([
    ["December 13", "Not Supported on Web\nCheck from your phone to see what was sent!"],
    ["December 13", "hello there"],
  ]);
});

test("live markup: another chat of the same name is never typed into", async () => {
  const window = pageEnv(html("live"));
  const other = "99999999-aaaa-bbbb-cccc-000000000000";
  const code = sendCode(other, "Ada Lovelace", "hello").replace(
    /"openTries":\d+/g,
    '"openTries":2',
  );
  const result = parseSend(await runCode(code, window));
  expect(result).toMatchObject({
    kind: "data",
    value: { filled: false, reason: expect.stringMatching(/^timeout/) },
  });
  expect(window.document.querySelector("[contenteditable]")?.textContent).toBe("");
});

/** Enter in the live page's box empties it, and adds the message to the list when `shows`. */
function wireLiveBox(window: ReturnType<typeof pageEnv>, shows: boolean): void {
  const doc = window.document;
  const box = doc.querySelector("[contenteditable]");
  (doc as unknown as { execCommand: unknown }).execCommand = (_: string, _ui: boolean, t = "") => {
    box?.append(t);
    return true;
  };
  box?.addEventListener("keydown", () => {
    const li = `<li><div><span>${box.textContent}</span></div><ul></ul></li>`;
    if (shows) doc.querySelector('ul[id^="cv-"]')?.insertAdjacentHTML("beforeend", li);
    box.textContent = "";
  });
}

test("live markup: a send is verified only when one more message holds the text", async () => {
  for (const shows of [true, false]) {
    const window = pageEnv(html("live"));
    wireLiveBox(window, shows);
    // "hello there" is already in the chat once, which must not count as the sent one.
    const code = sendCode(ADA, "Ada Lovelace", "hello there").replace(
      /"shownTries":\d+/g,
      '"shownTries":1',
    );
    const result = parseSend(await runCode(code, window));
    expect(result).toMatchObject({ kind: "data", value: { sent: true, verified: shows } });
  }
});

test("live markup: a run of one person's messages is one message each, with sender and time", async () => {
  const window = pageEnv(html("live"));
  const run = (name: string, at: string, first: string, second: string) =>
    `<li><div><ul><li><header><div><div><span>${name}</span></div></div><span><div><time datetime="${at}"><span>4:05 PM</span></time></div></span></header><div><span>${first}</span></div><ul></ul></li><li><div><span>${second}</span></div><ul></ul></li></ul></div></li>`;
  window.document
    .querySelector('ul[id^="cv-"]')
    ?.insertAdjacentHTML(
      "beforeend",
      run("Ada Lovelace", "2026-12-13T14:05:08Z", "one", "two") +
        run("Me", "2026-12-13T14:06:00Z", "three", "four"),
    );
  const code = threadCode({ id: ADA, name: "Ada Lovelace", skip: 0, max: 4 }, { min: 0, max: 0 });
  const page = parseThread(await runCode(code, window));
  if (page.kind !== "data") throw new Error(JSON.stringify(page));
  expect(page.value.messages.map((m) => [m.from, m.at, m.text])).toEqual([
    ["Ada Lovelace", "2026-12-13T14:05:08Z", "one"],
    ["Ada Lovelace", "", "two"],
    ["You", "2026-12-13T14:06:00Z", "three"],
    ["You", "", "four"],
  ]);
});

test("live markup: Enter waits until the page has taken the text in", async () => {
  const window = pageEnv(html("live"));
  const doc = window.document;
  const box = doc.querySelector("[contenteditable]");
  let taken = "";
  (doc as unknown as { execCommand: unknown }).execCommand = (_: string, _ui: boolean, t = "") => {
    box?.append(t);
    window.setTimeout(() => {
      taken = t;
    }, 50);
    return true;
  };
  box?.addEventListener("keydown", () => {
    const li = `<li><div><span>${taken}</span></div><ul></ul></li>`;
    if (taken !== "") doc.querySelector('ul[id^="cv-"]')?.insertAdjacentHTML("beforeend", li);
    box.textContent = "";
  });
  const result = parseSend(await runCode(sendCode(ADA, "Ada Lovelace", "new words"), window));
  expect(result).toMatchObject({ kind: "data", value: { sent: true, verified: true } });
});
