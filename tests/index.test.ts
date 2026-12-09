import { beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("@opentui/core", () => ({
  StyledText: class {},
  RGBA: { fromInts: () => ({}) },
  TextRenderable: class {
    content: string;
    constructor(_ctx: unknown, options: { content?: string }) {
      this.content = options.content ?? "";
    }
  },
}));

import plugin from "../src/index.js";
import type { Plugin } from "@opencode/plugin/tui";

const FRAME_CALLBACK_KEY = Symbol.for("message-timestamps.frame-callback");

type Recorder = {
  frames: number;
  layers: number;
  slashes: string[];
  claims: FakeClaim[];
  released: number;
};

type FakeClaim = {
  render: () => unknown;
  append?: unknown;
  prepend?: unknown;
  before?: unknown;
  after?: unknown;
  replace?: unknown;
};

type FakeRenderer = {
  root: object;
  setFrameCallback?: (callback: () => Promise<void>) => void;
  removeFrameCallback?: (callback: () => Promise<void>) => void;
  requestRender: () => void;
};

type LayerShape = { commands?: ReadonlyArray<{ slash?: { name?: string } }> };

function fakeRenderer(recorder: Recorder, withFrameCallback = true): FakeRenderer {
  const renderer: FakeRenderer = { root: {}, requestRender: () => {} };
  if (withFrameCallback) {
    renderer.setFrameCallback = (_callback: () => Promise<void>) => {
      recorder.frames += 1;
    };
    renderer.removeFrameCallback = (_callback: () => Promise<void>) => {};
  }
  return renderer;
}

function fakeContext(renderer: unknown, recorder: Recorder): Plugin.Context {
  const context = {
    options: {},
    renderer,
    storage: {
      store: (_name: string, _options: unknown) => [
        { enabled: true },
        async (_draft: (draft: { enabled: boolean }) => void): Promise<void> => {},
      ],
    },
    keymap: {
      layer: (factory: () => LayerShape) => {
        recorder.layers += 1;
        for (const command of factory().commands ?? []) {
          if (command.slash?.name !== undefined) {
            recorder.slashes.push(command.slash.name);
          }
        }
      },
    },
    ui: {
      toast: { show: (_toast: unknown) => {} },
      router: { current: () => ({}) },
      slot: (claim: FakeClaim) => {
        recorder.claims.push(claim);
        return () => {
          recorder.released += 1;
        };
      },
    },
    data: {
      session: { message: { list: (_sessionID: string) => [] } },
    },
  };
  return context as unknown as Plugin.Context;
}

function newRecorder(): Recorder {
  return { frames: 0, layers: 0, slashes: [], claims: [], released: 0 };
}

describe("plugin setup frame callback", () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, FRAME_CALLBACK_KEY);
  });

  test("different renderers each register the frame callback", () => {
    const recorder = newRecorder();
    plugin.setup(fakeContext(fakeRenderer(recorder), recorder));
    plugin.setup(fakeContext(fakeRenderer(recorder), recorder));

    expect(recorder.frames).toBe(2);
  });

  test("the same renderer registers the frame callback once but commands still register", () => {
    const recorder = newRecorder();
    const renderer = fakeRenderer(recorder);
    plugin.setup(fakeContext(renderer, recorder));
    plugin.setup(fakeContext(renderer, recorder));

    expect(recorder.frames).toBe(1);
    expect(recorder.layers).toBe(2);
    expect(recorder.slashes).toEqual(["timestamp", "timestamp"]);
  });

  test("cleanup then setup with the same renderer registers again", () => {
    const recorder = newRecorder();
    const renderer = fakeRenderer(recorder);
    const cleanup = plugin.setup(fakeContext(renderer, recorder));
    cleanup();
    plugin.setup(fakeContext(renderer, recorder));

    expect(recorder.frames).toBe(2);
  });

  for (const malformed of [{}, true]) {
    test(`malformed registry value (${JSON.stringify(malformed)}) does not block registration`, () => {
      Object.defineProperty(globalThis, FRAME_CALLBACK_KEY, {
        value: malformed,
        configurable: true,
        writable: true,
      });
      const recorder = newRecorder();

      expect(() => plugin.setup(fakeContext(fakeRenderer(recorder), recorder))).not.toThrow();
      expect(recorder.frames).toBe(1);
      expect(recorder.slashes).toContain("timestamp");
    });
  }

  test("commands register without setFrameCallback", () => {
    const recorder = newRecorder();
    const renderer = fakeRenderer(recorder, false);

    expect(() => plugin.setup(fakeContext(renderer, recorder))).not.toThrow();
    expect(recorder.layers).toBe(1);
    expect(recorder.slashes).toContain("timestamp");
    expect(recorder.frames).toBe(0);
  });
});

describe("plugin sidebar slot", () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, FRAME_CALLBACK_KEY);
  });

  test("registers one sidebar.content claim and releases it on teardown", async () => {
    const recorder = newRecorder();
    const cleanup = plugin.setup(fakeContext(fakeRenderer(recorder), recorder));

    expect(recorder.claims).toHaveLength(1);
    const claim = recorder.claims[0];
    expect(claim.append).toBe("sidebar.content");
    expect(claim.prepend).toBeUndefined();
    expect(claim.before).toBeUndefined();
    expect(claim.after).toBeUndefined();
    expect(claim.replace).toBeUndefined();

    cleanup();
    expect(recorder.released).toBe(1);
  });

  test("the slot render returns four stable nodes before any session loads", async () => {
    const recorder = newRecorder();
    plugin.setup(fakeContext(fakeRenderer(recorder), recorder));

    const nodes = recorder.claims[0].render() as unknown[];
    expect(Array.isArray(nodes)).toBe(true);
    expect(nodes).toHaveLength(4);
    expect(nodes).toEqual(recorder.claims[0].render() as unknown[]);
  });
});
