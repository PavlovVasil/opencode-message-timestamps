import { join, win32 } from "node:path";
export function detectPlatform(platform, procVersion) {
    if (platform === "win32") {
        return "windows";
    }
    if (platform === "darwin") {
        return "macos";
    }
    const version = (procVersion ?? "").toLowerCase();
    if (version.includes("microsoft") || version.includes("wsl")) {
        return "wsl";
    }
    return "linux";
}
export function resolveConfigPath(env, platform, home) {
    if (platform === "win32") {
        const appData = env.APPDATA;
        const base = appData !== undefined && appData.length > 0 ? appData : win32.join(home, "AppData", "Roaming");
        return win32.join(base, "opencode", "cli.json");
    }
    const xdg = env.XDG_CONFIG_HOME;
    const base = xdg !== undefined && xdg.length > 0 ? xdg : join(home, ".config");
    return join(base, "opencode", "cli.json");
}
