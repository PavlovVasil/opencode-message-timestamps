import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../src/config.js";
import { sessionPanelRows } from "../src/session-panel.js";

const localTime = (ms: number): string =>
  new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

describe("sessionPanelRows", () => {
  const summary = { startedAt: 1_700_000_000_000, lastActivityAt: 1_700_000_000_000 + 44 * 60_000, elapsedMs: 44 * 60_000 };
  const now = 1_700_000_000_000 + 46 * 60_000;

  test("renders nothing without a summary", () => {
    expect(sessionPanelRows(null, DEFAULT_CONFIG, now)).toEqual([]);
  });

  test("renders nothing when the panel is disabled", () => {
    expect(sessionPanelRows(summary, { ...DEFAULT_CONFIG, showSessionPanel: false }, now)).toEqual([]);
  });

  test("renders four lines with start, last activity and duration", () => {
    const rows = sessionPanelRows(summary, DEFAULT_CONFIG, now);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toBe("Session");
    expect(rows[1]).toContain(localTime(summary.startedAt));
    expect(rows[2]).toContain(localTime(summary.lastActivityAt));
    expect(rows[2]).toContain("(2m ago)");
    expect(rows[3]).toContain("44m");
  });

  test("never shows a negative age when now is before the last activity", () => {
    const rows = sessionPanelRows(summary, DEFAULT_CONFIG, summary.lastActivityAt - 60_000);
    expect(rows[2]).toContain("(<1m ago)");
  });
});
