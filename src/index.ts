import type { Plugin } from "@opencode/plugin/tui";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { createAdapter } from "./adapter.js";
import type { Adapter, RenderNode, TimelineMessage } from "./adapter.js";
import { validateConfig } from "./config.js";
import type { Config } from "./config.js";
import { createSessionPanel, sessionPanelRows } from "./session-panel.js";
import { loadSettingsFile, resolveSettingsPath, saveSettingsFile } from "./settings-file.js";
import { summarizeSession } from "./session-summary.js";
import type { SessionSummary } from "./session-summary.js";

type Context = Plugin.Context;
type SlotClaim = Parameters<Context["ui"]["slot"]>[0];
type SlotElement = ReturnType<SlotClaim["render"]>;

const FRAME_CALLBACK_KEY = Symbol.for("message-timestamps.frame-callback");

function frameCallbackRegistry(): WeakSet<object> {
  try {
    const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(globalThis, FRAME_CALLBACK_KEY);
    const candidate: unknown = descriptor?.value;
    if (candidate instanceof WeakSet) {
      return candidate as WeakSet<object>;
    }
  } catch {
    // fall through to a fresh registry
  }
  const registry: WeakSet<object> = new WeakSet<object>();
  try {
    Object.defineProperty(globalThis, FRAME_CALLBACK_KEY, {
      value: registry,
      configurable: true,
      enumerable: false,
      writable: true,
    });
  } catch {
    // a hostile slot must not block registration
  }
  return registry;
}

function claimFrameCallback(registry: WeakSet<object>, renderer: object): boolean {
  if (registry.has(renderer)) {
    return false;
  }
  try {
    registry.add(renderer);
  } catch {
    // a hostile registry must not block first registration
  }
  return true;
}

function releaseFrameCallback(registry: WeakSet<object>, renderer: object): void {
  try {
    registry.delete(renderer);
  } catch {
    // a hostile registry must not break cleanup
  }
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
    const registry = frameCallbackRegistry();
    const rendererValue: unknown = context.renderer;
    const rendererKey: object | null =
      typeof rendererValue === "object" && rendererValue !== null ? rendererValue : null;
    const claimed = rendererKey !== null ? claimFrameCallback(registry, rendererKey) : false;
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
    let lastSummary: SessionSummary | null = null;
    let panel: ReturnType<typeof createSessionPanel> | null = null;
    let releaseSlot: (() => void) | null = null;
    const now = (): number => Date.now();

    try {
      const settingsPath =
        (context as Context & { settingsPath?: string }).settingsPath ??
        resolveSettingsPath(process.env, process.platform, homedir());
      let config: Config = existsSync(settingsPath)
        ? loadSettingsFile(settingsPath)
        : validateConfig((context.options ?? undefined) as unknown);
      const [stamps, setStamps] = context.storage.store("message-timestamps", {
        initial: { enabled: true },
      });
      const getConfig = (): Config => ({ ...config, enabled: config.enabled && stamps.enabled !== false });
      adapter = createAdapter({
        getConfig,
        now,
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

      try {
        panel = createSessionPanel(context.renderer, {
          onToggle: () => {
            config.panelCollapsed = !config.panelCollapsed;
            if (saveSettingsFile(settingsPath, config) === null) {
              config.panelCollapsed = !config.panelCollapsed;
              notify();
              return;
            }
            try {
              context.renderer.requestRender();
            } catch {
              // renderer may already be torn down
            }
          },
        });
        releaseSlot = context.ui.slot({
          append: "sidebar.content",
          render: (): SlotElement => panel?.nodes as unknown as SlotElement,
        });
      } catch {
        notify();
      }

      if (claimed && rendererKey !== null && typeof context.renderer.setFrameCallback === "function") {
        onFrame = async (): Promise<void> => {
          try {
            const sessionID = sessionIDFromRoute(context.ui.router.current());
            if (sessionID === null) {
              return;
            }
            const timeline = toTimeline(context.data.session.message.list(sessionID));
            lastSummary = summarizeSession(timeline, now());
            panel?.update(sessionPanelRows(lastSummary, config, now()));
            adapter?.update(sessionID, rootNode(), timeline);
          } catch {
            notify();
          }
        };
        context.renderer.setFrameCallback(onFrame);
        if (typeof context.renderer.requestRender === "function") {
          context.renderer.requestRender();
        }
      }

      const registered = onFrame;
      return () => {
        releaseSlot?.();
        releaseSlot = null;
        if (registered !== null) {
          detach(registered);
        }
        if (rendererKey !== null) {
          releaseFrameCallback(registry, rendererKey);
        }
        adapter?.dispose();
      };
    } catch {
      releaseSlot?.();
      releaseSlot = null;
      if (onFrame !== null) {
        detach(onFrame);
      }
      if (rendererKey !== null) {
        releaseFrameCallback(registry, rendererKey);
      }
      adapter?.dispose();
      notify();
      return () => {};
    }
  },
} satisfies Plugin.Definition;

export default plugin;
