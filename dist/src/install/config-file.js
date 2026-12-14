import { randomBytes } from "node:crypto";
import { closeSync, constants, lstatSync, openSync, readFileSync, writeFileSync } from "node:fs";
function isEntry(value, name) {
    if (typeof value === "string") {
        return value === name;
    }
    if (typeof value === "object" && value !== null) {
        return value.package === name;
    }
    return false;
}
export function readConfig(path) {
    try {
        const parsed = JSON.parse(readFileSync(path, "utf8"));
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
            return { ok: false, error: "config root must be a JSON object" };
        }
        return { ok: true, config: parsed };
    }
    catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}
export function registerPlugin(config, name) {
    const plugins = config.plugins;
    if (plugins === undefined) {
        return { changed: true, config: { ...config, plugins: [name] } };
    }
    if (!Array.isArray(plugins)) {
        return { changed: false, config };
    }
    if (plugins.some((entry) => isEntry(entry, name))) {
        return { changed: false, config };
    }
    return { changed: true, config: { ...config, plugins: [...plugins, name] } };
}
export function unregisterPlugin(config, name) {
    const plugins = config.plugins;
    if (!Array.isArray(plugins)) {
        return { changed: false, config };
    }
    const next = plugins.filter((entry) => !isEntry(entry, name));
    if (next.length === plugins.length) {
        return { changed: false, config };
    }
    return { changed: true, config: { ...config, plugins: next } };
}
const BACKUP_ATTEMPTS = 8;
function noFollow() {
    return typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0;
}
function isSymlink(path) {
    try {
        return lstatSync(path).isSymbolicLink();
    }
    catch (error) {
        if (error.code === "ENOENT") {
            return false;
        }
        throw error;
    }
}
function readExisting(path) {
    let fd;
    try {
        fd = openSync(path, constants.O_RDONLY | noFollow());
    }
    catch (error) {
        if (error.code === "ENOENT") {
            return null;
        }
        throw error;
    }
    try {
        return readFileSync(fd);
    }
    finally {
        closeSync(fd);
    }
}
function writeBackup(path, bytes, suffix) {
    const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow();
    for (let attempt = 0; attempt < BACKUP_ATTEMPTS; attempt++) {
        const candidate = `${path}.bak-${suffix()}`;
        let fd;
        try {
            fd = openSync(candidate, flags, 0o600);
        }
        catch (error) {
            if (error.code === "EEXIST") {
                continue;
            }
            throw error;
        }
        try {
            writeFileSync(fd, bytes);
        }
        finally {
            closeSync(fd);
        }
        return candidate;
    }
    throw new Error(`Cannot create a backup for ${path}: every candidate name already exists.`);
}
export function writeConfigFile(path, contents, suffix = () => randomBytes(6).toString("hex")) {
    if (isSymlink(path)) {
        throw new Error(`Refusing to write ${path}: it is a symbolic link.`);
    }
    const existing = readExisting(path);
    const backup = existing === null ? null : writeBackup(path, existing, suffix);
    const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | noFollow();
    const fd = openSync(path, flags, 0o600);
    try {
        writeFileSync(fd, contents);
    }
    finally {
        closeSync(fd);
    }
    return backup;
}
