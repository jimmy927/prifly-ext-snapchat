/**
 * The plugin's core: what it knows of the reader's Snapchat, how it reads and writes, and when.
 *
 * One road: the prifly Helper's tab on web.snapchat.com (`page.ts`). Snapchat has no public messaging
 * API, and the web client's own requests are gRPC-web with end-to-end encrypted bodies decrypted in
 * the page, so the plugin opens a conversation with a click, reads the rendered bubbles and types
 * into the composer. Every selector is UNVERIFIED (docs/page-notes.md).
 *
 * In the background it does nothing: no timer, no read when the plugin starts or the Helper
 * connects. A request leaves only when a session calls a tool, paced by `pacing.ts`: a limit makes
 * the tool answer with when to retry, never wait or loop.
 */

import type { ExtensionApi } from "@prifly/extension-api";
import type { Clock } from "./clock";
import type { Helper, Outcome } from "./helper";
import { checkWrite, Pacer, type Verdict, waitWords } from "./pacing";
import { chatsCode, PAGE_VERSION, sendCode, type ThreadRequest, threadCode } from "./page";
import { type Access, NOT_KNOWN, type Problem, problemOf, SIGNED_OUT, whyNot } from "./problem";
import {
  type ChatRow,
  type Page,
  parseChats,
  parseSend,
  parseThread,
  type SendResult,
  type ThreadRead,
} from "./results";
import { type State, saveState } from "./state";
import { statusLine } from "./status";

const READ_TIMEOUT_MS = 60_000;
const THREAD_TIMEOUT_MS = 120_000;
const SEND_TIMEOUT_MS = 60_000;

/** Helper failures that mean nothing reached the page, so nothing was sent. */
const NEVER_SENT = ["not-paired", "offline", "no-user-scripts"];

const REASONS: Record<string, string> = {
  unreadable: `Snapchat's page gave an answer this plugin cannot read (page code ${PAGE_VERSION}).`,
  "not-found":
    "That conversation is not in the chat list the page shows. Use an id from snapchat_chats, and read it again if the list changed.",
  timeout:
    "The conversation did not open. The page's markup may not match this plugin's selectors (docs/page-notes.md).",
  "no-window": "The tab has no window.",
  "no-chat-list": "Snapchat's page showed neither a chat list nor a login.",
};

/** The words for a reason of the page's, with what it saw after a colon kept. */
function reasonWords(reason: string): string | undefined {
  const [key = "", ...seen] = reason.split(": ");
  const words = REASONS[key] ?? WRITE_REASONS[key];
  if (words === undefined || seen.length === 0) return words;
  return `${words} Seen: ${seen.join(": ")}`;
}

export type ReadOptions = {
  /** Whether the 5 s gap since the last read is checked; later reads of one call leave it to the Helper's pace. */
  gap?: boolean;
  timeoutMs?: number;
};

export class Snapchat {
  readonly api: ExtensionApi;
  readonly state: State;
  access: Access = "unknown";
  readonly pacer = new Pacer();
  readonly helper: Helper;
  private readonly clock: Clock;
  private readonly maybeSent = new Set<string>();

  constructor(api: ExtensionApi, helper: Helper, state: State, clock: Clock) {
    this.api = api;
    this.helper = helper;
    this.state = state;
    this.clock = clock;
  }

  now(): number {
    return this.clock.now();
  }

  /** Subscribes to the Helper's state and sets the first status line. Nothing is asked of Snapchat. */
  start(): () => void {
    this.helper.onStatus(() => this.refreshStatus());
    this.refreshStatus();
    return () => undefined;
  }

  problem(): Problem | null {
    return problemOf(this.helper.readiness(), this.access);
  }

  refreshStatus(): void {
    this.api.status?.(statusLine(this.problem(), this.helper.browser(), this.state));
  }

  async save(): Promise<void> {
    await saveState(this.api.folder, this.state);
  }

  /**
   * Throws the words for what is in the way of any request, when something is. A signed-out account
   * is not in the way: the reader may have signed in since, so the page is asked again.
   */
  ensureReady(): void {
    const problem = problemOf(this.helper.readiness(), "unknown");
    if (problem !== null) throw new Error(`Not done: ${whyNot(problem)}`);
  }

  private refuse(verdict: Verdict): void {
    if (!verdict.ok) throw new Error(waitWords(verdict, this.now()));
  }

  /** The chat the state knows by id. */
  chat(id: string): ChatRow | undefined {
    return this.state.chats.find((row) => row.id === id);
  }

  /** What the page answered, as data, or the error to say. */
  private async answer<T>(outcome: Outcome, parse: (v: unknown) => Page<T>): Promise<T> {
    if (!outcome.ok) {
      throw new Error(
        `Snapchat could not be read through the Helper (${outcome.kind}): ${outcome.message}`,
      );
    }
    const page = parse(outcome.value);
    if (page.kind === "signed-out") {
      this.access = "signed-out";
      this.refreshStatus();
      throw new Error(SIGNED_OUT);
    }
    if (page.kind === "unknown" || page.kind === "failed") {
      const reason = page.kind === "unknown" ? "no-chat-list" : page.reason;
      throw new Error(reasonWords(reason) ?? `Snapchat's page said: ${reason}.`);
    }
    this.access = "signed-in";
    this.refreshStatus();
    return page.value;
  }

