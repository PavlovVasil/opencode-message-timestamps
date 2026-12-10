import { describe, expect, mock, test } from "bun:test";
import type { RenderContext } from "@opentui/core";

type BoxOptions = { flexDirection: string; gap: number; onMouseDown: () => void };

const boxes: BoxOptions[] = [];

mock.module("@opentui/core", () => ({
  BoxRenderable: class {
    constructor(_renderer: unknown, options: BoxOptions) {
      boxes.push(options);
    }
    add(_child: unknown): void {}
    remove(_child: unknown): void {}
  },
  TextRenderable: class {
    content: string;
    constructor(_renderer: unknown, options: { content?: string }) {
      this.content = options.content ?? "";
    }
  },
}));

import { DEFAULT_CONFIG } from "../src/config.js";
import { createSessionPanel, sessionPanelRows } from "../src/session-panel.js";
import type { PanelBox, PanelText, SessionPanelOptions } from "../src/session-panel.js";
import { formatClock } from "../src/timestamps.js";

const localTime = (ms: number): string => formatClock(ms, "locale", false);

describe("sessionPanelRows", () => {
  const summary = { startedAt: 1_700_000_000_000, lastActivityAt: 1_700_000_000_000 + 44 * 60_000, elapsedMs: 44 * 60_000 };
  const now = 1_700_000_000_000 + 46 * 60_000;

  test("renders nothing without a summary", () => {
    expect(sessionPanelRows(null, DEFAULT_CONFIG, now)).toEqual([]);
  });

  test("renders nothing when the panel is disabled", () => {
    expect(sessionPanelRows(summary, { ...DEFAULT_CONFIG, showSessionPanel: false }, now)).toEqual([]);
  });

  test("renders an expanded header with the icon first plus aligned bulleted details", () => {
    const rows = sessionPanelRows(summary, DEFAULT_CONFIG, now);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toBe("▾ Session Timestamp");
    expect(rows[1]).toBe(`• Started   ${localTime(summary.startedAt)}`);
    expect(rows[2]).toBe(`• Last      ${localTime(summary.lastActivityAt)} (2m ago)`);
    expect(rows[3]).toBe("• Duration  44m");
  });

  test("renders only the collapsed header while collapsed", () => {
    const rows = sessionPanelRows(summary, { ...DEFAULT_CONFIG, panelCollapsed: true }, now);
    expect(rows).toEqual(["▸ Session Timestamp"]);
  });

  test("never shows a negative age when now is before the last activity", () => {
    const rows = sessionPanelRows(summary, DEFAULT_CONFIG, summary.lastActivityAt - 60_000);
    expect(rows[2]).toContain("(<1m ago)");
  });

  test("the 12-hour clock renders the panel times", () => {
    const started = Date.UTC(2026, 5, 15, 6, 30);
    const twelveHour = { startedAt: started, lastActivityAt: started, elapsedMs: 60_000 };
    const rows = sessionPanelRows(
      twelveHour,
      { ...DEFAULT_CONFIG, hourFormat: "12" },
      started + 60_000,
      { locale: "en-US", timeZone: "Europe/Bucharest" },
    );
    expect(rows[1]).toBe("• Started   9:30 AM");
    expect(rows[2]).toBe("• Last      9:30 AM (1m ago)");
  });
});

type FakeBox = PanelBox & { children: unknown[]; removed: unknown[] };

const fakeBox = (): FakeBox => {
  const children: unknown[] = [];
  const removed: unknown[] = [];
  return {
    children,
    removed,
    add: (child: unknown): void => {
      children.push(child);
    },
    remove: (child: unknown): void => {
      const at = children.indexOf(child);
      if (at >= 0) {
        children.splice(at, 1);
      }
      removed.push(child);
    },
  };
};

type Harness = {
  box: FakeBox;
  texts: PanelText[];
  handler: { current: (() => void) | null };
};

const newHarness = (): Harness => ({ box: fakeBox(), texts: [], handler: { current: null } });

const panelWith = (onToggle: () => void = () => {}, harness: Harness = newHarness()): ReturnType<typeof createSessionPanel> => {
  const options: SessionPanelOptions = {
    onToggle,
    createBox: (_renderer: RenderContext, handler: () => void): PanelBox => {
      harness.handler.current = handler;
      return harness.box;
    },
    createText: (_renderer: RenderContext): PanelText => {
      const text: PanelText = { content: "" };
      harness.texts.push(text);
      return text;
    },
  };
  return createSessionPanel({} as RenderContext, options);
};

describe("createSessionPanel", () => {
  test("builds one box holding a header text and a details text", () => {
    const harness = newHarness();
    const panel = panelWith(() => {}, harness);
    expect(panel.nodes).toHaveLength(1);
    expect(harness.texts).toHaveLength(2);
    expect(harness.texts[0]?.content).toBe("");
    expect(harness.texts[1]?.content).toBe("");
    expect(harness.box.children).toEqual([harness.texts[0], harness.texts[1]]);
  });

  test("the default box is a gap 0 column with the toggle handler", () => {
    const panel = createSessionPanel({} as RenderContext, { onToggle: () => {} });
    const options = boxes[0];
    expect(options?.gap).toBe(0);
    expect(options?.flexDirection).toBe("column");
    expect(typeof options?.onMouseDown).toBe("function");
    expect(panel.nodes).toHaveLength(1);
  });

  test("update splits the header from the bulleted detail rows", () => {
    const harness = newHarness();
    const panel = panelWith(() => {}, harness);
    panel.update(["▾ Session Timestamp", "• Started  10:00", "• Duration 44m"]);
    expect(harness.texts[0]?.content).toBe("▾ Session Timestamp");
    expect(harness.texts[1]?.content).toBe("• Started  10:00\n• Duration 44m");
  });

  test("collapsing blanks and detaches the details text, expanding re-attaches it", () => {
    const harness = newHarness();
    const panel = panelWith(() => {}, harness);
    const details = harness.texts[1];
    panel.update(["▾ Session Timestamp", "• Started  10:00"]);
    expect(harness.box.children).toHaveLength(2);
    panel.update(["▸ Session Timestamp"]);
    expect(harness.texts[0]?.content).toBe("▸ Session Timestamp");
    expect(details?.content).toBe("");
    expect(harness.box.children).toEqual([harness.texts[0]]);
    expect(harness.box.removed).toEqual([details]);
    panel.update(["▸ Session Timestamp"]);
    expect(harness.box.removed).toHaveLength(1);
    panel.update(["▾ Session Timestamp", "• Last     10:01 (1m ago)"]);
    expect(details?.content).toBe("• Last     10:01 (1m ago)");
    expect(harness.box.children).toEqual([harness.texts[0], details]);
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
    Object.defineProperty(harness.texts[0] as PanelText, "content", {
      get: () => "",
      set: () => {
        throw new Error("boom");
      },
    });
    expect(() => panel.update(["▾ Session Timestamp", "• Started  10:00"])).not.toThrow();
  });
});
