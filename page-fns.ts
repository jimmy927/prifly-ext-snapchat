/**
 * The code that runs inside the reader's web.snapchat.com tab. Each function here is real TypeScript,
 * so it is typechecked and tested under happy-dom, and `page.ts` sends its source text into the tab
 * with `fn.toString()`.
 *
 * That is why every function is self-contained: it may call only the other `page*` functions listed
 * with it in `page.ts` and the globals of a page (`document` comes in as `doc`), never an import or a
 * constant of this module. Every pattern and label arrives in the table `t`, from `selectors.ts`.
 *
 * Every selector is UNVERIFIED against a live Snapchat (docs/page-notes.md).
 */

import type { Table } from "./selectors";

export type PageMedia = { kind: "picture" | "video" | "snap"; src: string; dataUrl?: string };
export type PageMessage = {
  from: string;
  mine: boolean;
  day: string;
  at: string;
  text: string;
  media: PageMedia[];
};
export type PageChat = {
  id: string;
  name: string;
  snippet: string;
  at: string;
  unread: boolean;
  isGroup: boolean;
};
export type PageState = "signed-in" | "signed-out" | "unknown";

export type ThreadArgs = {
  version: string;
  id: string;
  name: string;
  /** How many of the newest messages to skip: the cursor of a page back. */
  skip: number;
  max: number;
  pauseMin: number;
  pauseMax: number;
  maxScrolls: number;
  maxImages: number;
  maxImageBytes: number;
  stateTries: number;
  openTries: number;
};

/** The visible text of an element, one entry per run of text, in reading order. */
export function pageTexts(el: Element): string[] {
  const out: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text !== "") out.push(text);
      return;
    }
    for (const child of Array.from(node.childNodes)) walk(child);
  };
  walk(el);
  return out;
}

/** Whether the text contains one of the labels, in any case. */
export function pageHas(text: string, labels: string[]): boolean {
  const low = text.toLowerCase();
  return labels.some((label) => low.includes(label.toLowerCase()));
}

/** Whether the whole text is one of the labels, in any case. */
export function pageIs(text: string, labels: string[]): boolean {
  const low = text.trim().toLowerCase();
  return labels.includes(low);
}

/** Whether a text is a snap tile's words: equal to a label, or starting with a leading label. */
export function pageIsSnap(text: string, whole: string[], lead: string[]): boolean {
  const low = text.trim().toLowerCase();
  return whole.includes(low) || lead.some((label) => low === label || low.startsWith(`${label} `));
}

/** A pause a person would make, in ms between `min` and `max`. */
export function pageSleep(win: Window, min: number, max: number): Promise<void> {
  const ms = min + Math.random() * Math.max(0, max - min);
  return new Promise((done) => win.setTimeout(done, ms));
}

/** The conversation id of a rail entry: a UUID in one of its attributes or its link, else its name. */
export function pageIdOf(item: Element, t: Table, name: string): string {
  const pattern = new RegExp(t.idPattern);
  const holders = [item, ...Array.from(item.querySelectorAll("a[href], [id]"))];
  for (const holder of holders) {
    for (const attr of [...t.idAttrs, "href"]) {
      const found = pattern.exec(holder.getAttribute(attr) ?? "");
      if (found !== null) return found[0];
    }
  }
  return `name:${name}`;
}

/** Whether a rail entry says it holds something unread. */
export function pageUnread(item: Element, t: Table): boolean {
  if (item.getAttribute("data-unread") === "true") return true;
  const labels = Array.from(item.querySelectorAll("[aria-label]")).map(
    (el) => el.getAttribute("aria-label") ?? "",
  );
  const own = item.getAttribute("aria-label") ?? "";
  return [own, ...labels, ...pageTexts(item)].some((x) => pageHas(x, t.labels.unread));
}

