import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { createAdapter } from "./adapter.js";
import { notifyApiListeners, publishApi } from "./api.js";
import { validateConfig } from "./config.js";
import { createSessionPanel, sessionPanelRows } from "./session-panel.js";
import { loadSettingsFile, resolveSettingsPath, saveSettingsFile } from "./settings-file.js";
import { openSettingsDialog, toggleSetting } from "./settings-dialog.js";
export { openSettingsDialog } from "./settings-dialog.js";
import { summarizeSession } from "./session-summary.js";
const FRAME_CALLBACK_KEY = Symbol.for("message-timestamps.frame-callback");
function frameCallbackRegistry() {
    try {
        const descriptor = Object.getOwnPropertyDescriptor(globalThis, FRAME_CALLBACK_KEY);
        const candidate = descriptor?.value;
        if (candidate instanceof WeakSet) {
            return candidate;
        }
    }
    catch {
        // fall through to a fresh registry
    }
    const registry = new WeakSet();
    try {
        Object.defineProperty(globalThis, FRAME_CALLBACK_KEY, {
            value: registry,
            configurable: true,
            enumerable: false,
            writable: true,
        });
    }
    catch {
        // a hostile slot must not block registration
    }
    return registry;
}
function claimFrameCallback(registry, renderer) {
    if (registry.has(renderer)) {
        return false;
    }
    try {
        registry.add(renderer);
    }
    catch {
        // a hostile registry must not block first registration
    }
    return true;
}
function releaseFrameCallback(registry, renderer) {
    try {
        registry.delete(renderer);
    }
    catch {
        // a hostile registry must not break cleanup
    }
}
function sessionIDFromRoute(route) {
    if (typeof route !== "object" || route === null) {
        return null;
    }
    const candidate = route.sessionID;
    return typeof candidate === "string" && candidate.length > 0 ? candidate : null;
}
function timelineTime(value) {
    const time = {};
    if (typeof value !== "object" || value === null) {
        return time;
    }
    const record = value;
    if (typeof record.created === "number") {
        time.created = record.created;
    }
    if (typeof record.completed === "number") {
        time.completed = record.completed;
    }
    return time;
}
// Host message entries expose either "role" or "type"; keep only user/assistant turns.
function toTimeline(messages) {
    const result = [];
    for (const message of messages) {
        if (typeof message !== "object" || message === null) {
            continue;
        }
        const record = message;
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
    setup(context) {
        const registry = frameCallbackRegistry();
        const rendererValue = context.renderer;
        const rendererKey = typeof rendererValue === "object" && rendererValue !== null ? rendererValue : null;
        const claimed = rendererKey !== null ? claimFrameCallback(registry, rendererKey) : false;
        let notified = false;
        const notify = () => {
            if (notified) {
                return;
            }
            notified = true;
            try {
                context.ui.toast.show({
                    message: "Message timestamps failed; timestamps are disabled for this session.",
                    variant: "warning",
                });
            }
            catch {
                // toasts are best-effort
            }
        };
        const rootNode = () => context.renderer.root;
        const detach = (callback) => {
            try {
                context.renderer.removeFrameCallback(callback);
            }
            catch {
                // renderer may already be torn down
            }
        };
        let adapter = null;
        let onFrame = null;
        let lastSummary = null;
        let panel = null;
        let releaseSlot = null;
        let unpublishApi = null;
        const now = () => Date.now();
        try {
            const settingsPath = context.settingsPath ??
                resolveSettingsPath(process.env, process.platform, homedir());
            let config = existsSync(settingsPath)
                ? loadSettingsFile(settingsPath)
                : validateConfig((context.options ?? undefined));
            const getConfig = () => config;
            const persist = (next) => saveSettingsFile(settingsPath, next);
            const applyConfig = (next) => {
                Object.assign(config, next);
                adapter?.setEnabled(config.enabled);
                adapter?.clearStamps(config.enabled);
                try {
                    context.renderer.requestRender();
                }
                catch {
                    // renderer may already be torn down
                }
                notifyApiListeners();
            };
            adapter = createAdapter({
                getConfig,
                now,
                onError: () => notify(),
            });
            adapter.setEnabled(config.enabled);
            unpublishApi = publishApi(getConfig);
            if (typeof context.keymap?.layer === "function") {
                context.keymap.layer(() => ({
                    mode: "global",
                    commands: [
                        {
                            id: "message-timestamps.toggle",
                            title: "Toggle message timestamps",
                            group: "System",
                            palette: true,
                            slash: { name: "timestamp" },
                            run: async () => {
                                try {
                                    const next = toggleSetting(config, "enabled");
                                    if (persist(next) === null) {
                                        notify();
                                        return;
                                    }
                                    applyConfig(next);
                                    try {
                                        context.ui.toast.show({ message: next.enabled ? "Timestamps on" : "Timestamps off", variant: "info" });
                                    }
                                    catch {
                                        // toasts are best-effort
                                    }
                                }
                                catch {
                                    notify();
                                }
                            },
                        },
                        {
                            id: "message-timestamps.settings",
                            title: "Message timestamp settings",
                            group: "System",
                            palette: true,
                            slash: { name: "timestamp-settings" },
                            run: async () => {
                                await openSettingsDialog(context.ui.dialog, getConfig, applyConfig, persist, notify);
                            },
                        },
                    ],
                }));
            }
            try {
                panel = createSessionPanel(context.renderer, {
                    onToggle: () => {
                        config.panelCollapsed = !config.panelCollapsed;
                        if (persist(config) === null) {
                            config.panelCollapsed = !config.panelCollapsed;
                            notify();
                            return;
                        }
                        try {
                            context.renderer.requestRender();
                        }
                        catch {
                            // renderer may already be torn down
                        }
                    },
                });
                releaseSlot = context.ui.slot({
                    append: "sidebar.content",
                    render: () => panel?.nodes,
                });
            }
            catch {
                notify();
            }
            if (claimed && rendererKey !== null && typeof context.renderer.setFrameCallback === "function") {
                onFrame = async () => {
                    try {
                        const sessionID = sessionIDFromRoute(context.ui.router.current());
                        if (sessionID === null) {
                            return;
                        }
                        const timeline = toTimeline(context.data.session.message.list(sessionID));
                        lastSummary = summarizeSession(timeline, now());
                        panel?.update(sessionPanelRows(lastSummary, config, now()));
                        adapter?.update(sessionID, rootNode(), timeline);
                    }
                    catch {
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
                unpublishApi?.();
                unpublishApi = null;
            };
        }
        catch {
            releaseSlot?.();
            releaseSlot = null;
            if (onFrame !== null) {
                detach(onFrame);
            }
            if (rendererKey !== null) {
                releaseFrameCallback(registry, rendererKey);
            }
            adapter?.dispose();
            unpublishApi?.();
            unpublishApi = null;
            notify();
            return () => { };
        }
    },
};
export default plugin;
