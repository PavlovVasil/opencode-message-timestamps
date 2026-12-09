import { describe, expect, test } from "bun:test";
import type { RenderContext } from "@opentui/core";
import { DEFAULT_CONFIG } from "../src/config.js";
import { createSessionPanel, sessionPanelRows } from "../src/session-panel.js";
import type { PanelText } from "../src/session-panel.js";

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

describe("createSessionPanel", () => {
  const renderer = {} as RenderContext;
  const stub = (_renderer: RenderContext, content: string): PanelText => ({ content });
  const contents = (nodes: unknown[]): string[] => nodes.map((node) => (node as PanelText).content);

  test("creates four empty nodes once", () => {
    const panel = createSessionPanel(renderer, stub);
    expect(panel.nodes).toHaveLength(4);
    expect(contents(panel.nodes)).toEqual(["", "", "", ""]);
  });

  test("update fills rows and blanks the remaining nodes", () => {
    const panel = createSessionPanel(renderer, stub);
    panel.update(["a", "b"]);
    expect(contents(panel.nodes)).toEqual(["a", "b", "", ""]);
    panel.update(["a", "b", "c", "d", "e"]);
    expect(contents(panel.nodes)).toEqual(["a", "b", "c", "d"]);
    panel.update([]);
    expect(contents(panel.nodes)).toEqual(["", "", "", ""]);
  });

  test("repeated update keeps the same nodes", () => {
    const panel = createSessionPanel(renderer, stub);
    const first = panel.nodes.slice();
    panel.update(["x"]);
    panel.update(["y"]);
    expect(panel.nodes).toHaveLength(4);
    expect(panel.nodes).toEqual(first);
  });

  test("a throwing content setter cannot escape update", () => {
    const panel = createSessionPanel(renderer, stub);
    Object.defineProperty(panel.nodes[0], "content", {
      get: () => "",
      set: () => {
        throw new Error("boom");
      },
    });
    expect(() => panel.update(["a", "b"])).not.toThrow();
  });
});
