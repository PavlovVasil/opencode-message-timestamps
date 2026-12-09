import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../src/config.js";
import type { Config } from "../src/config.js";
import {
  SETTINGS_KEYS,
  openSettingsDialog,
  settingsOptionTitle,
  toggleSetting,
} from "../src/settings-dialog.js";
import type { SettingsDialog } from "../src/settings-dialog.js";

type SelectCall = { title: string; options: Array<{ title: string; value: string }>; current?: string };

type Harness = {
  dialog: SettingsDialog;
  selects: SelectCall[];
  alerts: string[];
  ops: string[];
};

function harness(replies: Array<string | undefined | Error>, saveResult: () => string | null = () => "/tmp/backup"): Harness {
  const selects: SelectCall[] = [];
  const alerts: string[] = [];
  const ops: string[] = [];
  const dialog: SettingsDialog = {
    select: async (options) => {
      selects.push({
        title: options.title,
        options: options.options.map((option) => ({ title: option.title, value: option.value })),
        current: options.current,
      });
      const reply = replies.shift();
      if (reply instanceof Error) {
        throw reply;
      }
      return reply;
    },
    alert: async (options) => {
      ops.push("alert");
      alerts.push(options.message);
    },
  };
  return { dialog, selects, alerts, ops };
}

describe("settings dialog labels", () => {
  test("formats a switch with its current value", () => {
    expect(settingsOptionTitle("userMessages", true)).toBe("userMessages: on");
    expect(settingsOptionTitle("showDate", false)).toBe("showDate: off");
  });

  test("lists every switch except panelCollapsed, then Done", async () => {
    const h = harness(["done"]);
    await openSettingsDialog(h.dialog, () => DEFAULT_CONFIG, () => {}, () => "backup");

    expect(h.selects).toHaveLength(1);
    expect(h.selects[0].options.map((option) => option.value)).toEqual([...SETTINGS_KEYS, "done"]);
    expect(h.selects[0].options.map((option) => option.value)).not.toContain("panelCollapsed");
    expect(h.selects[0].options.map((option) => option.title)).toContain("showSessionPanel: on");
    expect(h.selects[0].options[h.selects[0].options.length - 1]?.title).toBe("Done");
  });
});

describe("settings dialog loop", () => {
  test("flips, persists, applies and reopens", async () => {
    const state = { config: { ...DEFAULT_CONFIG, showSeconds: true } };
    const h = harness(["showSeconds", "done"]);
    const saved: Config[] = [];
    const applied: Config[] = [];

    await openSettingsDialog(
      h.dialog,
      () => state.config,
      (next) => {
        h.ops.push(`apply:${next.showSeconds ? "on" : "off"}`);
        applied.push(next);
        state.config = next;
      },
      (next) => {
        h.ops.push(`save:${next.showSeconds ? "on" : "off"}`);
        saved.push(next);
        return "backup";
      },
    );

    expect(saved).toHaveLength(1);
    expect(saved[0].showSeconds).toBe(false);
    expect(applied).toHaveLength(1);
    expect(applied[0]).toEqual({ ...DEFAULT_CONFIG, showSeconds: false });
    expect(h.ops).toEqual(["save:off", "apply:off"]);
    expect(h.selects).toHaveLength(2);
    expect(h.selects[0].current).toBeUndefined();
    expect(h.selects[1].current).toBe("showSeconds");
    expect(h.selects[1].options[4]?.title).toBe("showSeconds: off");
    expect(h.alerts).toHaveLength(0);
  });

  test("Done closes the loop without writing", async () => {
    const h = harness(["done"]);
    let saves = 0;

    await openSettingsDialog(
      h.dialog,
      () => DEFAULT_CONFIG,
      () => {
        throw new Error("must not apply");
      },
      () => {
        saves += 1;
        return "backup";
      },
    );

    expect(saves).toBe(0);
    expect(h.selects).toHaveLength(1);
  });

  test("a dismissed dialog does not write", async () => {
    const h = harness([undefined]);
    let saves = 0;

    await openSettingsDialog(
      h.dialog,
      () => DEFAULT_CONFIG,
      () => {
        throw new Error("must not apply");
      },
      () => {
        saves += 1;
        return "backup";
      },
    );

    expect(saves).toBe(0);
    expect(h.alerts).toHaveLength(0);
  });

  test("a failed save alerts, keeps the old config and reopens", async () => {
    const state = { config: { ...DEFAULT_CONFIG, showDate: true } };
    const h = harness(["showDate", "done"]);
    const applied: Config[] = [];
    let saves = 0;

    await openSettingsDialog(
      h.dialog,
      () => state.config,
      (next) => {
        applied.push(next);
        state.config = next;
      },
      () => {
        saves += 1;
        return null;
      },
    );

    expect(saves).toBe(1);
    expect(applied).toHaveLength(0);
    expect(h.alerts).toHaveLength(1);
    expect(h.alerts[0]).toContain("showDate");
    expect(state.config.showDate).toBe(true);
    expect(h.selects).toHaveLength(2);
    expect(h.selects[1].current).toBe("showDate");
    expect(h.selects[1].options[3]?.title).toBe("showDate: on");
  });

  test("a host failure is reported once instead of rejecting", async () => {
    const h = harness([new Error("dialog gone")]);
    const reported: unknown[] = [];

    await openSettingsDialog(
      h.dialog,
      () => DEFAULT_CONFIG,
      () => {},
      () => "backup",
      (error) => {
        reported.push(error);
      },
    );

    expect(reported).toHaveLength(1);
    expect((reported[0] as Error).message).toBe("dialog gone");
  });
});

describe("toggleSetting", () => {
  test("flips only the given key", () => {
    const next = toggleSetting(DEFAULT_CONFIG, "assistantMessages");
    expect(next.assistantMessages).toBe(false);
    expect(next.userMessages).toBe(true);
    expect(next).not.toBe(DEFAULT_CONFIG);
  });

  test("flipping twice restores the original", () => {
    expect(toggleSetting(toggleSetting(DEFAULT_CONFIG, "enabled"), "enabled")).toEqual(DEFAULT_CONFIG);
  });
});
