import { BoxRenderable, TextRenderable } from "@opentui/core";
import type { RenderContext } from "@opentui/core";
import type { Config } from "./config.js";
import { formatElapsed } from "./session-summary.js";
import type { SessionSummary } from "./session-summary.js";

const TITLE = "Session Timestamp";

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function sessionPanelRows(summary: SessionSummary | null, config: Config, now: number): string[] {
  if (summary === null || !config.showSessionPanel) {
    return [];
  }
  const header = config.panelCollapsed ? `${TITLE} ▸` : `${TITLE} ▾`;
  if (config.panelCollapsed) {
    return [header];
  }
  const age = formatElapsed(Math.max(0, now - summary.lastActivityAt));
  return [
    header,
    `Started  ${clock(summary.startedAt)}`,
    `Last     ${clock(summary.lastActivityAt)} (${age} ago)`,
    `Duration ${formatElapsed(summary.elapsedMs)}`,
  ];
}

export type PanelText = { content: string };

export type PanelBox = { add?(child: unknown): void };

export type SessionPanel = { readonly nodes: unknown[]; update(rows: readonly string[]): void };

export type SessionPanelOptions = {
  onToggle: () => void;
  createBox?: (renderer: RenderContext, onMouseDown: () => void) => PanelBox;
  createText?: (renderer: RenderContext) => PanelText;
};

const defaultCreateBox = (renderer: RenderContext, onMouseDown: () => void): PanelBox =>
  new BoxRenderable(renderer, { flexDirection: "column", gap: 0, onMouseDown }) as unknown as PanelBox;

const defaultCreateText = (renderer: RenderContext): PanelText =>
  new TextRenderable(renderer, { content: "" }) as unknown as PanelText;

export function createSessionPanel(renderer: RenderContext, options: SessionPanelOptions): SessionPanel {
  const onMouseDown = (): void => options.onToggle();
  let box: PanelBox | null = null;
  let text: PanelText | null = null;
  try {
    box = (options.createBox ?? defaultCreateBox)(renderer, onMouseDown);
    text = (options.createText ?? defaultCreateText)(renderer);
    box.add?.(text);
  } catch {
    // a broken renderer must not break registration
  }
  return {
    nodes: box === null ? [] : [box as unknown],
    update(rows: readonly string[]): void {
      if (text === null) {
        return;
      }
      try {
        const content = rows.length === 0 ? "" : rows.join("\n");
        if (text.content !== content) {
          text.content = content;
        }
      } catch {
        // a hostile node must not break the frame
      }
    },
  };
}
