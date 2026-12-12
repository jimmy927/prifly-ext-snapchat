/**
 * A fake of `api.helper`. Its status is set by the test; `run` answers by the kind of code it is
 * given (the comment on the first line of every string `page.ts` makes) from the answers a test
 * sets, the defaults of `fixtures.ts` first. Every call, `pace` included, is recorded.
 */

import type {
  ExtensionHelperApi,
  ExtensionHelperStatus,
  HelperLookup,
  HelperTarget,
} from "@prifly/extension-api";
import { CHATS, SENT, THREAD } from "./fixtures";

/** What the Helper rejects with; `kind` is what the plugin branches on. */
export class HelperError extends Error {
  readonly kind: string;
  constructor(kind: string, message = kind) {
    super(message);
    this.kind = kind;
  }
}

export type Call =
  | { method: "tab"; url: string; active: boolean; options: Record<string, unknown> }
  | {
      method: "run";
      target: HelperTarget;
      kind: string;
      code: string;
      options: Record<string, unknown>;
    }
  | { method: "pace"; site: string; pace: { gapMs: number; jitter?: number; maxPerHour?: number } };

export type FakeHelper = {
  helper: ExtensionHelperApi;
  status: ExtensionHelperStatus;
  setStatus(next: Partial<ExtensionHelperStatus>): void;
  /** Replaces the answer for one kind of code: `chats`, `thread`, `send`. */
  answer(kind: string, value: unknown): void;
  /** The next `run` of this kind answers this, then the standing answer again. */
  answerOnce(kind: string, value: unknown): void;
  /** The next `run` (of this kind of code, when `only` is given) rejects with a HelperError. */
  failNext(kind: string, only?: string): void;
  /** The next `run` resolves `{state: "unknown"}`: the browser's answer was lost. */
  loseNext(): void;
  calls: Call[];
  runs(kind?: string): Extract<Call, { method: "run" }>[];
  tabs(): Extract<Call, { method: "tab" }>[];
};

const CONNECTED: ExtensionHelperStatus = {
  state: "connected",
  userScripts: true,
  browser: "Chrome 154",
};

export function fakeHelper(status: Partial<ExtensionHelperStatus> = {}): FakeHelper {
  const answers: Record<string, unknown> = { chats: CHATS, thread: THREAD, send: SENT };
  const once: Record<string, unknown[]> = {};
  const calls: Call[] = [];
  let handler: ((status: ExtensionHelperStatus) => void) | undefined;
  let failure: string | null = null;
  let failureOnly: string | undefined;
  let lose = false;
  const fake: FakeHelper = {
    status: { ...CONNECTED, ...status },
    setStatus(next) {
      fake.status = { ...fake.status, ...next };
      handler?.(fake.status);
    },
    answer: (kind, value) => {
      answers[kind] = value;
    },
    answerOnce: (kind, value) => {
      once[kind] = [...(once[kind] ?? []), value];
    },
    failNext: (kind, only) => {
      failure = kind;
      failureOnly = only;
    },
    loseNext: () => {
      lose = true;
    },
    calls,
    runs: (kind) =>
      calls.filter(
        (c): c is Extract<Call, { method: "run" }> =>
          c.method === "run" && (kind === undefined || c.kind === kind),
      ),
    tabs: () => calls.filter((c): c is Extract<Call, { method: "tab" }> => c.method === "tab"),
    helper: {
      status: () => fake.status,
      onStatus: (given) => {
        handler = given;
      },
      fetch: async () => {
        throw new Error("This plugin makes no plain fetch.");
      },
      tab: async (target, options = {}) => {
        calls.push({
          method: "tab",
          url: target,
          active: options.active === true,
          options: { ...options },
        });
        return {
          tabId: 7,
          url: target,
          created: calls.filter((c) => c.method === "tab").length === 1,
        };
      },
      run: async (target, code, options = {}) => {
        const kind = /\/\* snapchat:(\w+) /.exec(code)?.[1] ?? "other";
        calls.push({ method: "run", target, kind, code, options: { ...options } });
        if (failure !== null && (failureOnly === undefined || failureOnly === kind)) {
          const kindOfFailure = failure;
          failure = null;
          throw new HelperError(kindOfFailure);
        }
        if (lose) {
          lose = false;
          return { state: "unknown", commandId: "c1" };
        }
        const queued = once[kind]?.shift();
        if (queued !== undefined) return { value: queued };
        if (!(kind in answers)) throw new HelperError("script", `No answer for ${kind}`);
        return { value: answers[kind] };
      },
      screenshot: async () => {
        throw new Error("No screenshots in this plugin.");
      },
      pace: (site, pace) => void calls.push({ method: "pace", site, pace }),
      lookup: (): HelperLookup | null => null,
    },
  };
  return fake;
}
