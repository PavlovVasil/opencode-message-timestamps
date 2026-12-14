import { BoxRenderable, TextRenderable } from "@opentui/core";
import { formatElapsed } from "./session-summary.js";
import { formatClock } from "./timestamps.js";
const TITLE = "Session Timestamp";
export function sessionPanelRows(summary, config, now, zone = {}) {
    if (summary === null || !config.showSessionPanel) {
        return [];
    }
    const header = config.panelCollapsed ? `▸ ${TITLE}` : `▾ ${TITLE}`;
    if (config.panelCollapsed) {
        return [header];
    }
    const age = formatElapsed(Math.max(0, now - summary.lastActivityAt));
    const detail = (label, value) => `• ${label.padEnd(10)}${value}`;
    return [
        header,
        detail("Started", formatClock(summary.startedAt, config.hourFormat, false, zone)),
        detail("Last", `${formatClock(summary.lastActivityAt, config.hourFormat, false, zone)} (${age} ago)`),
        detail("Duration", formatElapsed(summary.elapsedMs)),
    ];
}
const defaultCreateBox = (renderer, onMouseDown) => new BoxRenderable(renderer, { flexDirection: "column", gap: 0, onMouseDown });
const defaultCreateText = (renderer) => new TextRenderable(renderer, { content: "" });
function setContent(node, content) {
    if (node.content !== content) {
        node.content = content;
    }
}
export function createSessionPanel(renderer, options) {
    const onMouseDown = () => options.onToggle();
    let box = null;
    let header = null;
    let details = null;
    let attached = false;
    try {
        box = (options.createBox ?? defaultCreateBox)(renderer, onMouseDown);
        header = (options.createText ?? defaultCreateText)(renderer);
        details = (options.createText ?? defaultCreateText)(renderer);
        box.add?.(header);
        box.add?.(details);
        attached = true;
    }
    catch {
        // a broken renderer must not break registration
    }
    return {
        nodes: box === null ? [] : [box],
        update(rows) {
            if (box === null || header === null || details === null) {
                return;
            }
            try {
                setContent(header, rows[0] ?? "");
                const detail = rows.slice(1).join("\n");
                setContent(details, detail);
                if (detail === "" && attached) {
                    box.remove?.(details);
                    attached = false;
                }
                else if (detail !== "" && !attached) {
                    box.add?.(details);
                    attached = true;
                }
            }
            catch {
                // a hostile node must not break the frame
            }
        },
    };
}