/** One rail entry as a chat; null for an entry with no name. */
export function pageChatOf(item: Element, t: Table): PageChat | null {
  // Where the page names its entries (`railTitle`), an entry without one (the row of friends'
  // avatars above the chats) is not a conversation.
  const titled = item.querySelector(t.railTitle);
  if (titled === null && item.ownerDocument.querySelector(t.railTitle) !== null) return null;
  const parts = pageTexts(item).filter(
    (x) => x !== "·" && x !== "Reply" && !pageHas(x, t.labels.unread),
  );
  const named = titled?.textContent?.replace(/\s+/g, " ").trim() ?? "";
  if (named !== "" && parts[0] !== named) parts.unshift(named);
  const name = parts[0] ?? "";
  if (name === "") return null;
  const last = parts.length > 1 ? (parts.at(-1) ?? "") : "";
  const timed =
    /^(now|today|yesterday|just now|\d+\s?(s|m|min|h|hr|d|w|y)\b|[A-Z][a-z]{2} \d{1,2}(, \d{4})?$|\d{1,2}:\d{2})/i.test(
      last,
    );
  return {
    id: pageIdOf(item, t, name),
    name,
    snippet: parts.slice(1, timed ? -1 : undefined).join(" · "),
    at: timed ? last : "",
    unread: pageUnread(item, t),
    isGroup: item.querySelectorAll(t.avatar).length >= 2,
  };
}

/** The rail's entries, those outside the open conversation's pane, as `[element, chat]` pairs. */
export function pageRailItems(doc: Document, t: Table): [Element, PageChat][] {
  const pane = doc.querySelector(t.pane);
  const out: [Element, PageChat][] = [];
  const seen = new Set<string>();
  for (const item of Array.from(doc.querySelectorAll(t.railItem))) {
    if (pane?.contains(item) === true) continue;
    // A container of other entries is not an entry.
    if (item.querySelector(t.railItem) !== null) continue;
    const chat = pageChatOf(item, t);
    if (chat === null || seen.has(chat.id)) continue;
    seen.add(chat.id);
    out.push([item, chat]);
  }
  return out;
}

/** Whether the page is a login, a chat list, or neither yet. */
export function pageState(doc: Document, t: Table): PageState {
  const host = doc.location?.hostname ?? "";
  const path = doc.location?.pathname ?? "";
  if (t.loginHosts.includes(host) || t.loginPaths.some((part) => path.startsWith(part))) {
    return "signed-out";
  }
  if (doc.querySelector(t.loginForm) !== null) return "signed-out";
  if (pageRailItems(doc, t).length > 0) return "signed-in";
  const text = (doc.body?.textContent ?? "").slice(0, 2000);
  return pageHas(text, t.labels.signIn) ? "signed-out" : "unknown";
}

/** The state once it is known, or "unknown" after `tries` polls of 200 ms. */
export async function pageWaitState(
  doc: Document,
  win: Window,
  t: Table,
  tries: number,
): Promise<PageState> {
  let reclaimed = false;
  for (let i = 0; i < tries; i++) {
    const state = pageState(doc, t);
    if (state !== "unknown") return state;
    // Snapchat runs in one tab at a time: take the session back to this tab, once, as the reader would.
    if (!reclaimed && pageHas((doc.body?.textContent ?? "").slice(0, 500), t.labels.oneTab)) {
      const overlay = doc.querySelector(t.oneTabOverlay) as HTMLElement | null;
      overlay?.click();
      reclaimed = overlay !== null;
    }
    await new Promise((done) => win.setTimeout(done, 200));
  }
  return pageState(doc, t);
}

/** chats: the conversations of the left rail, no more than `limit`, no scrolling. */
export async function pageChats(
  doc: Document,
  t: Table,
  a: { version: string; limit: number; stateTries: number },
) {
  const win = doc.defaultView;
  if (win === null) return { version: a.version, state: "unknown", error: "no window" };
  const state = await pageWaitState(doc, win, t, a.stateTries);
  if (state !== "signed-in") return { version: a.version, state };
  const chats = pageRailItems(doc, t)
    .map(([, chat]) => chat)
    .slice(0, a.limit);
  return { version: a.version, state, chats };
}

/** The open conversation's name, from the pane's header. */
export function pageTitle(doc: Document, t: Table): string {
  const pane = doc.querySelector(t.pane);
  return pane?.querySelector(t.paneTitle)?.textContent?.trim() ?? "";
}

/**
 * Whether the open conversation is this one. The message list carries the conversation's id, which
 * decides alone; only a page without it is judged by the exact name in the header.
 */
export function pageIsOpen(doc: Document, t: Table, id: string, name: string): boolean {
  const list = doc.querySelector(t.pane)?.querySelector(t.messageList);
  if (list) return list.id.toLowerCase() === `cv-${id}`.toLowerCase();
  const wanted = name.trim().toLowerCase();
  return wanted !== "" && pageTitle(doc, t).toLowerCase() === wanted;
}

