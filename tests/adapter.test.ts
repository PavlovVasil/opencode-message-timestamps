import { describe, expect, test } from "bun:test";
import { createAdapter } from "../src/adapter";
import type { NodeFactory, RenderNode } from "../src/adapter";
import { DEFAULT_CONFIG } from "../src/config";
import type { Config } from "../src/config";
import { formatTimestamp } from "../src/timestamps";

type FakeNode = RenderNode & {
  readonly children: unknown[];
  destroyed: boolean;
  add(child: unknown): FakeNode;
  insertBefore(child: unknown, anchor: unknown): FakeNode;
  remove(child: unknown): FakeNode;
  destroy(): void;
};

function node(id?: string, ...children: unknown[]): FakeNode {
  const self: FakeNode = {
    id,
    children,
    destroyed: false,
    add(child: unknown) {
      children.push(child);
      return self;
    },
    insertBefore(child: unknown, anchor: unknown) {
      const index = children.indexOf(anchor);
      if (index < 0) {
        throw new Error("anchor not found");
      }
      children.splice(index, 0, child);
      return self;
    },
    remove(child: unknown) {
      const index = children.indexOf(child);
      if (index >= 0) {
        children.splice(index, 1);
      }
      return self;
    },
    destroy() {
      self.destroyed = true;
    },
  };
  return self;
}

function wrapper(id: string | undefined, items: unknown[]): RenderNode {
  return {
    id,
    getChildren: () => items,
    insertBefore(child: unknown, anchor: unknown) {
      const index = items.indexOf(anchor);
      if (index < 0) {
        throw new Error("anchor not found");
      }
      items.splice(index, 0, child);
      return undefined;
    },
  };
}

function sized(target: RenderNode, width: number): void {
  Object.defineProperty(target, "width", { value: width, configurable: true });
}

const ms = Date.UTC(2026, 5, 15, 12, 0, 0);
const now = ms + 3_600_000;
const stampOptions = { showDate: true, showSeconds: true };

function harness(overrides: Partial<Config> = {}, initialNow: number = now) {
  const created: FakeNode[] = [];
  const errors: unknown[] = [];
  const config: Config = { ...DEFAULT_CONFIG, ...overrides };
  let current = initialNow;
  const createNode: NodeFactory = (id, text) => {
    const result = node(id, text);
    created.push(result);
    return result;
  };
  const adapter = createAdapter({
    createNode,
    getColor: () => "#808080",
    getConfig: () => config,
    now: () => current,
    onError: (error) => errors.push(error),
  });
  return {
    adapter,
    created,
    errors,
    config,
    setNow: (value: number) => {
      current = value;
    },
  };
}

function userTree(messageID: string, messageText = "hello"): { root: FakeNode; text: FakeNode; padded: FakeNode } {
  const text = node(undefined, messageText);
  const padded = node(undefined, text);
  const root = node(undefined, node(messageID, node(undefined, padded)));
  return { root, text, padded };
}

function assistantTree(messageID: string, rowID = messageID): { root: FakeNode; footer: FakeNode } {
  const footer = node(undefined, node(undefined, "1.2s"), " · ", node(undefined, "stop"));
  const root = node(undefined, node(rowID, node(undefined, footer)));
  return { root, footer };
}

