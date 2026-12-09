import { describe, expect, test } from "bun:test";
import type { TimelineMessage } from "../src/adapter.js";
import { formatElapsed, summarizeSession } from "../src/session-summary.js";

const message = (
  id: string,
  role: "user" | "assistant",
  created?: number,
  completed?: number,
): TimelineMessage => ({
  id,
  role,
  ...(created === undefined && completed === undefined ? {} : { time: { created, completed } }),
});

describe("summarizeSession", () => {
  test("returns null for an empty timeline", () => {
    expect(summarizeSession([], 5_000)).toBeNull();
  });

  test("returns null when no message carries a time", () => {
    expect(summarizeSession([message("m1", "user"), message("m2", "assistant")], 5_000)).toBeNull();
  });

  test("uses the earliest created and the latest completion", () => {
    const summary = summarizeSession(
      [
        message("m1", "user", 1_000),
        message("m2", "assistant", 2_000, 9_000),
        message("m3", "user", 4_000),
      ],
      10_000,
    );
    expect(summary).toEqual({ startedAt: 1_000, lastActivityAt: 9_000, elapsedMs: 8_000 });
  });

  test("ignores timeless messages interleaved with timed ones", () => {
    const summary = summarizeSession([message("m1", "user"), message("m2", "user", 3_000)], 4_000);
    expect(summary).toEqual({ startedAt: 3_000, lastActivityAt: 3_000, elapsedMs: 0 });
  });

  test("never returns a negative elapsed when completed precedes created", () => {
    const summary = summarizeSession([message("m1", "assistant", 9_000, 1_000)], 10_000);
    expect(summary).toEqual({ startedAt: 9_000, lastActivityAt: 9_000, elapsedMs: 0 });
  });

  test("does not depend on the now argument for elapsed", () => {
    const summary = summarizeSession([message("m1", "user", 1_000), message("m2", "user", 61_000)], 999_999);
    expect(summary?.elapsedMs).toBe(60_000);
  });
});

describe("formatElapsed", () => {
  test.each([
    [0, "<1m"],
    [59_999, "<1m"],
    [-5_000, "<1m"],
    [60_000, "1m"],
    [42 * 60_000, "42m"],
    [3_900_000, "1h 05m"],
    [7_200_000, "2h 00m"],
    [26 * 3_600_000, "1d 2h"],
  ])("formats %i ms as %s", (ms, expected) => {
    expect(formatElapsed(ms)).toBe(expected);
  });
});
