import { formatTimestamp } from "./timestamps.js";
export const API_KEY = Symbol.for("message-timestamps.api");
const LISTENERS_KEY = Symbol.for("message-timestamps.api.listeners");
export const API_VERSION = 1;
// Listeners live outside the service object, so a reloaded plugin still reaches
// the consumers that subscribed to its previous generation.
function listeners() {
    try {
        const descriptor = Object.getOwnPropertyDescriptor(globalThis, LISTENERS_KEY);
        const candidate = descriptor !== undefined && "value" in descriptor ? descriptor.value : undefined;
        if (candidate instanceof Set) {
            return candidate;
        }
    }
    catch {
        // fall through to a fresh set
    }
    const created = new Set();
    try {
        Object.defineProperty(globalThis, LISTENERS_KEY, {
            value: created,
            configurable: true,
            enumerable: false,
            writable: true,
        });
    }
    catch {
        // a slot that cannot be written leaves the service without change notices
    }
    return created;
}
/** Tells every subscriber that the settings changed. A failing listener does not stop the others. */
export function notifyApiListeners() {
    for (const listener of [...listeners()]) {
        try {
            listener();
        }
        catch {
            // a consumer's error is its own
        }
    }
}
const MAX_DATE_MS = 8.64e15;
// Same bounds as the adapter's positive(): a real instant inside the Date range.
function checkTime(ms) {
    if (typeof ms !== "number") {
        throw new TypeError("message-timestamps: format() needs a time in milliseconds");
    }
    if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_DATE_MS) {
        throw new RangeError("message-timestamps: format() needs a time within the Date range");
    }
}
/** Builds the service around the plugin's live settings. */
export function createApi(getConfig) {
    return Object.freeze({
        version: API_VERSION,
        enabled: () => getConfig().enabled,
        format: (ms, now = Date.now()) => {
            checkTime(ms);
            const config = getConfig();
            return formatTimestamp(ms, {
                showDate: config.showDate,
                showSeconds: config.showSeconds,
                dateFormat: config.dateFormat,
                datePattern: config.datePattern,
                hourFormat: config.hourFormat,
            }, now);
        },
        subscribe: (listener) => {
            const set = listeners();
            set.add(listener);
            return () => {
                set.delete(listener);
            };
        },
    });
}
/**
 * Publishes the service and tells subscribers it is there. Returns a function
 * that withdraws it, unless a newer generation of the plugin has published its
 * own in the meantime.
 */
export function publishApi(getConfig) {
    const api = createApi(getConfig);
    try {
        Object.defineProperty(globalThis, API_KEY, {
            value: api,
            configurable: true,
            enumerable: false,
            writable: true,
        });
    }
    catch {
        return () => { };
    }
    notifyApiListeners();
    return () => {
        try {
            const descriptor = Object.getOwnPropertyDescriptor(globalThis, API_KEY);
            if (descriptor !== undefined && "value" in descriptor && descriptor.value === api) {
                Reflect.deleteProperty(globalThis, API_KEY);
                notifyApiListeners();
            }
        }
        catch {
            // nothing to withdraw
        }
    };
}
/** The published service, or undefined when the plugin is not loaded or speaks another version. */
export function getApi() {
    try {
        const descriptor = Object.getOwnPropertyDescriptor(globalThis, API_KEY);
        const candidate = descriptor !== undefined && "value" in descriptor ? descriptor.value : undefined;
        if (typeof candidate === "object" &&
            candidate !== null &&
            candidate.version === API_VERSION &&
            typeof candidate.format === "function") {
            return candidate;
        }
    }
    catch {
        // an unreadable slot means no service
    }
    return undefined;
}
