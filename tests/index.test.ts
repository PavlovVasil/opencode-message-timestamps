import { beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("@opentui/core", () => ({
  StyledText: class {},
  RGBA: { fromInts: () => ({}) },
}));

import plugin from "../src/index.js";
import type { Plugin } from "@opencode/plugin/tui";

const FRAME_CALLBACK_KEY = Symbol.for("message-timestamps.frame-callback");

type Counter = { frames: number };

function fakeContext(counter: Counter): Plugin.Context {
  const context = {
    options: {},
    renderer: {
      root: {},
      setFrameCallback: (_callback: () => Promise<void>) => {
        counter.frames += 1;
      },
      removeFrameCallback: (_callback: () => Promise<void>) => {},
      requestRender: () => {},
    },
    storage: {
      store: (_name: string, _options: unknown) => [
        { enabled: true },
        async (_draft: (draft: { enabled: boolean }) => void): Promise<void> => {},
      ],
    },
    keymap: {},
    ui: {
      toast: { show: (_toast: unknown) => {} },
      router: { current: () => ({}) },
    },
    data: {
      session: { message: { list: (_sessionID: string) => [] } },
    },
  };
  return context as unknown as Plugin.Context;
}

describe("plugin setup frame callback", () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, FRAME_CALLBACK_KEY);
  });

  test("setup twice registers the frame callback exactly once", () => {
    const counter: Counter = { frames: 0 };
    plugin.setup(fakeContext(counter));
    plugin.setup(fakeContext(counter));

    expect(counter.frames).toBe(1);
  });
});