describe("createAdapter user messages", () => {
  test("insereaza timestampul ca frate inaintea textului", () => {
    const { adapter, created, errors } = harness();
    const { root, text, padded } = userTree("m1");
    adapter.update("s1", root, [{ id: "m1", role: "user", time: { created: ms } }]);

    expect(errors).toHaveLength(0);
    const stamp = created[0];
    expect(stamp.id).toBe("message-timestamp:user:m1");
    expect(padded.children[0]).toBe(stamp);
    expect(padded.children[1]).toBe(text);
    expect(text.children).toEqual(["hello"]);
    expect(stamp.children?.[0]).toBe(formatTimestamp(ms, stampOptions, now));
  });

  test("navigheaza containere care expun doar getChildren", () => {
    const { adapter, created, errors } = harness();
    const text = node(undefined, "hello");
    const padded = wrapper(undefined, [text]);
    const root = wrapper(undefined, [wrapper("m1", [wrapper(undefined, [padded])])]);
    adapter.update("s1", root, [{ id: "m1", role: "user", time: { created: ms } }]);

    expect(errors).toHaveLength(0);
    expect(padded.getChildren?.()).toEqual([created[0], text]);
    expect(text.children).toEqual(["hello"]);
  });

  test("nu trateaza un container fara copii ca text", () => {
    const { adapter, created, errors } = harness();
    const leaf = node(undefined);
    const root = node(undefined, node("m-empty", node(undefined, leaf)));
    adapter.update("s1", root, [{ id: "m-empty", role: "user", time: { created: ms } }]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(0);
  });

  test("elimina data cand containerul utilizatorului este ingust", () => {
    const { adapter, created } = harness();
    const { root, padded } = userTree("m1");
    sized(padded, 8);
    adapter.update("s1", root, [{ id: "m1", role: "user", time: { created: ms } }]);

    expect(created[0].children[0]).toBe(formatTimestamp(ms, { showDate: false, showSeconds: true }, now));
  });

  test("nu adauga nimic cand nici forma scurta nu incape", () => {
    const { adapter, created, errors } = harness();
    const { root, text, padded } = userTree("m1");
    sized(padded, 2);
    adapter.update("s1", root, [{ id: "m1", role: "user", time: { created: ms } }]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(0);
    expect(padded.children).toEqual([text]);
  });

  test("fara latime foloseste timestampul complet", () => {
    const { adapter, created } = harness();
    const { root } = userTree("m1");
    adapter.update("s1", root, [{ id: "m1", role: "user", time: { created: ms } }]);

    expect(created[0].children[0]).toBe(formatTimestamp(ms, stampOptions, now));
  });
});

describe("createAdapter assistant messages", () => {
  test("adauga separatorul si timestampul dupa ultimul span", () => {
    const { adapter, created, errors } = harness();
    const { root, footer } = assistantTree("a1");
    adapter.update("s1", root, [{ id: "a1", role: "assistant", time: { created: ms, completed: ms + 1000 } }]);

    expect(errors).toHaveLength(0);
    const stamp = created[0];
    expect(stamp.id).toBe("message-timestamp:assistant:a1");
    expect(footer.children).toHaveLength(5);
    expect(footer.children[3]).toBe(" · ");
    expect(footer.children[4]).toBe(stamp);
  });

  test("gaseste randul dupa id-ul de parte cand lipseste randul principal", () => {
    const { adapter, created, errors } = harness();
    const { root, footer } = assistantTree("a2", "session-part:a2:part1");
    adapter.update("s1", root, [{ id: "a2", role: "assistant", time: { created: ms, completed: ms + 1000 } }]);

    expect(errors).toHaveLength(0);
    expect(created[0].id).toBe("message-timestamp:assistant:a2");
    expect(footer.children[footer.children.length - 1]).toBe(created[0]);
  });

  test("prefera ultimul rand session-part in locul primului", () => {
    const { adapter, created } = harness();
    const firstFooter = node(undefined, "0.1s");
    const secondFooter = node(undefined, "2.5s");
    const root = node(
      undefined,
      node("session-part:a3:part1", node(undefined, firstFooter)),
      node("session-part:a3:part2", node(undefined, secondFooter)),
    );
    adapter.update("s1", root, [{ id: "a3", role: "assistant", time: { created: ms, completed: ms + 1000 } }]);

    expect(created).toHaveLength(1);
    expect(secondFooter.children[secondFooter.children.length - 1]).toBe(created[0]);
    expect(firstFooter.children).toEqual(["0.1s"]);
  });

  test("nu adauga timestamp cat timp mesajul nu s-a terminat", () => {
    for (const completed of [undefined, 0]) {
      const { adapter, created, errors } = harness();
      const { root, footer } = assistantTree("a4");
      adapter.update("s1", root, [{ id: "a4", role: "assistant", time: { created: ms, completed } }]);

      expect(errors).toHaveLength(0);
      expect(created).toHaveLength(0);
      expect(footer.children).toHaveLength(3);
    }
  });

  test("scade latimea spanurilor existente din buget", () => {
    const { adapter, created } = harness();
    const { root, footer } = assistantTree("a5");
    sized(footer, 22);
    adapter.update("s1", root, [{ id: "a5", role: "assistant", time: { created: ms, completed: ms + 1000 } }]);

    expect(created).toHaveLength(1);
    expect(created[0].children[0]).toBe(
      formatTimestamp(ms + 1000, { showDate: false, showSeconds: true }, now),
    );
    expect(footer.children[3]).toBe(" · ");
    expect(footer.children[4]).toBe(created[0]);
  });
});

describe("createAdapter config", () => {
  test("nu adauga nimic cand mesajele de utilizator sunt dezactivate", () => {
    const { adapter, created, errors } = harness({ userMessages: false });
    const user = userTree("u1");
    adapter.update("s1", user.root, [{ id: "u1", role: "user", time: { created: ms } }]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(0);
    expect(user.padded.children).toHaveLength(1);
  });

  test("nu adauga nimic cand mesajele asistentului sunt dezactivate", () => {
    const { adapter, created, errors } = harness({ assistantMessages: false });
    const assistant = assistantTree("a1");
    adapter.update("s1", assistant.root, [
      { id: "a1", role: "assistant", time: { created: ms, completed: ms + 1000 } },
    ]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(0);
    expect(assistant.footer.children).toHaveLength(3);
  });

  test("nu adauga nimic cand modulul este dezactivat", () => {
    const { adapter, created, errors } = harness({ enabled: false });
    const user = userTree("u1");
    const assistant = assistantTree("a1");
    const root = node(undefined, user.root, assistant.root);
    adapter.update("s1", root, [
      { id: "u1", role: "user", time: { created: ms } },
      { id: "a1", role: "assistant", time: { created: ms, completed: ms + 1000 } },
    ]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(0);
    expect(user.padded.children).toHaveLength(1);
    expect(assistant.footer.children).toHaveLength(3);
  });
});

describe("createAdapter update lifecycle", () => {
  test("al doilea update identic nu duplica timestampul", () => {
    const { adapter, created } = harness();
    const { root, padded } = userTree("m1");
    const messages = [{ id: "m1", role: "user" as const, time: { created: ms } }];
    adapter.update("s1", root, messages);
    adapter.update("s1", root, messages);

    expect(created).toHaveLength(1);
    expect(padded.children).toHaveLength(2);
  });

  test("ignora un layout necunoscut fara sa blocheze adapterul", () => {
    const { adapter, created, errors } = harness();
    const emptyRow = node("m-unknown");
    const valid = userTree("m-valid");
    const root = node(undefined, emptyRow, valid.root);
    adapter.update("s1", root, [
      { id: "m-unknown", role: "user", time: { created: ms } },
      { id: "m-valid", role: "user", time: { created: ms } },
    ]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(1);
    expect(valid.padded.children[0]).toBe(created[0]);
  });

  test("schimbarea sesiunii elimina inserarile si le reface", () => {
    const { adapter, created } = harness();
    const first = userTree("m1");
    const messages = [{ id: "m1", role: "user" as const, time: { created: ms } }];
    adapter.update("s1", first.root, messages);
    const oldStamp = created[0];

    const second = userTree("m1");
    adapter.update("s2", second.root, messages);

    expect(created).toHaveLength(2);
    expect(oldStamp.destroyed).toBe(true);
    expect(first.padded.children).toEqual([first.text]);
    expect(second.padded.children[0]).toBe(created[1]);
    expect(second.padded.children[1]).toBe(second.text);
  });

  test("o eroare de inserare distruge nodul si sesiunea urmatoare reia lucrul", () => {
    const { adapter, created, errors } = harness();
    const first = userTree("m1");
    const second = userTree("m2");
    second.padded.insertBefore = () => {
      throw new Error("boom");
    };
    const root = node(undefined, first.root, second.root);
    adapter.update("s1", root, [
      { id: "m1", role: "user", time: { created: ms } },
      { id: "m2", role: "user", time: { created: ms } },
    ]);

    expect(errors).toHaveLength(1);
    expect(created).toHaveLength(2);
    expect(created[0].destroyed).toBe(true);
    expect(created[1].destroyed).toBe(true);
    expect(first.padded.children).toEqual([first.text]);

    const next = userTree("m3");
    adapter.update("s2", next.root, [{ id: "m3", role: "user", time: { created: ms } }]);
    expect(errors).toHaveLength(1);
    expect(created).toHaveLength(3);
    expect(next.padded.children[0]).toBe(created[2]);
  });

  test("recalculeaza textul la trecerea de miezul noptii", () => {
    const { adapter, created, setNow } = harness();
    const { root, padded } = userTree("m1");
    const messages = [{ id: "m1", role: "user" as const, time: { created: ms } }];
    adapter.update("s1", root, messages);
    const overnight = now + 86_400_000;

    setNow(overnight);
    adapter.update("s1", root, messages);

    const expected = formatTimestamp(ms, stampOptions, overnight);
    expect(created).toHaveLength(2);
    expect(created[0].destroyed).toBe(true);
    expect(created[1].children[0]).toBe(expected);
    expect(created[1].children[0]).not.toBe(created[0].children[0]);
    expect(padded.children[0]).toBe(created[1]);
  });

  test("dispose de doua ori este sigur", () => {
    const { adapter, created } = harness();
    const { root, padded } = userTree("m1");
    adapter.update("s1", root, [{ id: "m1", role: "user", time: { created: ms } }]);
    const stamp = created[0];

    adapter.dispose();
    expect(padded.children).toHaveLength(1);
    expect(stamp.destroyed).toBe(true);

    adapter.dispose();
    expect(stamp.destroyed).toBe(true);
    expect(padded.children).toHaveLength(1);
  });
});
