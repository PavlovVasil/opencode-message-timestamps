import { isEnabled } from "./config";
import type { Config } from "./config";
import { formatTimestamp } from "./timestamps";

export interface RenderNode {
  readonly id?: string;
  readonly children?: readonly unknown[];
  readonly fg?: string;
  add?(child: unknown): unknown;
  insertBefore?(child: unknown, anchor: unknown): unknown;
  remove?(child: unknown): unknown;
  destroy?(): void;
  getChildren?(): readonly unknown[];
}

export type NodeFactory = (id: string, text: string, color: string) => RenderNode;

export type TimelineMessage = {
  id: string;
  role: "user" | "assistant";
  time?: { created?: number; completed?: number };
};

export type AdapterDeps = {
  createNode: NodeFactory;
  getColor: () => string;
  getConfig: () => Config;
  now?: () => number;
  onError?: (error: unknown) => void;
};

export type Adapter = {
  update(root: RenderNode, messages: readonly TimelineMessage[]): void;
  dispose(): void;
};

type Placement = {
  node: RenderNode;
  parent: RenderNode;
};

function isRenderNode(value: unknown): value is RenderNode {
  return typeof value === "object" && value !== null;
}

function childList(node: RenderNode): readonly unknown[] {
  if (Array.isArray(node.children)) {
    return node.children;
  }
  if (node.getChildren !== undefined) {
    const children = node.getChildren();
    if (Array.isArray(children)) {
      return children;
    }
  }
  return [];
}

function positive(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function isTextLeaf(child: unknown): boolean {
  return isRenderNode(child) && childList(child).length === 0;
}

function holdsText(node: RenderNode): boolean {
  return childList(node).some((child) => typeof child === "string" || isTextLeaf(child));
}

// Descends single-child wrappers until the node that directly carries text
function deepestContainer(node: RenderNode): RenderNode {
  let current = node;
  for (;;) {
    if (holdsText(current)) {
      return current;
    }
    const children = childList(current);
    if (children.length !== 1) {
      return current;
    }
    const child = children[0];
    if (!isRenderNode(child) || childList(child).length === 0) {
      return current;
    }
    current = child;
  }
}

function findNode(root: RenderNode, predicate: (node: RenderNode) => boolean): RenderNode | null {
  const stack: RenderNode[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) {
      return null;
    }
    if (predicate(current)) {
      return current;
    }
    const children = childList(current);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (isRenderNode(child)) {
        stack.push(child);
      }
    }
  }
  return null;
}

function signatureOf(messages: readonly TimelineMessage[]): string {
  let signature = "";
  for (const message of messages) {
    const ms = message.role === "user" ? positive(message.time?.created) : positive(message.time?.completed);
    signature += `${message.id}:${message.role}:${ms ?? "-"};`;
  }
  return signature;
}

export function createAdapter(deps: AdapterDeps): Adapter {
  const placements = new Map<string, Placement>();
  let signature: string | null = null;
  let failed = false;

  const clear = (): void => {
    for (const placement of placements.values()) {
      try {
        placement.parent.remove?.(placement.node);
      } catch {
        // host teardown is best-effort
      }
      try {
        placement.node.destroy?.();
      } catch {
        // host teardown is best-effort
      }
    }
    placements.clear();
  };

  const fail = (error: unknown): void => {
    if (failed) {
      return;
    }
    failed = true;
    clear();
    deps.onError?.(error);
  };

  const textFor = (ms: number, config: Config): string =>
    formatTimestamp(ms, { showDate: config.showDate, showSeconds: config.showSeconds }, deps.now?.());

  const applyUser = (root: RenderNode, message: TimelineMessage, config: Config): void => {
    if (!isEnabled(config, "user")) {
      return;
    }
    const id = `message-timestamp:user:${message.id}`;
    if (placements.has(id)) {
      return;
    }
    const ms = positive(message.time?.created);
    if (ms === null) {
      return;
    }
    const row = findNode(root, (node) => node.id === message.id);
    if (row === null) {
      return;
    }
    const container = deepestContainer(row);
    const anchor = childList(container)[0];
    if (anchor === undefined) {
      return;
    }
    const node = deps.createNode(id, textFor(ms, config), deps.getColor());
    if (container.insertBefore !== undefined) {
      container.insertBefore(node, anchor);
    } else if (container.add !== undefined) {
      container.add(node);
    } else {
      return;
    }
    placements.set(id, { node, parent: container });
  };

  const applyAssistant = (root: RenderNode, message: TimelineMessage, config: Config): void => {
    if (!isEnabled(config, "assistant")) {
      return;
    }
    const id = `message-timestamp:assistant:${message.id}`;
    if (placements.has(id)) {
      return;
    }
    const ms = positive(message.time?.completed);
    if (ms === null) {
      return;
    }
    const prefix = `session-part:${message.id}:`;
    const row =
      findNode(root, (node) => node.id === message.id) ??
      findNode(root, (node) => typeof node.id === "string" && node.id.startsWith(prefix));
    if (row === null) {
      return;
    }
    const container = deepestContainer(row);
    if (childList(container).length === 0) {
      return;
    }
    const node = deps.createNode(id, textFor(ms, config), deps.getColor());
    if (container.add === undefined) {
      return;
    }
    container.add(node);
    placements.set(id, { node, parent: container });
  };

  const update = (root: RenderNode, messages: readonly TimelineMessage[]): void => {
    if (failed) {
      return;
    }
    const next = signatureOf(messages);
    if (next === signature) {
      return;
    }
    signature = next;
    try {
      const config = deps.getConfig();
      for (const message of messages) {
        if (message.role === "user") {
          applyUser(root, message, config);
        } else {
          applyAssistant(root, message, config);
        }
      }
    } catch (error) {
      fail(error);
    }
  };

  const dispose = (): void => {
    clear();
  };

  return { update, dispose };
}
