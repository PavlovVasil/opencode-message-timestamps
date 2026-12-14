import { RGBA, StyledText } from "@opentui/core";
import { isEnabled } from "./config.js";
import { formatTimestamp } from "./timestamps.js";
const SEPARATOR = " · ";
const USER_SUFFIX = "\n";
const STAMP_KEY = Symbol.for("message-timestamps.stamps");
function createStampStore() {
    return {
        stamped: new Set(),
        texts: new Map(),
        signature: null,
        enabled: true,
        inserted: [],
        userStamped: new WeakSet(),
        footerStamped: new WeakSet(),
    };
}
function ownDataValue(target, key) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    return descriptor !== undefined && "value" in descriptor
        ? { ok: true, value: descriptor.value }
        : { ok: false, value: undefined };
}
// Only a plain own-property store with genuine data fields is safe to share.
function isWellFormedStore(value) {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    const stamped = ownDataValue(value, "stamped");
    const texts = ownDataValue(value, "texts");
    const signature = ownDataValue(value, "signature");
    const enabled = ownDataValue(value, "enabled");
    const inserted = ownDataValue(value, "inserted");
    const userStamped = ownDataValue(value, "userStamped");
    const footerStamped = ownDataValue(value, "footerStamped");
    return (stamped.ok &&
        stamped.value instanceof Set &&
        texts.ok &&
        texts.value instanceof Map &&
        signature.ok &&
        (typeof signature.value === "string" || signature.value === null) &&
        enabled.ok &&
        typeof enabled.value === "boolean" &&
        inserted.ok &&
        Array.isArray(inserted.value) &&
        userStamped.ok &&
        userStamped.value instanceof WeakSet &&
        footerStamped.ok &&
        footerStamped.value instanceof WeakSet);
}
function getStampStore() {
    try {
        const descriptor = Object.getOwnPropertyDescriptor(globalThis, STAMP_KEY);
        const candidate = descriptor !== undefined && "value" in descriptor ? descriptor.value : undefined;
        if (isWellFormedStore(candidate)) {
            return candidate;
        }
    }
    catch {
        // A hostile or proxied slot falls through to a fresh store.
    }
    const created = createStampStore();
    try {
        Object.defineProperty(globalThis, STAMP_KEY, {
            value: created,
            configurable: true,
            enumerable: false,
            writable: true,
        });
    }
    catch {
        // A non-replaceable slot cannot be fixed; use the private store instead.
    }
    return created;
}
export function resetStampStore() {
    Reflect.deleteProperty(globalThis, STAMP_KEY);
}
// Host text nodes accept strings or branded StyledText; the brand symbol is global.
function stampValue(text, fg) {
    try {
        const chunks = [{ __isChunk: true, text, ...(fg ? { fg } : {}) }];
        return new StyledText(chunks);
    }
    catch {
        return text;
    }
}
export function stampColor(node) {
    try {
        const record = typeof node === "object" && node !== null ? node : null;
        const fg = record === null ? undefined : record.fg;
        if (typeof fg === "object" && fg !== null) {
            const colour = fg;
            const { r, g, b, a } = colour;
            if (typeof r === "number" && typeof g === "number" && typeof b === "number" && typeof a === "number") {
                const prototype = Object.getPrototypeOf(fg);
                const ctor = prototype === null ? undefined : prototype.constructor;
                if (typeof ctor === "function") {
                    return new ctor(r * 0.85, g * 0.85, b * 0.85, a);
                }
            }
        }
    }
    catch {
        // diagnostics are best-effort
    }
    try {
        return RGBA.fromInts(150, 150, 150, 255);
    }
    catch {
        return { r: 150, g: 150, b: 150, a: 255 };
    }
}
function appendStamp(node, child) {
    if (node.add === undefined) {
        return null;
    }
    const before = textChildList(node).length;
    try {
        node.add(child);
        const list = textChildList(node);
        const index = list.indexOf(child);
        return { start: index >= 0 ? index : before, count: 1 };
    }
    catch {
        return null;
    }
}
function isRenderNode(value) {
    return typeof value === "object" && value !== null;
}
function childList(node) {
    if (Array.isArray(node.children)) {
        return node.children;
    }
    if (node.getChildren !== undefined) {
        const children = node.getChildren();
        if (Array.isArray(children)) {
            return children;
        }
    }
    return [];
}
function textChildList(node) {
    try {
        if (node.getTextChildren !== undefined) {
            const children = node.getTextChildren();
            if (Array.isArray(children)) {
                return children;
            }
        }
    }
    catch {
        return [];
    }
    return [];
}
const MAX_DATE_MS = 8.64e15;
function positive(value) {
    return typeof value === "number" &&
        Number.isFinite(value) &&
        value > 0 &&
        Math.abs(value) <= MAX_DATE_MS
        ? value
        : null;
}
// Only TextRenderable exposes getTextChildren; boxes may own a children array too.
function isTextLeaf(node) {
    try {
        return typeof node.getTextChildren === "function";
    }
    catch {
        return false;
    }
}
function isContainer(node) {
    try {
        return typeof node.getChildren === "function";
    }
    catch {
        return false;
    }
}
function findNodeByID(root, targetID) {
    const seen = new Set();
    const stack = [root];
    while (stack.length > 0) {
        const node = stack.pop();
        if (node === undefined || seen.has(node)) {
            continue;
        }
        seen.add(node);
        if (node.id === targetID) {
            return node;
        }
        const children = childList(node);
        for (let index = children.length - 1; index >= 0; index -= 1) {
            const child = children[index];
            if (isRenderNode(child) && !seen.has(child)) {
                stack.push(child);
            }
        }
    }
    return null;
}
function findLastMatch(root, predicate) {
    let match = null;
    const seen = new Set();
    const stack = [root];
    while (stack.length > 0) {
        const node = stack.pop();
        if (node === undefined || seen.has(node)) {
            continue;
        }
        seen.add(node);
        if (predicate(node)) {
            match = node;
        }
        const children = childList(node);
        for (let index = children.length - 1; index >= 0; index -= 1) {
            const child = children[index];
            if (isRenderNode(child) && !seen.has(child)) {
                stack.push(child);
            }
        }
    }
    return match;
}
function buildParentMap(root) {
    const parents = new Map();
    const seen = new Set();
    const stack = [root];
    while (stack.length > 0 && parents.size < 4000) {
        const node = stack.pop();
        if (node === undefined || seen.has(node)) {
            continue;
        }
        seen.add(node);
        const children = childList(node);
        for (const child of children) {
            if (!isRenderNode(child) || seen.has(child) || parents.has(child)) {
                continue;
            }
            parents.set(child, node);
            stack.push(child);
        }
    }
    return parents;
}
function findTextLeafDescendant(start, maxDepth, cap) {
    const seen = new Set();
    const queue = [];
    for (const child of childList(start)) {
        if (isRenderNode(child)) {
            queue.push({ node: child, depth: 1 });
        }
    }
    let visited = 0;
    while (queue.length > 0 && visited < cap) {
        const entry = queue.shift();
        if (entry === undefined || seen.has(entry.node)) {
            continue;
        }
        seen.add(entry.node);
        visited += 1;
        if (isTextLeaf(entry.node)) {
            return entry.node;
        }
        if (entry.depth >= maxDepth) {
            continue;
        }
        for (const child of childList(entry.node)) {
            if (isRenderNode(child) && !seen.has(child)) {
                queue.push({ node: child, depth: entry.depth + 1 });
            }
        }
    }
    return null;
}
// The text of one text child: a plain string, a StyledText (chunks), or a host
// text node that exposes its text or its own children.
function childText(child, depth = 0) {
    if (typeof child === "string") {
        return child;
    }
    if (typeof child !== "object" || child === null || depth > 2) {
        return null;
    }
    try {
        const record = child;
        if (Array.isArray(record.chunks)) {
            return record.chunks
                .map((chunk) => typeof chunk === "object" && chunk !== null && typeof chunk.text === "string"
                ? chunk.text
                : "")
                .join("");
        }
        if (typeof record.text === "string") {
            return record.text;
        }
        if (typeof record.plainText === "string") {
            return record.plainText;
        }
        if (Array.isArray(record.children)) {
            return record.children.map((entry) => childText(entry, depth + 1) ?? "").join("");
        }
    }
    catch {
        // an opaque host node carries no readable text
    }
    return null;
}
// A message that was stamped before can meet a new leaf in two ways. The host
// rebuilt the leaf and carried the old stamp over: stamping again would show the
// time twice. Or the host built the leaf from scratch, as it does when a session
// is opened again: then the leaf has no stamp and needs one. Only the first case
// counts as already stamped.
function carriesStamp(store, key, leaf) {
    if (!store.stamped.has(key)) {
        return false;
    }
    const text = store.texts.get(key);
    if (text === undefined) {
        return false;
    }
    return textChildList(leaf).some((child) => childText(child) === text);
}
function signatureOf(sessionID, messages) {
    const lastID = messages.length > 0 ? messages[messages.length - 1].id : "-";
    let completed = 0;
    for (const message of messages) {
        if (message.role === "assistant" && positive(message.time?.completed) !== null) {
            completed += 1;
        }
    }
    return `${sessionID}|${messages.length}|${lastID}|${completed}`;
}
function referencesOtherMessage(nodeID, currentID, messages) {
    for (const message of messages) {
        if (message.id === currentID) {
            continue;
        }
        if (nodeID === message.id || nodeID.startsWith(`session-part:${message.id}:`)) {
            return true;
        }
    }
    return false;
}
export function createAdapter(deps) {
    let failed = false;
    const store = getStampStore();
    const clearStamps = (resetDedupe = true) => {
        const tracked = new Map();
        for (const entry of store.inserted) {
            const entries = tracked.get(entry.leaf) ?? [];
            entries.push({ start: entry.start, count: entry.count });
            tracked.set(entry.leaf, entries);
        }
        for (const [leaf, entries] of tracked) {
            entries.sort((left, right) => right.start - left.start);
            for (const entry of entries) {
                try {
                    const children = textChildList(leaf);
                    if (children.length < entry.start + entry.count) {
                        continue;
                    }
                    const kept = children.slice(0, entry.start).concat(children.slice(entry.start + entry.count));
                    let cleared = false;
                    try {
                        leaf.clear?.();
                        cleared = typeof leaf.clear === "function";
                    }
                    catch {
                        cleared = false;
                    }
                    if (!cleared) {
                        try {
                            leaf.children = kept;
                        }
                        catch {
                            // stale or detached nodes are ignored
                        }
                        continue;
                    }
                    for (const child of kept) {
                        try {
                            leaf.add?.(child);
                        }
                        catch {
                            // stale or detached nodes are ignored
                        }
                    }
                }
                catch {
                    // stale or detached nodes are ignored
                }
            }
        }
        store.inserted.length = 0;
        if (resetDedupe) {
            store.userStamped = new WeakSet();
            store.footerStamped = new WeakSet();
            store.stamped.clear();
            store.texts.clear();
            store.signature = null;
        }
    };
    const setEnabled = (enabled) => {
        store.enabled = enabled;
        store.signature = null;
    };
    const fail = (error) => {
        if (failed) {
            return;
        }
        failed = true;
        deps.onError?.(error);
    };
    const textFor = (ms, config, now) => formatTimestamp(ms, {
        showDate: config.showDate,
        showSeconds: config.showSeconds,
        dateFormat: config.dateFormat,
        datePattern: config.datePattern,
        hourFormat: config.hourFormat,
    }, now);
    const applyUser = (root, sessionID, message, config, now) => {
        if (!isEnabled(config, "user")) {
            return;
        }
        const ms = positive(message.time?.created);
        if (ms === null) {
            return;
        }
        const row = findNodeByID(root, message.id);
        if (row === null) {
            return;
        }
        const leaf = findTextLeafDescendant(row, 6, 200);
        if (leaf === null) {
            return;
        }
        const key = `u:${sessionID}:${message.id}`;
        if (store.userStamped.has(leaf) || carriesStamp(store, key, leaf)) {
            store.userStamped.add(leaf);
            return;
        }
        const value = textFor(ms, config, now) + USER_SUFFIX;
        const first = textChildList(leaf)[0];
        const fg = stampColor(leaf);
        const place = (child) => {
            try {
                if (first !== undefined && leaf.insertBefore !== undefined) {
                    leaf.insertBefore(child, first);
                    const list = textChildList(leaf);
                    const index = list.indexOf(child);
                    return { start: index >= 0 ? index : 0, count: 1 };
                }
            }
            catch {
                return null;
            }
            return appendStamp(leaf, child);
        };
        const styled = stampValue(value, fg);
        const placement = place(styled) ?? place(value);
        if (placement === null) {
            return;
        }
        store.inserted.push({ leaf, start: placement.start, count: placement.count });
        store.userStamped.add(leaf);
        store.stamped.add(key);
        store.texts.set(key, value);
    };
    const applyAssistant = (root, sessionID, parentMap, message, config, now, messages) => {
        if (!isEnabled(config, "assistant")) {
            return;
        }
        const ms = positive(message.time?.completed);
        if (ms === null) {
            return;
        }
        const prefix = `session-part:${message.id}:`;
        const lastRow = findLastMatch(root, (node) => {
            if (typeof node.id !== "string") {
                return false;
            }
            return node.id === message.id || node.id.startsWith(prefix);
        });
        if (lastRow === null) {
            return;
        }
        const parent = parentMap.get(lastRow);
        if (parent === undefined) {
            return;
        }
        const siblings = childList(parent);
        const index = siblings.indexOf(lastRow);
        if (index < 0) {
            return;
        }
        const candidate = siblings[index + 1];
        if (!isRenderNode(candidate)) {
            return;
        }
        if (!isContainer(candidate) || isTextLeaf(candidate)) {
            return;
        }
        if (typeof candidate.id === "string" && referencesOtherMessage(candidate.id, message.id, messages)) {
            return;
        }
        const leaf = findTextLeafDescendant(candidate, 2, 20);
        if (leaf === null || leaf.add === undefined) {
            return;
        }
        const key = `a:${sessionID}:${message.id}`;
        if (store.footerStamped.has(leaf) || carriesStamp(store, key, leaf)) {
            store.footerStamped.add(leaf);
            return;
        }
        const value = SEPARATOR + textFor(ms, config, now);
        const fg = stampColor(leaf);
        const styled = stampValue(value, fg);
        const placement = appendStamp(leaf, styled) ?? appendStamp(leaf, value);
        if (placement === null) {
            return;
        }
        store.inserted.push({ leaf, start: placement.start, count: placement.count });
        store.footerStamped.add(leaf);
        store.stamped.add(key);
        store.texts.set(key, value);
    };
    const update = (sessionID, root, messages) => {
        if (failed || !store.enabled) {
            return;
        }
        const signature = signatureOf(sessionID, messages);
        if (store.signature === signature) {
            return;
        }
        store.signature = signature;
        try {
            const config = deps.getConfig();
            const now = deps.now?.() ?? Date.now();
            const parentMap = buildParentMap(root);
            for (const message of messages) {
                if (message.role === "user") {
                    applyUser(root, sessionID, message, config, now);
                }
                else {
                    applyAssistant(root, sessionID, parentMap, message, config, now, messages);
                }
            }
        }
        catch (error) {
            fail(error);
        }
    };
    const dispose = () => { };
    return { update, setEnabled, clearStamps, dispose };
}
