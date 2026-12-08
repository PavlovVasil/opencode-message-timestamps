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

const now = Date.UTC(2026, 5, 15, 12, 0, 0);
const ms = Date.UTC(2026, 5, 15, 6, 30, 45);

function harness(overrides: Partial<Config> = {}) {
  const created: FakeNode[] = [];
  const errors: unknown[] = [];
  const config: Config = { ...DEFAULT_CONFIG, ...overrides };
  const createNode: NodeFactory = (id, text) => {
    const result = node(id, text);
    created.push(result);
    return result;
  };
  const adapter = createAdapter({
    createNode,
    getColor: () => "#808080",
    getConfig: () => config,
    now: () => now,
    onError: (error) => errors.push(error),
  });
  return { adapter, created, errors, config };
}

function userTree(messageID: string, messageText = "hello"): { root: FakeNode; text: FakeNode } {
  const text = node(undefined, messageText);
  const root = node(undefined, node(messageID, node(undefined, node(undefined, text))));
  return { root, text };
}

function assistantTree(messageID: string, rowID = messageID): { root: FakeNode; footer: FakeNode } {
  const footer = node(undefined, node(undefined, "1.2s"), " · ", node(undefined, "stop"));
  const root = node(undefined, node(rowID, node(undefined, footer)));
  return { root, footer };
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

describe("createAdapter user messages", () => {
  test("insereaza timestampul inaintea textului utilizatorului", () => {
    const { adapter, created, errors } = harness();
    const { root, text } = userTree("m1");
    adapter.update(root, [{ id: "m1", role: "user", time: { created: ms } }]);

    expect(errors).toHaveLength(0);
    const stamp = created[0];
    expect(stamp.id).toBe("message-timestamp:user:m1");
    expect(text.children[0]).toBe(stamp);
    expect(text.children[1]).toBe("hello");
    expect(stamp.children?.[0]).toBe(formatTimestamp(ms, { showDate: true, showSeconds: true }, now));
  });

  test("navigheaza containere care expun doar getChildren", () => {
    const { adapter, created, errors } = harness();
    const text = node(undefined, "hello");
    const root = wrapper(undefined, [wrapper("m1", [wrapper(undefined, [wrapper(undefined, [text])])])]);
    adapter.update(root, [{ id: "m1", role: "user", time: { created: ms } }]);

    expect(errors).toHaveLength(0);
    expect(text.children[0]).toBe(created[0]);
  });
});

describe("createAdapter assistant messages", () => {
  test("adauga timestampul dupa ultimul span", () => {
    const { adapter, created, errors } = harness();
    const { root, footer } = assistantTree("a1");
    adapter.update(root, [{ id: "a1", role: "assistant", time: { created: ms, completed: ms + 1000 } }]);

    expect(errors).toHaveLength(0);
    const stamp = created[0];
    expect(stamp.id).toBe("message-timestamp:assistant:a1");
    expect(footer.children).toHaveLength(4);
    expect(footer.children[footer.children.length - 1]).toBe(stamp);
  });

  test("gaseste randul dupa id-ul de parte cand lipseste randul principal", () => {
    const { adapter, created, errors } = harness();
    const { root, footer } = assistantTree("a2", "session-part:a2:part1");
    adapter.update(root, [{ id: "a2", role: "assistant", time: { created: ms, completed: ms + 1000 } }]);

    expect(errors).toHaveLength(0);
    expect(created[0].id).toBe("message-timestamp:assistant:a2");
    expect(footer.children[footer.children.length - 1]).toBe(created[0]);
  });

  test("nu adauga timestamp cat timp mesajul nu s-a terminat", () => {
    for (const completed of [undefined, 0]) {
      const { adapter, created, errors } = harness();
      const { root, footer } = assistantTree("a3");
      adapter.update(root, [{ id: "a3", role: "assistant", time: { created: ms, completed } }]);

      expect(errors).toHaveLength(0);
      expect(created).toHaveLength(0);
      expect(footer.children).toHaveLength(3);
    }
  });
});

describe("createAdapter config", () => {
  test("nu adauga nimic cand mesajele de utilizator sunt dezactivate", () => {
    const { adapter, created, errors } = harness({ userMessages: false });
    const user = userTree("u1");
    adapter.update(user.root, [{ id: "u1", role: "user", time: { created: ms } }]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(0);
    expect(user.text.children).toHaveLength(1);
  });

  test("nu adauga nimic cand mesajele asistentului sunt dezactivate", () => {
    const { adapter, created, errors } = harness({ assistantMessages: false });
    const assistant = assistantTree("a1");
    adapter.update(assistant.root, [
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
    adapter.update(root, [
      { id: "u1", role: "user", time: { created: ms } },
      { id: "a1", role: "assistant", time: { created: ms, completed: ms + 1000 } },
    ]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(0);
    expect(user.text.children).toHaveLength(1);
    expect(assistant.footer.children).toHaveLength(3);
  });
});

describe("createAdapter update lifecycle", () => {
  test("al doilea update identic nu duplica timestampul", () => {
    const { adapter, created } = harness();
    const { root, text } = userTree("m1");
    const messages = [{ id: "m1", role: "user" as const, time: { created: ms } }];
    adapter.update(root, messages);
    adapter.update(root, messages);

    expect(created).toHaveLength(1);
    expect(text.children).toHaveLength(2);
  });

  test("ignora un layout necunoscut fara sa blocheze adapterul", () => {
    const { adapter, created, errors } = harness();
    const emptyRow = node("m-unknown");
    const valid = userTree("m-valid");
    const root = node(undefined, emptyRow, valid.root);
    adapter.update(root, [
      { id: "m-unknown", role: "user", time: { created: ms } },
      { id: "m-valid", role: "user", time: { created: ms } },
    ]);

    expect(errors).toHaveLength(0);
    expect(created).toHaveLength(1);
    expect(valid.text.children[0]).toBe(created[0]);
  });

  test("o eroare dura raporteaza o singura data si elimina inserarile", () => {
    const { adapter, created, errors } = harness();
    const first = userTree("m1");
    const second = userTree("m2");
    second.text.insertBefore = () => {
      throw new Error("boom");
    };
    const root = node(undefined, first.root, second.root);
    adapter.update(root, [
      { id: "m1", role: "user", time: { created: ms } },
      { id: "m2", role: "user", time: { created: ms } },
    ]);

    expect(errors).toHaveLength(1);
    expect(created[0].destroyed).toBe(true);
    expect(first.text.children).toHaveLength(1);

    const next = userTree("m3");
    adapter.update(next.root, [{ id: "m3", role: "user", time: { created: ms } }]);
    expect(errors).toHaveLength(1);
    expect(created).toHaveLength(2);
    expect(next.text.children).toHaveLength(1);
  });

  test("dispose de doua ori este sigur", () => {
    const { adapter, created } = harness();
    const { root, text } = userTree("m1");
    adapter.update(root, [{ id: "m1", role: "user", time: { created: ms } }]);
    const stamp = created[0];

    adapter.dispose();
    expect(text.children).toHaveLength(1);
    expect(stamp.destroyed).toBe(true);

    adapter.dispose();
    expect(stamp.destroyed).toBe(true);
    expect(text.children).toHaveLength(1);
  });
});
