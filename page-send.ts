/**
 * The page code that writes: puts a text into the open conversation's message box and submits it.
 * Like `page-fns.ts`, every function is self-contained (`page.ts` sends its source with
 * `fn.toString()`), and every selector is UNVERIFIED (docs/page-notes.md).
 */

import { pageIs, pageIsOpen, pageMessages, pageOpen, pageSleep, pageWaitState } from "./page-fns";
import type { Table } from "./selectors";

/** The conversation's message box: the one inside the pane. */
export function pageComposer(doc: Document, t: Table): HTMLElement | undefined {
  const pane = doc.querySelector(t.pane);
  return pane?.querySelector<HTMLElement>(t.composer) ?? undefined;
}

/** What a message box holds. */
export function pageBoxText(box: HTMLElement): string {
  return "value" in box ? String((box as HTMLTextAreaElement).value) : (box.textContent ?? "");
}

/** Puts the caret at the end of a contenteditable box, where the text goes. */
export function pageCaretAtEnd(doc: Document, box: HTMLElement): void {
  try {
    const selection = doc.defaultView?.getSelection();
    const range = doc.createRange();
    range.selectNodeContents(box);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);
  } catch {
    // The caret stays where focus put it.
  }
}

/** The text into the box, as typing would put it; whether it is in. Nothing is submitted. */
export function pageFill(
  doc: Document,
  win: Window & typeof globalThis,
  box: HTMLElement,
  text: string,
): boolean {
  box.focus();
  if ("value" in box) {
    const area = box as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(area), "value")?.set;
    if (setter === undefined) area.value = text;
    else setter.call(area, text);
    area.dispatchEvent(new win.Event("input", { bubbles: true }));
    return pageBoxText(box) === text;
  }
  pageCaretAtEnd(doc, box);
  let ok = true;
  text.split("\n").forEach((line, index) => {
    if (index > 0) ok = doc.execCommand("insertLineBreak") && ok;
    if (line !== "") ok = doc.execCommand("insertText", false, line) && ok;
  });
  const head = (text.split("\n")[0] ?? "").trim().slice(0, 20);
  return ok && pageBoxText(box).includes(head);
}

/** Whether the box is empty again, polled every 100 ms, `tries` times. */
export async function pageEmptied(win: Window, box: HTMLElement, tries: number): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (pageBoxText(box).trim() === "") return true;
    await new Promise((done) => win.setTimeout(done, 100));
  }
  return pageBoxText(box).trim() === "";
}

/**
 * Submits what is in the box as a person would: Enter on the box, and when the box is still full
 * after a moment, a click on the send button. Sent once the box is empty again.
 */
export async function pageSubmit(
  doc: Document,
  t: Table,
  box: HTMLElement,
  tries: number,
): Promise<boolean> {
  const win = doc.defaultView;
  if (win === null) return false;
  const init = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true };
  box.dispatchEvent(new win.KeyboardEvent("keydown", init));
  box.dispatchEvent(new win.KeyboardEvent("keyup", init));
  if (await pageEmptied(win, box, Math.min(15, tries))) return true;
  const pane = doc.querySelector(t.pane);
  const button = Array.from(pane?.querySelectorAll(t.sendButton) ?? []).find((el) =>
    pageIs(el.getAttribute("aria-label") ?? "", t.labels.send),
  );
  if (button === undefined) return await pageEmptied(win, box, tries);
  (button as HTMLElement).click();
  return await pageEmptied(win, box, tries);
}

/** How many messages of the open conversation hold the text's start, whoever wrote them. */
export function pageCountText(doc: Document, t: Table, text: string): number {
  const head = (text.split("\n")[0] ?? "").trim().slice(0, 40);
  return pageMessages(doc, t).filter((m) => m.text.includes(head)).length;
}

/** Whether one more message holds the text than `before` the send, polled every 250 ms. */
export async function pageSentShows(
  doc: Document,
  win: Window,
  t: Table,
  a: { text: string; before: number; tries: number },
): Promise<boolean> {
  for (let i = 0; i < a.tries; i++) {
    if (pageCountText(doc, t, a.text) > a.before) return true;
    await new Promise((done) => win.setTimeout(done, 250));
  }
  return pageCountText(doc, t, a.text) > a.before;
}

/**
 * send: opens the conversation, checks it is the one open, puts the text in the empty
 * box and submits it. `sent` is the box emptying; `verified` is the sent bubble showing in the
 * conversation. A box that already holds text (the reader's own unsent words) is left alone.
 */
export async function pageSend(
  doc: Document,
  t: Table,
  a: {
    version: string;
    id: string;
    name: string;
    text: string;
    stateTries: number;
    openTries: number;
    submitTries: number;
    shownTries: number;
    typedMin: number;
    typedMax: number;
  },
) {
  const win = doc.defaultView;
  const fail = (state: string, reason: string) => ({
    version: a.version,
    state,
    filled: false,
    sent: false,
    verified: false,
    reason,
  });
  if (win === null) return fail("unknown", "no-window");
  const state = await pageWaitState(doc, win, t, a.stateTries);
  if (state !== "signed-in") return fail(state, "no-chat-list");
  const opened = await pageOpen(doc, win, t, { id: a.id, name: a.name, tries: a.openTries });
  if (opened !== "ok") return fail(state, opened);
  // Never type into another conversation: the recipient's must be the open one right now.
  if (!pageIsOpen(doc, t, a.id, a.name)) return fail(state, "wrong-chat");
  const box = pageComposer(doc, t);
  if (box === undefined) return fail(state, "no-composer");
  if (pageBoxText(box).trim() !== "") return fail(state, "box-not-empty");
  const before = pageCountText(doc, t, a.text);
  if (!pageFill(doc, win, box, a.text)) return fail(state, "not-in-box");
  // The page takes the text in after the input event returns; Enter in the same tick sends nothing and
  // empties the box. So pause as a person does, then look again before Enter.
  await pageSleep(win, a.typedMin, a.typedMax);
  const ready = pageIsOpen(doc, t, a.id, a.name) && pageBoxText(box).trim() !== "";
  const sent = ready && (await pageSubmit(doc, t, box, a.submitTries));
  const shown = { text: a.text, before, tries: a.shownTries };
  const verified = sent && (await pageSentShows(doc, win, t, shown));
  return {
    version: a.version,
    state,
    filled: true,
    sent,
    verified,
    reason: sent ? "" : "not-sent",
  };
}
