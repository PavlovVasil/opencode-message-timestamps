import { createAdapter } from "./adapter";
import type { Adapter, RenderNode, TimelineMessage } from "./adapter";
import { validateConfig } from "./config";

type ToastInput = {
  title?: string;
  message: string;
  variant?: "info" | "success" | "warning" | "error";
  duration?: number;
  sessionID?: string;
};

type Context = {
  options?: unknown;
  renderer: {
    root: unknown;
    setFrameCallback(cb: (dt: number) => Promise<void> | void): void;
    removeFrameCallback(cb: (dt: number) => Promise<void> | void): void;
    requestRender(): void;
  };
  ui: {
    toast: { show(input: ToastInput): void };
    router: { current(): unknown };
  };
  data: { session: { message: { list(sessionID: string): readonly unknown[] } } };
};

type PluginDefinition = {
  readonly id: string;
  readonly setup: (context: Context) => (() => void) | void;
};

function sessionIDFromRoute(route: unknown): string | null {
  if (typeof route !== "object" || route === null) {
    return null;
  }
  const candidate = (route as Record<string, unknown>).sessionID;
  return typeof candidate === "string" && candidate.length > 0 ? candidate : null;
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

const plugin = {
  id: "message-timestamps.tui",
  setup(context: Context) {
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
      const config = validateConfig((context.options ?? undefined) as unknown);
      adapter = createAdapter({
        getConfig: () => config,
        onError: () => notify(),
      });

      onFrame = async (): Promise<void> => {
        try {
          const sessionID = sessionIDFromRoute(context.ui.router.current());
          if (sessionID === null) {
            return;
          }
          adapter?.update(sessionID, rootNode(), toTimeline(context.data.session.message.list(sessionID)));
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
} satisfies PluginDefinition;

export default plugin;
