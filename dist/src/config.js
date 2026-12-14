import { DATE_FORMATS, HOUR_FORMATS } from "./timestamps.js";
export const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    userMessages: true,
    assistantMessages: true,
    showDate: true,
    showSeconds: true,
    showSessionPanel: true,
    panelCollapsed: false,
    dateFormat: "locale",
    datePattern: "DD.MM.YYYY",
    hourFormat: "locale",
});
const BOOLEAN_KEYS = [
    "enabled",
    "userMessages",
    "assistantMessages",
    "showDate",
    "showSeconds",
    "showSessionPanel",
    "panelCollapsed",
];
function parseFormat(value, allowed) {
    if (typeof value !== "string") {
        return undefined;
    }
    return allowed.includes(value) ? value : undefined;
}
export function validateConfig(input) {
    const config = { ...DEFAULT_CONFIG };
    if (typeof input !== "object" || input === null) {
        return config;
    }
    const source = input;
    for (const key of BOOLEAN_KEYS) {
        const value = source[key];
        if (typeof value === "boolean") {
            config[key] = value;
        }
    }
    const dateFormat = parseFormat(source.dateFormat, DATE_FORMATS);
    if (dateFormat !== undefined) {
        config.dateFormat = dateFormat;
    }
    const hourFormat = parseFormat(source.hourFormat, HOUR_FORMATS);
    if (hourFormat !== undefined) {
        config.hourFormat = hourFormat;
    }
    if (typeof source.datePattern === "string" && source.datePattern !== "") {
        config.datePattern = source.datePattern;
    }
    return config;
}
export function isEnabled(config, position) {
    if (!config.enabled) {
        return false;
    }
    return position === "user" ? config.userMessages : config.assistantMessages;
}
