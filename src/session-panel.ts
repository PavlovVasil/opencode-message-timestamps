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

const cache: TextRenderable[] = [];

export function buildSessionPanel(renderer: RenderContext, rows: readonly string[]): unknown[] {
  if (rows.length === 0) {
    for (const node of cache) {
      node.content = "";
    }
    return [];
  }
  try {
    for (let index = 0; index < rows.length; index += 1) {
      const existing = cache[index];
      if (existing === undefined) {
        cache.push(new TextRenderable(renderer, { content: rows[index] }));
      } else {
        existing.content = rows[index];
      }
    }
    for (let index = rows.length; index < cache.length; index += 1) {
      cache[index].content = "";
    }
    return cache.slice(0, rows.length);
  } catch {
    return [];
  }
}
