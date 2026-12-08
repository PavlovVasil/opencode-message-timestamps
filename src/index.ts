import { Plugin } from "@opencode/plugin/tui";
import { TextNodeRenderable } from "@opentui/core";
import { createAdapter } from "./adapter";
import type { Adapter, RenderNode, TimelineMessage } from "./adapter";
import { CONFIG_KEY, validateConfig } from "./config";

function sessionIDFromRoute(route: unknown): string | null {
  if (typeof route !== "object" || route === null) {
    return null;
  }
  const candidate = (route as Record<string, unknown>).sessionID;
  return typeof candidate === "string" && candidate.length > 0 ? candidate : null;
}

function mutedColor(theme: unknown): string {
  if (typeof theme !== "object" || theme === null) {
    return "";
  }
  const text = (theme as Record<string, unknown>).text;
  if (typeof text !== "object" || text === null) {
    return "";
  }
  const muted = (text as Record<string, unknown>).muted;
  return typeof muted === "string" ? muted : "";
}

function timelineTime(value: unknown): { created?: number; completed?: number } {
  const time: { created?: number; completed?: number } = {};
  if (typeof value !== "object" || value === null) {
    return time;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.created === "number") {
    time.created = record.created;
  }
  if (typeof record.completed === "number") {
    time.completed = record.completed;
  }
  return time;
}

// Host message entries expose either "role" or "type"; keep only user/assistant turns.
function toTimeline(messages: readonly unknown[]): TimelineMessage[] {
  const result: TimelineMessage[] = [];
  for (const message of messages) {
    if (typeof message !== "object" || message === null) {
      continue;
    }
    const record = message as Record<string, unknown>;
    const id = record.id;
    const role = record.role ?? record.type;
    if (typeof id !== "string" || (role !== "user" && role !== "assistant")) {
      continue;
    }
    result.push({ id, role, time: timelineTime(record.time) });
  }
  return result;
}

export default Plugin.define({
  id: "message-timestamps.tui",
  setup(context) {
    let notified = false;
    const notify = (): void => {
      if (notified) {
        return;
      }
      notified = true;
      try {
        context.ui.toast.show({
          message: "Message timestamps failed; timestamps are disabled for this session.",
          variant: "warning",
        });
      } catch {
        // toasts are best-effort
      }
    };

    const rootNode = (): RenderNode => context.renderer.root as unknown as RenderNode;
    const detach = (callback: () => Promise<void>): void => {
      try {
        context.renderer.removeFrameCallback(callback);
      } catch {
        // renderer may already be torn down
      }
    };

    let adapter: Adapter | null = null;
    let onFrame: (() => Promise<void>) | null = null;

    try {
      const config = validateConfig((context.options as Readonly<Record<string, unknown>>)[CONFIG_KEY]);
      adapter = createAdapter({
        createNode: (id, text, color) => {
          const node = new TextNodeRenderable({ id, fg: color });
          node.add(text);
          return node as unknown as RenderNode;
        },
        getColor: () => mutedColor(context.theme),
        getConfig: () => config,
        onError: () => notify(),
      });

      onFrame = async (): Promise<void> => {
        try {
          const sessionID = sessionIDFromRoute(context.ui.router.current());
          if (sessionID === null) {
            return;
          }
          adapter?.update(rootNode(), toTimeline(context.data.session.message.list(sessionID)));
        } catch {
          notify();
        }
      };

      context.renderer.setFrameCallback(onFrame);
      context.renderer.requestRender();

      const registered = onFrame;
      return () => {
        detach(registered);
        adapter?.dispose();
      };
    } catch {
      if (onFrame !== null) {
        detach(onFrame);
      }
      adapter?.dispose();
      notify();
      return () => {};
    }
  },
});
