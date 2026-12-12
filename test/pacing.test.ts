import { expect, test } from "bun:test";
import { checkWrite, Pacer, READ_GAP_MS, READS_PER_HOUR, WRITE_GAP_MS, waitWords } from "../pacing";

const T0 = 1_700_000_000_000;

test("a first read may go; the next waits out the 5 s gap and says how long", () => {
  const pacer = new Pacer();
  expect(pacer.checkReads(T0)).toEqual({ ok: true });
  pacer.recordRead(T0);
  expect(pacer.checkReads(T0 + 1_000)).toEqual({
    ok: false,
    waitMs: READ_GAP_MS - 1_000,
    why: "gap",
  });
  expect(pacer.checkReads(T0 + READ_GAP_MS)).toEqual({ ok: true });
});

test("90 reads in an hour is the cap, and the oldest read frees the next place", () => {
  const pacer = new Pacer();
  for (let i = 0; i < READS_PER_HOUR; i++) pacer.recordRead(T0 + i * 10_000);
  const now = T0 + READS_PER_HOUR * 10_000;
  const verdict = pacer.checkReads(now);
  expect(verdict).toEqual({ ok: false, waitMs: T0 + 3_600_000 - now, why: "hour" });
  expect(pacer.left(now)).toBe(0);
  // An hour after the first read, one place is free again.
  expect(pacer.checkReads(T0 + 3_600_000 + 1)).toEqual({ ok: true });
});

test("a call that needs several reads waits for room for all of them", () => {
  const pacer = new Pacer();
  for (let i = 0; i < 88; i++) pacer.recordRead(T0 + i * 10_000);
  const now = T0 + 88 * 10_000;
  expect(pacer.checkReads(now, 2)).toEqual({ ok: true });
  const verdict = pacer.checkReads(now, 4);
  expect(verdict).toMatchObject({ ok: false, why: "hour" });
});

test("a write waits a minute after the last one", () => {
  expect(checkWrite(T0, 0)).toEqual({ ok: true });
  expect(checkWrite(T0 + 20_000, T0)).toEqual({
    ok: false,
    waitMs: WRITE_GAP_MS - 20_000,
    why: "write",
  });
  expect(checkWrite(T0 + WRITE_GAP_MS, T0)).toEqual({ ok: true });
});

test("the words of a refusal say what, when to retry, and that nothing was asked", () => {
  const words = waitWords({ ok: false, waitMs: 12_300, why: "gap" }, T0);
  expect(words).toContain("one every 5 seconds");
  expect(words).toContain("Try again in 13 s");
  expect(words).toContain("Nothing was asked of Snapchat.");
  expect(waitWords({ ok: false, waitMs: 600_000, why: "hour" }, T0)).toContain("in 10 minutes");
  expect(waitWords({ ok: false, waitMs: 40_000, why: "write" }, T0)).toContain("one a minute");
});
