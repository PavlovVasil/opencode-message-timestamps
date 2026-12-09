export type Config = {
  enabled: boolean;
  userMessages: boolean;
  assistantMessages: boolean;
  showDate: boolean;
  showSeconds: boolean;
  showSessionPanel: boolean;
  panelCollapsed: boolean;
};

export const DEFAULT_CONFIG: Config = Object.freeze({
  enabled: true,
  userMessages: true,
  assistantMessages: true,
  showDate: true,
  showSeconds: true,
  showSessionPanel: true,
  panelCollapsed: false,
});

export function validateConfig(input: unknown): Config {
  const config: Config = { ...DEFAULT_CONFIG };
  if (typeof input !== "object" || input === null) {
    return config;
  }
  const source = input as Record<string, unknown>;
  for (const key of Object.keys(config) as (keyof Config)[]) {
    const value: unknown = source[key];
    if (typeof value === "boolean") {
      config[key] = value;
    }
  }
  return config;
}

export function isEnabled(config: Config, position: "user" | "assistant"): boolean {
  if (!config.enabled) {
    return false;
  }
  return position === "user" ? config.userMessages : config.assistantMessages;
}
