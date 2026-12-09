import { describe, expect, test } from "bun:test";
import type { RenderContext } from "@opentui/core";
import { DEFAULT_CONFIG } from "../src/config.js";
import { createSessionPanel, sessionPanelRows } from "../src/session-panel.js";
import type { PanelBox, PanelText, SessionPanelOptions } from "../src/session-panel.js";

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

  test("renders an expanded header plus start, last activity and duration", () => {
    const rows = sessionPanelRows(summary, DEFAULT_CONFIG, now);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toBe("Session Timestamp ▾");
    expect(rows[1]).toContain(localTime(summary.startedAt));
    expect(rows[2]).toContain(localTime(summary.lastActivityAt));
    expect(rows[2]).toContain("(2m ago)");
    expect(rows[3]).toContain("44m");
  });

  test("renders only the collapsed header while collapsed", () => {
    const rows = sessionPanelRows(summary, { ...DEFAULT_CONFIG, panelCollapsed: true }, now);
    expect(rows).toEqual(["Session Timestamp ▸"]);
  });

  test("never shows a negative age when now is before the last activity", () => {
    const rows = sessionPanelRows(summary, DEFAULT_CONFIG, summary.lastActivityAt - 60_000);
    expect(rows[2]).toContain("(<1m ago)");
  });
});

describe("createSessionPanel", () => {
  const renderer = {} as RenderContext;

  type Harness = {
    panel: ReturnType<typeof createSessionPanel>;
    text: PanelText;
    handler: { current: (() => void) | null };
  };

  const panelWith = (
    onToggle: () => void = () => {},
    harness: Harness = { panel: {} as ReturnType<typeof createSessionPanel>, text: { content: "" }, handler: { current: null } },
  ): ReturnType<typeof createSessionPanel> => {
    const options: SessionPanelOptions = {
      onToggle,
      createBox: (_renderer: RenderContext, handler: () => void): PanelBox => {
        harness.handler.current = handler;
        return { add: (_child: unknown): void => {} };
      },
      createText: (_renderer: RenderContext): PanelText => {
        harness.text = { content: "" };
        return harness.text;
      },
    };
    harness.panel = createSessionPanel(renderer, options);
    return harness.panel;
  };

  const newHarness = (): Harness => ({
    panel: {} as ReturnType<typeof createSessionPanel>,
    text: { content: "" },
    handler: { current: null },
  });

  test("creates one box holding one empty text node", () => {
    const harness = newHarness();
    const panel = panelWith(() => {}, harness);
    expect(panel.nodes).toHaveLength(1);
    expect(harness.text.content).toBe("");
  });

  test("update joins rows into the single node", () => {
    const harness = newHarness();
    const panel = panelWith(() => {}, harness);
    panel.update(["a", "b"]);
    expect(harness.text.content).toBe("a\nb");
    panel.update(["Session Timestamp ▸"]);
    expect(harness.text.content).toBe("Session Timestamp ▸");
    panel.update([]);
    expect(harness.text.content).toBe("");
  });

  test("repeated update keeps the same node", () => {
    const panel = panelWith();
    const first = panel.nodes[0];
    panel.update(["x"]);
    panel.update(["y"]);
    expect(panel.nodes).toEqual([first]);
    expect(panel.nodes).toHaveLength(1);
  });

  test("the box mouse handler calls onToggle", () => {
    let toggles = 0;
    const harness = newHarness();
    panelWith(() => {
      toggles += 1;
    }, harness);
    expect(harness.handler.current).not.toBeNull();
    harness.handler.current?.();
    expect(toggles).toBe(1);
  });

  test("a throwing content setter cannot escape update", () => {
    const harness = newHarness();
    const panel = panelWith(() => {}, harness);
    Object.defineProperty(harness.text, "content", {
      get: () => "",
      set: () => {
        throw new Error("boom");
      },
    });
    expect(() => panel.update(["a", "b"])).not.toThrow();
  });
});
