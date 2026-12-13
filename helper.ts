/**
 * The only module that touches `api.helper`. It turns the three ways a Helper call can end (a value,
 * `{state: "unknown"}`, a rejection with a `HelperError`) into one small result the rest of the
 * plugin switches on, keeps the one background tab, and sets the pace once.
 *
 * One lane (`SITE`): every call is page code in the one reused web.snapchat.com tab, paced as one
 * person would be (5 s between calls, up to 50 % more, 90 an hour at the most). There is no plain
 * `fetch` here: Snapchat's own requests are gRPC-web with end-to-end encrypted bodies, so the page
 * is the only road.
 *
 * The Helper's `tab` only FINDS an open tab matching the URL, else creates one; it never navigates.
 * Moving to a conversation is done by the page code itself, with a click on the rail.
 *
 * Commands that must run on the tab they found are run one at a time (`sequence`), so another call
 * cannot move the tab between a send's tab call and its code.
 *
 * `api.helper` is a field that may be absent (a prifly that predates the Helper).
 */

import type {
  ExtensionApi,
  ExtensionHelperApi,
  ExtensionHelperStatus,
} from "@prifly/extension-api";
import { BASE_URL } from "./selectors";

/** The lane of the page code in the tab. */
export const SITE = "snapchat.com";
export const PACE = { gapMs: 5000, jitter: 0.5, maxPerHour: 90 };

export type FailKind =
  | "not-paired"
  | "offline"
  | "no-user-scripts"
  | "timeout"
  | "unknown"
  | "other";
export type Failure = { ok: false; kind: FailKind; message: string };
export type Outcome = { ok: true; value: unknown } | Failure;

/** Why the Helper cannot be used now, or "ready". */
export type Readiness =
  | "ready"
  | "no-helper"
  | "not-installed"
  | "needs-pairing"
  | "offline"
  | "no-user-scripts";

export type RunOptions = {
  retry: "safe" | "never";
  timeoutMs?: number;
};

/** The calls of a sequence, which hold the lock already. */
export type Calls = {
  ensureTab(options?: { active?: boolean }): Promise<Outcome>;
  run(code: string, options: RunOptions): Promise<Outcome>;
};

export type Helper = Calls & {
  readiness(): Readiness;
  /** "Chrome 154": the connected browser; "" when none is. */
  browser(): string;
  /** One handler; a second call replaces it. */
  onStatus(handler: () => void): void;
  /** A PNG of the tab without bringing it to the front: `{pngBase64, width, height}`. */
  screenshot(): Promise<Outcome>;
  /** Runs `body` with nothing else of this plugin touching the tab until it ends. */
  sequence<T>(body: (calls: Calls) => Promise<T>): Promise<T>;
};

const KINDS: readonly string[] = ["not-paired", "offline", "no-user-scripts", "timeout"];

function failure(caught: unknown): Failure {
  const found =
    typeof caught === "object" && caught !== null ? (caught as Record<string, unknown>) : {};
  const kind = typeof found["kind"] === "string" ? found["kind"] : "other";
  const message = caught instanceof Error ? caught.message : String(found["message"] ?? caught);
  return { ok: false, kind: KINDS.includes(kind) ? (kind as FailKind) : "other", message };
}

const LOST: Failure = { ok: false, kind: "unknown", message: "The browser's answer was lost." };
const NONE: Failure = { ok: false, kind: "not-paired", message: "No prifly Helper." };

function isUnknown(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { state?: unknown }).state === "unknown"
  );
}

class Link implements Helper {
  private readonly helper: ExtensionHelperApi | undefined;
  private tabId: number | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(helper: ExtensionHelperApi | undefined) {
    this.helper = helper;
  }

  private status(): ExtensionHelperStatus | null {
    try {
      return this.helper?.status() ?? null;
    } catch {
      return null;
    }
  }

  readiness(): Readiness {
    const now = this.status();
    if (this.helper === undefined || now === null) return "no-helper";
    if (now.state !== "connected") return now.state;
    return now.userScripts ? "ready" : "no-user-scripts";
  }

  browser(): string {
    return this.status()?.browser ?? "";
  }

  onStatus(handler: () => void): void {
    this.helper?.onStatus(handler);
  }

  /** One at a time, in the order asked; a failure of one does not stop the next. */
  sequence<T>(body: (calls: Calls) => Promise<T>): Promise<T> {
    const turn = this.chain.then(() =>
      body({
        ensureTab: (options) => this.tab(options),
        run: (code, options) => this.runNow(code, options),
      }),
    );
    this.chain = turn.catch(() => undefined);
    return turn;
  }

  ensureTab(options: { active?: boolean } = {}): Promise<Outcome> {
    return this.sequence((calls) => calls.ensureTab(options));
  }

  run(code: string, options: RunOptions): Promise<Outcome> {
    return this.sequence((calls) => calls.run(code, options));
  }

  screenshot(): Promise<Outcome> {
    return this.sequence(async () => {
      if (this.helper === undefined) return NONE;
      try {
        const shot = await this.helper.screenshot(this.tabId ?? BASE_URL, {
          site: SITE,
          activate: false,
        });
        return isUnknown(shot) ? LOST : { ok: true, value: shot };
      } catch (caught) {
        return failure(caught);
      }
    });
  }

  private async tab(options: { active?: boolean } = {}): Promise<Outcome> {
    if (this.helper === undefined) return NONE;
    try {
      const tab = await this.helper.tab(BASE_URL, {
        site: SITE,
        match: "prefix",
        reuse: true,
        active: options.active === true,
      });
      if (isUnknown(tab)) return LOST;
      if ("tabId" in tab) this.tabId = tab.tabId;
      return { ok: true, value: tab };
    } catch (caught) {
      return failure(caught);
    }
  }

  private async runNow(code: string, options: RunOptions): Promise<Outcome> {
    if (this.helper === undefined) return NONE;
    if (this.tabId === null) {
      const tab = await this.tab();
      if (!tab.ok) return tab;
    }
    try {
      const answer = await this.helper.run(this.tabId ?? BASE_URL, code, {
        site: SITE,
        world: "MAIN",
        retry: options.retry,
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
      });
      return isUnknown(answer) || !("value" in answer) ? LOST : { ok: true, value: answer.value };
    } catch (caught) {
      // The tab may be the reader's closed one: find or open it again next time.
      this.tabId = null;
      return failure(caught);
    }
  }
}

export function createHelper(api: ExtensionApi): Helper {
  const helper = api.helper;
  if (helper !== undefined) {
    try {
      helper.pace(SITE, PACE);
    } catch (caught) {
      api.log("pace_failed", {
        message: caught instanceof Error ? caught.message : String(caught),
      });
    }
  }
  return new Link(helper);
}