/** What is open right now, for a timeout's explanation: the path, the list's id, the header. */
export function pageOpenNow(doc: Document, t: Table): string {
  const pane = doc.querySelector(t.pane);
  const list = pane?.querySelector(t.messageList)?.id ?? "no list";
  const path = doc.location?.pathname ?? "";
  return `${path} ${pane ? list : "no pane"} "${pageTitle(doc, t).slice(0, 40)}"`;
}

/**
 * Opens a conversation by a click on its rail entry: "ok", "not-found" or "timeout: " and what the
 * page showed meanwhile. One whose message list is already there is not clicked: a click on the open
 * chat's entry closes it.
 */
export async function pageOpen(
  doc: Document,
  win: Window,
  t: Table,
  a: { id: string; name: string; tries: number },
): Promise<string> {
  const found = pageRailItems(doc, t).find(([, chat]) => chat.id === a.id);
  if (found === undefined) return "not-found";
  const name = a.name === "" ? found[1].name : a.name;
  const list = doc.querySelector(t.pane)?.querySelector(t.messageList);
  if (list && pageIsOpen(doc, t, a.id, name)) return "ok";
  const before = pageOpenNow(doc, t);
  const trail = [`before ${before}`];
  // The page listens on the entry's inner button; a click on the outer list item never reaches it.
  ((found[0].querySelector(t.railButton) ?? found[0]) as HTMLElement).click();
  // The page re-renders after the click returns: look only after a tick, and only for this exact
  // conversation, so the header of a chat that was open before ("Ada's birthday", "Adam") is never taken for it.
  for (let i = 0; i < a.tries; i++) {
    await new Promise((done) => win.setTimeout(done, 200));
    if (pageIsOpen(doc, t, a.id, name)) return "ok";
    const now = pageOpenNow(doc, t);
    if (trail.at(-1)?.endsWith(now) !== true && trail.length < 6) trail.push(`${i + 1} ${now}`);
  }
  return `timeout: ${trail.join("; ")}`;
}

/** The pictures and videos of a message row, without avatars and emoji. */
export function pageMedia(row: Element, t: Table): PageMedia[] {
  const out: PageMedia[] = [];
  for (const img of Array.from(row.querySelectorAll(t.image))) {
    const src = img.getAttribute("src") ?? "";
    const side = Number(img.getAttribute("width")) || (img as HTMLImageElement).naturalWidth || 0;
    if (src === "" || (side > 0 && side < t.imageMin)) continue;
    out.push({ kind: "picture", src });
  }
  for (const video of Array.from(row.querySelectorAll(t.video))) {
    out.push({ kind: "video", src: video.getAttribute("src") ?? "" });
  }
  return out;
}

/**
 * One message row as a message; null for a row with nothing in it. The sender comes from the heading
 * above the run of messages (`sender`), which is "me" for the reader's own.
 */
export function pageMessage(
  row: Element,
  t: Table,
  ctx: { sender: string; day: string; title: string },
): PageMessage | null {
  const copy = row.cloneNode(true) as Element;
  for (const gone of Array.from(
    copy.querySelectorAll(`${t.sender}, ${t.time}, button, [role="button"]`),
  )) {
    gone.remove();
  }
  const lines = pageTexts(copy);
  const media = pageMedia(row, t);
  if (lines.length > 0 && lines.every((x) => pageIsSnap(x, t.labels.snap, t.labels.snapLead))) {
    media.push({ kind: "snap", src: "" });
    lines.length = 0;
  }
  if (lines.length === 0 && media.length === 0) return null;
  const mine = pageIs(ctx.sender, t.labels.mine);
  const time = row.querySelector(t.time);
  const at = time?.getAttribute("datetime") ?? time?.textContent?.trim() ?? "";
  const from = mine ? "You" : ctx.sender !== "" ? ctx.sender : ctx.title || "Them";
  return { from, mine, day: ctx.day, at, text: lines.join("\n"), media };
}

/** Whether a row holds no other message row: only those are messages, the rest are containers. */
export function pageLeaf(row: Element, t: Table): boolean {
  return row.querySelector(t.messageRow) === null;
}

/**
 * One element of the pane in reading order: a date separator or a sender heading changes `ctx`, a
 * message row becomes a message. A heading inside a message row belongs to that row.
 */
