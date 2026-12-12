/**
 * How fast the plugin may ask Snapchat: reads at least 5 s apart and at most 90 an hour, writes at
 * most one a minute. Pure: the caller passes the time in. A limit answers with how long to wait; this
 * module never sleeps and never loops.
 */

export const READ_GAP_MS = 5_000;
export const READS_PER_HOUR = 90;
export const WRITE_GAP_MS = 60_000;
const HOUR_MS = 60 * 60_000;

export type Verdict = { ok: true } | { ok: false; waitMs: number; why: "gap" | "hour" | "write" };

export class Pacer {
  private reads: number[] = [];

  private prune(now: number): void {
    this.reads = this.reads.filter((at) => now - at < HOUR_MS);
  }

  /** Whether `count` reads may start now; when not, the ms until they may. */
  checkReads(now: number, count = 1): Verdict {
    this.prune(now);
    const room = READS_PER_HOUR - this.reads.length;
    if (count > READS_PER_HOUR) return { ok: false, waitMs: HOUR_MS, why: "hour" };
    if (count > room) {
      // The read that frees the last place needed is the one `count - room` places from the oldest.
      const freeing = this.reads[count - room - 1] ?? now;
      return { ok: false, waitMs: Math.max(1, freeing + HOUR_MS - now), why: "hour" };
    }
    const last = this.reads.at(-1);
    if (last !== undefined && now - last < READ_GAP_MS) {
      return { ok: false, waitMs: READ_GAP_MS - (now - last), why: "gap" };
    }
    return { ok: true };
  }

  /** One read is made now. */
  recordRead(now: number): void {
    this.prune(now);
    this.reads.push(now);
  }

  /** Reads still allowed this hour. */
  left(now: number): number {
    this.prune(now);
    return READS_PER_HOUR - this.reads.length;
  }
}

/** Whether a write may go out now, given when the last one did. */
export function checkWrite(now: number, lastWriteAt: number): Verdict {
  const wait = lastWriteAt + WRITE_GAP_MS - now;
  return wait > 0 ? { ok: false, waitMs: wait, why: "write" } : { ok: true };
}

/** "Not done: …, try again in 12 s": the words of a refusal, with when to retry. */
export function waitWords(verdict: Extract<Verdict, { ok: false }>, now: number): string {
  const seconds = Math.ceil(verdict.waitMs / 1000);
  const when = seconds >= 90 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} s`;
  const at = new Date(now + verdict.waitMs);
  const two = (n: number) => String(n).padStart(2, "0");
  const clock = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const rule =
    verdict.why === "write"
      ? "writes go out one a minute"
      : verdict.why === "hour"
        ? "reads are limited to 90 an hour"
        : "reads are limited to one every 5 seconds";
  return `Not done: ${rule}. Try again in ${when} (about ${clock}). Nothing was asked of Snapchat.`;
}
