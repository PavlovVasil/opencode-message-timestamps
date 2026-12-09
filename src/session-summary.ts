import type { TimelineMessage } from "./adapter.js";

export type SessionSummary = {
  startedAt: number;
  lastActivityAt: number;
  elapsedMs: number;
};

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

function finite(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function summarizeSession(messages: readonly TimelineMessage[], _now: number): SessionSummary | null {
  let startedAt: number | null = null;
  let lastActivityAt: number | null = null;
  for (const message of messages) {
    const created = finite(message.time?.created);
    const completed = finite(message.time?.completed);
    if (created !== null && (startedAt === null || created < startedAt)) {
      startedAt = created;
    }
    for (const stamp of [created, completed]) {
      if (stamp !== null && (lastActivityAt === null || stamp > lastActivityAt)) {
        lastActivityAt = stamp;
      }
    }
  }
  if (startedAt === null || lastActivityAt === null) {
    return null;
  }
  return { startedAt, lastActivityAt, elapsedMs: Math.max(0, lastActivityAt - startedAt) };
}

export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < MINUTE) {
    return "<1m";
  }
  const minutes = Math.floor(ms / MINUTE);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(ms / HOUR);
  if (hours < 24) {
    return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  }
  const days = Math.floor(ms / DAY);
  return `${days}d ${hours % 24}h`;
}