  /** One paced read of the page: the code runs in the tab and its answer is parsed. */
  async read<T>(
    code: string,
    parse: (v: unknown) => Page<T>,
    options: ReadOptions = {},
  ): Promise<T> {
    this.ensureReady();
    if (options.gap !== false) this.refuse(this.pacer.checkReads(this.now()));
    this.pacer.recordRead(this.now());
    const outcome = await this.helper.run(code, {
      retry: "safe",
      timeoutMs: options.timeoutMs ?? READ_TIMEOUT_MS,
    });
    return await this.answer(outcome, parse);
  }

  /** The chat list from the left rail, newest first as the page shows it; remembered for names. */
  async chats(limit: number, options: ReadOptions = {}): Promise<ChatRow[]> {
    const rows = await this.read(chatsCode(limit), parseChats, options);
    this.state.chats = rows;
    this.state.readAt = this.now();
    await this.save();
    this.refreshStatus();
    return rows;
  }

  /** One conversation's messages: `max` of them after skipping the newest `skip`. */
  async thread(request: ThreadRequest, options: ReadOptions = {}): Promise<ThreadRead> {
    return await this.read(threadCode(request), parseThread, {
      timeoutMs: THREAD_TIMEOUT_MS,
      ...options,
    });
  }

  // -------------------------------------------------------------------------------------------
  // Writes. A tool asks the reader first (`tools.ts`); these only send.

  /** Throws when a write may not go out now: something in the way, too soon, or it may have gone. */
  mustBeWritable(key: string): void {
    this.ensureReady();
    this.refuse(checkWrite(this.now(), this.state.lastWriteAt));
    if (this.maybeSent.has(key)) {
      throw new Error(
        "Not done: this exact message was sent before and Snapchat's answer was lost, so it may already have gone out. It is never sent again: ask the reader to look in Snapchat.",
      );
    }
  }

  /**
   * Types and sends one message the reader confirmed, in the tab brought to the front: at most one a
   * minute, never sent again when its answer is lost. Throws the words of anything but a send.
   */
  async send(chat: ChatRow, text: string): Promise<SendResult> {
    const key = `${chat.id}|${text}`;
    this.mustBeWritable(key);
    this.state.lastWriteAt = this.now();
    await this.save();
    this.pacer.recordRead(this.now());
    const code = sendCode(chat.id, chat.name, text);
    let reachedPage = false;
    const outcome = await this.helper.sequence(async (calls) => {
      const tab = await calls.ensureTab({ active: true });
      if (!tab.ok) return tab;
      reachedPage = true;
      return await calls.run(code, { retry: "never", timeoutMs: SEND_TIMEOUT_MS });
    });
    // No code ran when the tab itself could not be had: nothing can have been typed.
    if (!outcome.ok)
      return await this.lost(reachedPage ? outcome : { ...outcome, kind: "offline" }, key);
    const page = parseSend(outcome.value);
    if (page.kind === "signed-out") {
      this.access = "signed-out";
      await this.unspend();
      throw new Error(SIGNED_OUT);
    }
    if (page.kind !== "data") return await this.lost(null, key);
    return await this.settle(page.value, chat, key);
  }

  /** The Helper failed: a failure that never reached the page sent nothing, any other may have. */
  private async lost(outcome: Extract<Outcome, { ok: false }> | null, key: string): Promise<never> {
    if (outcome !== null && NEVER_SENT.includes(outcome.kind)) {
      await this.unspend();
      throw new Error(
        `Not sent: the Helper could not reach Snapchat (${outcome.kind}): ${outcome.message}`,
      );
    }
    this.maybeSent.add(key);
    throw new Error(NOT_KNOWN);
  }

  /** Nothing went out: the minute is not used up. */
  private async unspend(): Promise<void> {
    this.state.lastWriteAt = 0;
    await this.save();
  }

  private async settle(result: SendResult, chat: ChatRow, key: string): Promise<SendResult> {
    this.access = "signed-in";
    if (result.sent) {
      // It may have gone out all the same: the same words are not submitted twice.
      if (!result.verified) this.maybeSent.add(key);
      return result;
    }
    if (result.filled) {
      throw new Error(
        `Not sent: the text is in ${chat.name}'s message box but did not go out. The reader can press Enter in the Snapchat tab, or clear the box.`,
      );
    }
    await this.unspend();
    const why = reasonWords(result.reason) ?? result.reason;
    throw new Error(`Not sent: ${why || "the message box was not found"}`);
  }
}

const WRITE_REASONS: Record<string, string> = {
  "wrong-chat":
    "the conversation that opened is not the recipient's, so nothing was typed. The page's markup may not match this plugin's selectors (docs/page-notes.md)",
  "no-composer": "the message box was not found in the open conversation",
  "box-not-empty":
    "the message box already holds text of the reader's own; clear it or send it first",
  "not-in-box": "the text could not be put into the message box",
};
