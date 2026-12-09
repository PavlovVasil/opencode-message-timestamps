import type { Plugin } from "@opencode/plugin/tui";
import { createAdapter } from "./adapter.js";
import type { Adapter, RenderNode, TimelineMessage } from "./adapter.js";
import { validateConfig } from "./config.js";

type Context = Plugin.Context;

const FRAME_CALLBACK_KEY = Symbol.for("message-timestamps.frame-callback");

function claimFrameCallback(): boolean {
  const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(globalThis, FRAME_CALLBACK_KEY);
  if (descriptor !== undefined && descriptor.value === true) {
    return false;
  }
  try {
    Object.defineProperty(globalThis, FRAME_CALLBACK_KEY, {
      value: true,
      configurable: true,
      enumerable: false,
      writable: true,
    });
  } catch {
    // A hostile slot must not block the first registration.
  }
  return true;
}

function releaseFrameCallbackClaim(): void {
  Reflect.deleteProperty(globalThis, FRAME_CALLBACK_KEY);
}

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
    if (!claimFrameCallback()) {
      return () => {};
    }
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
      const [stamps, setStamps] = context.storage.store("message-timestamps", {
        initial: { enabled: true },
      });
      adapter = createAdapter({
        getConfig: () => ({ ...config, enabled: config.enabled && stamps.enabled !== false }),
        onError: () => notify(),
      });
      adapter.setEnabled(stamps.enabled !== false);

      if (typeof context.keymap?.layer === "function") {
        context.keymap.layer(() => ({
          mode: "global",
          commands: [
            {
              id: "message-timestamps.toggle",
              title: "Toggle message timestamps",
              group: "System",
              palette: true,
              slash: { name: "timestamp", arguments: true },
              run: async () => {
                const next = stamps.enabled === false;
                await setStamps((draft) => {
                  draft.enabled = next;
                });
                adapter?.setEnabled(next);
                adapter?.clearStamps(next);
                try {
                  context.renderer.requestRender();
                } catch {
                  // renderer may already be torn down
                }
                try {
                  context.ui.toast.show({ message: next ? "Timestamps on" : "Timestamps off", variant: "info" });
                } catch {
                  // toasts are best-effort
                }
              },
            },
          ],
        }));
      }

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
      releaseFrameCallbackClaim();
      notify();
      return () => {};
    }
  },
} satisfies Plugin.Definition;

export default plugin;
