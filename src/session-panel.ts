import { TextRenderable } from "@opentui/core";
import type { RenderContext } from "@opentui/core";
import type { Config } from "./config.js";
import { formatElapsed } from "./session-summary.js";
import type { SessionSummary } from "./session-summary.js";

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function sessionPanelRows(summary: SessionSummary | null, config: Config, now: number): string[] {
  if (summary === null || !config.showSessionPanel) {
    return [];
  }
  const age = formatElapsed(Math.max(0, now - summary.lastActivityAt));
  return [
    "Session",
    `Started  ${clock(summary.startedAt)}`,
    `Last     ${clock(summary.lastActivityAt)} (${age} ago)`,
    `Duration ${formatElapsed(summary.elapsedMs)}`,
  ];
}

export type PanelText = { content: string };

export type SessionPanel = { readonly nodes: unknown[]; update(rows: readonly string[]): void };

const PANEL_LINES = 4;

const defaultCreateText = (renderer: RenderContext, content: string): PanelText =>
  new TextRenderable(renderer, { content }) as unknown as PanelText;

export function createSessionPanel(
  renderer: RenderContext,
  createText: (renderer: RenderContext, content: string) => PanelText = defaultCreateText,
): SessionPanel {
  const nodes: PanelText[] = [];
  try {
    for (let index = 0; index < PANEL_LINES; index += 1) {
      nodes.push(createText(renderer, ""));
    }
  } catch {
    // a broken renderer must not break registration
  }
  return {
    nodes: nodes as unknown[],
    update(rows: readonly string[]): void {
      try {
        for (let index = 0; index < nodes.length; index += 1) {
          const next = index < rows.length ? rows[index] : "";
          if (nodes[index].content !== next) {
            nodes[index].content = next;
          }
        }
      } catch {
        // a hostile node must not break the frame
      }
    },
  };
}
