#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { runCommand } from "./install/run.js";
const VERSION_PATTERN = /\d+\.\d+\.\d+/;
const PROBE_TIMEOUT_MS = 5000;
const fileSystem = {
    exists: (path) => existsSync(path),
    readFile: (path) => readFileSync(path, "utf8"),
    mkdir: (path) => {
        mkdirSync(path, { recursive: true });
    },
};
function isExecutableFile(path) {
    try {
        if (!statSync(path).isFile()) {
            return false;
        }
        accessSync(path, constants.X_OK);
        return true;
    }
    catch {
        return false;
    }
}
function nameVariants(name) {
    if (process.platform !== "win32") {
        return [name];
    }
    const extensions = (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").filter((ext) => ext.length > 0);
    return [name, ...extensions.map((ext) => name + ext.toLowerCase()), ...extensions.map((ext) => name + ext)];
}
function resolveExecutable(name) {
    const entries = (process.env.PATH ?? "").split(delimiter).filter((entry) => entry.length > 0);
    for (const entry of entries) {
        for (const variant of nameVariants(name)) {
            const candidate = join(entry, variant);
            if (isExecutableFile(candidate)) {
                return candidate;
            }
        }
    }
    const fallback = join(homedir(), ".opencode", "bin", "opencode");
    return isExecutableFile(fallback) ? fallback : null;
}
async function probeOpenCode(execute) {
    const binary = resolveExecutable("opencode");
    if (binary === null || !execute) {
        return binary !== null;
    }
    try {
        const output = execFileSync(binary, ["--version"], {
            stdio: "pipe",
            encoding: "utf8",
            timeout: PROBE_TIMEOUT_MS,
            windowsHide: true,
        });
        return VERSION_PATTERN.test(output);
    }
    catch {
        return false;
    }
}
function readProcVersion() {
    if (process.platform !== "linux") {
        return null;
    }
    try {
        return readFileSync("/proc/version", "utf8");
    }
    catch {
        return null;
    }
}
function readVersion() {
    // Built CLI sits in dist/src, a direct source run in src: ../package.json wins in both layouts.
    for (const relative of ["../package.json", "../../package.json"]) {
        try {
            const pkg = JSON.parse(readFileSync(new URL(relative, import.meta.url), "utf8"));
            if (typeof pkg.version === "string") {
                return pkg.version;
            }
        }
        catch {
            continue;
        }
    }
    return null;
}
async function main() {
    const deps = {
        env: process.env,
        platform: process.platform,
        home: homedir(),
        procVersion: readProcVersion(),
        isTTY: Boolean(process.stdin.isTTY),
        fileSystem,
        probeOpenCode,
        version: readVersion() ?? undefined,
        fetch: globalThis.fetch,
    };
    const result = await runCommand(process.argv.slice(2), deps);
    for (const line of result.output) {
        process.stdout.write(line + "\n");
    }
    process.exitCode = result.exitCode;
}
void main();