export function pageTake(
  el: Element,
  t: Table,
  ctx: { sender: string; day: string; title: string },
): PageMessage | null {
  if (el.matches(t.dateBreak)) {
    ctx.day = (el.textContent ?? "").trim();
    return null;
  }
  if (el.matches(t.sender)) {
    const host = el.closest(t.messageRow);
    if (host === null || host === el || !pageLeaf(host, t))
      ctx.sender = (el.textContent ?? "").trim();
    return null;
  }
  if (!el.matches(t.messageRow) || !pageLeaf(el, t)) return null;
  const inside = el.querySelector(t.sender)?.textContent?.trim() ?? "";
  if (inside !== "") ctx.sender = inside;
  return pageMessage(el, t, ctx);
}

/** The messages that are on the page now, oldest first. */
export function pageMessages(doc: Document, t: Table): PageMessage[] {
  const pane = doc.querySelector(t.pane);
  if (pane === null) return [];
  const ctx = { sender: "", day: "", title: pageTitle(doc, t) };
  const out: PageMessage[] = [];
  for (const el of Array.from(
    pane.querySelectorAll(`${t.messageRow}, ${t.sender}, ${t.dateBreak}`),
  )) {
    const message = pageTake(el, t, ctx);
    if (message !== null) out.push(message);
  }
  return out;
}

export function pageKey(message: PageMessage): string {
  return [
    message.from,
    message.day,
    message.at,
    message.text,
    message.media.map((m) => `${m.kind}:${m.src}`).join(","),
  ].join("|");
}

/** Scrolls the conversation back, with a pause between scrolls, until `want` messages are in hand. */
export async function pageGather(
  doc: Document,
  win: Window,
  t: Table,
  a: { want: number; pauseMin: number; pauseMax: number; maxScrolls: number },
): Promise<{ messages: PageMessage[]; atStart: boolean }> {
  let all = pageMessages(doc, t);
  const seen = new Set(all.map(pageKey));
  let idle = 0;
  for (let i = 0; i < a.maxScrolls && all.length < a.want && idle < 2; i++) {
    const box = doc.querySelector(t.pane)?.querySelector(t.scroller) ?? null;
    if (box === null) break;
    box.scrollTop = 0;
    await pageSleep(win, a.pauseMin, a.pauseMax);
    const fresh = pageMessages(doc, t).filter((m) => !seen.has(pageKey(m)));
    idle = fresh.length === 0 ? idle + 1 : 0;
    for (const m of fresh) seen.add(pageKey(m));
    all = [...fresh, ...all];
  }
  return { messages: all, atStart: idle >= 2 };
}

/** One picture as a data URL, or null when it cannot be had or is too big. */
export async function pageFetchImage(
  win: Window & typeof globalThis,
  src: string,
  limit: number,
): Promise<string | null> {
  try {
    const blob = await (await win.fetch(src)).blob();
    if (blob.size > limit) return null;
    return await new Promise<string | null>((done) => {
      const reader = new win.FileReader();
      reader.onload = () => done(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => done(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Turns the newest pictures into data URLs, at most `a.maxImages`; the rest keep their src. */
export async function pageEmbed(
  win: Window & typeof globalThis,
  messages: PageMessage[],
  a: { maxImages: number; maxImageBytes: number },
): Promise<void> {
  let tried = 0;
  for (const message of [...messages].reverse()) {
    for (const media of [...message.media].reverse()) {
      if (media.kind !== "picture" || media.src === "") continue;
      if (tried >= a.maxImages) return;
      tried++;
      const dataUrl = await pageFetchImage(win, media.src, a.maxImageBytes);
      if (dataUrl !== null) media.dataUrl = dataUrl;
    }
  }
}

/**
 * thread: opens the conversation, then reads `max` messages, skipping the newest `skip` (a page
 * back), with the newest pictures inside. `hasMore` says whether older messages are known to exist.
 */
export async function pageThread(doc: Document, t: Table, a: ThreadArgs) {
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  if (win === null) return { version: a.version, state: "unknown", error: "no window" };
  const state = await pageWaitState(doc, win, t, a.stateTries);
  if (state !== "signed-in") return { version: a.version, state };
  const opened = await pageOpen(doc, win, t, { id: a.id, name: a.name, tries: a.openTries });
  if (opened !== "ok") return { version: a.version, state, error: opened };
  const gathered = await pageGather(doc, win, t, { ...a, want: a.skip + a.max });
  const end = Math.max(0, gathered.messages.length - a.skip);
  const start = Math.max(0, end - a.max);
  const messages = gathered.messages.slice(start, end);
  await pageEmbed(win, messages, a);
  const more = start > 0 || !gathered.atStart;
  return { version: a.version, state, name: pageTitle(doc, t), messages, hasMore: more };
}
