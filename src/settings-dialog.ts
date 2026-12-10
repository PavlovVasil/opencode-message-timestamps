import type { Config } from "./config.js";

type BooleanConfigKey = {
  [K in keyof Config]: Config[K] extends boolean ? K : never;
}[keyof Config];

export type SettingsKey = Exclude<BooleanConfigKey, "panelCollapsed">;

export const SETTINGS_KEYS: readonly SettingsKey[] = Object.freeze([
  "enabled",
  "userMessages",
  "assistantMessages",
  "showDate",
  "showSeconds",
  "showSessionPanel",
]);

const DONE_VALUE = "done";

export type SettingsDialogOption = {
  readonly title: string;
  readonly value: string;
};

export type SettingsDialog = {
  select(options: {
    title: string;
    options: readonly SettingsDialogOption[];
    current?: string;
  }): Promise<string | undefined>;
  alert(options: { title: string; message: string }): Promise<void>;
};

export function settingsOptionTitle(key: SettingsKey, value: boolean): string {
  return `${key}: ${value ? "on" : "off"}`;
}

export function toggleSetting(config: Config, key: SettingsKey): Config {
  const next: Config = { ...config };
  next[key] = !config[key];
  return next;
}

function settingsKey(value: string): SettingsKey | null {
  for (const key of SETTINGS_KEYS) {
    if (key === value) {
      return key;
    }
  }
  return null;
}

export async function openSettingsDialog(
  dialog: SettingsDialog,
  getConfig: () => Config,
  apply: (next: Config) => void,
  save: (next: Config) => string | null,
  onError: (error: unknown) => void = () => {},
): Promise<void> {
  try {
    let active: string | undefined;
    for (;;) {
      const current = getConfig();
      const choice = await dialog.select({
        title: "Message timestamp settings",
        options: [
          ...SETTINGS_KEYS.map((key) => ({ title: settingsOptionTitle(key, current[key]), value: key })),
          { title: "Done", value: DONE_VALUE },
        ],
        current: active,
      });
      if (choice === undefined || choice === DONE_VALUE) {
        return;
      }
      const key = settingsKey(choice);
      if (key === null) {
        return;
      }
      const next = toggleSetting(current, key);
      active = key;
      if (save(next) === null) {
        await dialog.alert({
          title: "Settings not saved",
          message: `Could not write ${key}; it stays ${current[key] ? "on" : "off"}.`,
        });
        continue;
      }
      apply(next);
    }
  } catch (error) {
    onError(error);
  }
}
