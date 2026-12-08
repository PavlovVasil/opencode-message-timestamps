import { isEnabled } from "./config";
import type { Config } from "./config";
import { formatForWidth, formatTimestamp } from "./timestamps";

export interface RenderNode {
  readonly id?: string;
  readonly children?: readonly unknown[];
  readonly fg?: string;
  readonly width?: number;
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
  update(sessionID: string, root: RenderNode, messages: readonly TimelineMessage[]): void;
  dispose(): void;
};

type Placement = {
  node: RenderNode;
  parent: RenderNode;
};

type InsertPoint = {
  container: RenderNode;
  anchor: RenderNode;
};

const DAY_MS = 86_400_000;
const SEPARATOR = " · ";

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

function usableWidth(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

// Visible character count of the strings nested under a node.
function textWidth(node: RenderNode): number {
  let total = 0;
  for (const child of childList(node)) {
    if (typeof child === "string") {
      total += child.length;
    } else if (isRenderNode(child)) {
      total += textWidth(child);
    }
  }
  return total;
}

// A node carries text only through string children; childless renderables are containers.
function holdsText(node: RenderNode): boolean {
  return childList(node).some((child) => typeof child === "string");
}

function textChild(node: RenderNode): RenderNode | null {
  for (const child of childList(node)) {
    if (isRenderNode(child) && holdsText(child)) {
      return child;
    }
  }
  return null;
}

// User text sits under single-child wrappers; the stamp is a sibling before the text node.
function findUserInsertPoint(row: RenderNode): InsertPoint | null {
  let current = row;
  for (;;) {
    const anchor = textChild(current);
    if (anchor !== null) {
      return { container: current, anchor };
    }
    const children = childList(current);
    if (children.length !== 1) {
      return null;
    }
    const child = children[0];
    if (!isRenderNode(child) || childList(child).length === 0) {
      return null;
    }
    current = child;
  }
}

// Assistant footer is the deepest node on a single-child chain that carries text.
function findAssistantContainer(row: RenderNode): RenderNode | null {
  let current = row;
  for (;;) {
    if (holdsText(current)) {
      return current;
    }
    const children = childList(current);
    if (children.length !== 1) {
      return null;
    }
    const child = children[0];
    if (!isRenderNode(child) || childList(child).length === 0) {
      return null;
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

function findLastNode(root: RenderNode, predicate: (node: RenderNode) => boolean): RenderNode | null {
  let match: RenderNode | null = null;
  const stack: RenderNode[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) {
      return match;
    }
    if (predicate(current)) {
      match = current;
    }
    const children = childList(current);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (isRenderNode(child)) {
        stack.push(child);
      }
    }
  }
  return match;
}

function isAttached(placement: Placement): boolean {
  if (placement.parent.getChildren !== undefined) {
    const children = placement.parent.getChildren();
    if (Array.isArray(children)) {
      return children.includes(placement.node);
    }
  }
  return childList(placement.parent).includes(placement.node);
}

function destroyNode(node: RenderNode): void {
  try {
    node.destroy?.();
  } catch {
    // node teardown is best-effort
  }
}

function insertNode(container: RenderNode, node: RenderNode, anchor: RenderNode | null): boolean {
  try {
    if (anchor !== null && container.insertBefore !== undefined) {
      container.insertBefore(node, anchor);
      return true;
    }
    if (container.add !== undefined) {
      container.add(node);
      return true;
    }
  } catch (error) {
    destroyNode(node);
    throw error;
  }
  destroyNode(node);
  return false;
}

function signatureOf(messages: readonly TimelineMessage[], dayBucket: number): string {
  let signature = `${dayBucket};`;
  for (const message of messages) {
    const ms = message.role === "user" ? positive(message.time?.created) : positive(message.time?.completed);
    signature += `${message.id}:${message.role}:${ms ?? "-"};`;
  }
  return signature;
}

export function createAdapter(deps: AdapterDeps): Adapter {
  const placements = new Map<string, Placement>();
  let sessionID: string | null = null;
  let dayBucket: number | null = null;
  let signature: string | null = null;
  let failed = false;

  const clear = (): void => {
    for (const placement of placements.values()) {
      try {
        placement.parent.remove?.(placement.node);
      } catch {
        // host teardown is best-effort
      }
      destroyNode(placement.node);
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

  const textFor = (ms: number, config: Config, now: number, width: number | null): string | null => {
    const options = { showDate: config.showDate, showSeconds: config.showSeconds };
    if (width === null) {
      return formatTimestamp(ms, options, now);
    }
    const shortest = formatTimestamp(ms, { showDate: false, showSeconds: false }, now);
    if (shortest.length > width) {
      return null;
    }
    return formatForWidth(ms, { ...options, width }, now);
  };

  const reserve = (id: string): boolean => {
    const existing = placements.get(id);
    if (existing === undefined) {
      return true;
    }
    if (isAttached(existing)) {
      return false;
    }
    placements.delete(id);
    return true;
  };

  const applyUser = (root: RenderNode, message: TimelineMessage, config: Config, now: number): void => {
    if (!isEnabled(config, "user")) {
      return;
    }
    const id = `message-timestamp:user:${message.id}`;
    if (!reserve(id)) {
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
    const point = findUserInsertPoint(row);
    if (point === null) {
      return;
    }
    const text = textFor(ms, config, now, usableWidth(point.container.width));
    if (text === null) {
      return;
    }
    const node = deps.createNode(id, text, deps.getColor());
    if (!insertNode(point.container, node, point.anchor)) {
      return;
    }
    placements.set(id, { node, parent: point.container });
  };

  const applyAssistant = (root: RenderNode, message: TimelineMessage, config: Config, now: number): void => {
    if (!isEnabled(config, "assistant")) {
      return;
    }
    const id = `message-timestamp:assistant:${message.id}`;
    if (!reserve(id)) {
      return;
    }
    const ms = positive(message.time?.completed);
    if (ms === null) {
      return;
    }
    const prefix = `session-part:${message.id}:`;
    // Only the last part row renders the footer, so it wins over earlier part rows.
    const row =
      findLastNode(root, (node) => typeof node.id === "string" && node.id.startsWith(prefix)) ??
      findNode(root, (node) => node.id === message.id);
    if (row === null) {
      return;
    }
    const container = findAssistantContainer(row);
    if (container === null || container.add === undefined) {
      return;
    }
    const width = usableWidth(container.width);
    const budget = width === null ? null : width - textWidth(container) - SEPARATOR.length;
    const text = textFor(ms, config, now, budget);
    if (text === null) {
      return;
    }
    const node = deps.createNode(id, text, deps.getColor());
    try {
      container.add(SEPARATOR);
      container.add(node);
    } catch (error) {
      destroyNode(node);
      throw error;
    }
    placements.set(id, { node, parent: container });
  };

  const update = (nextSessionID: string, root: RenderNode, messages: readonly TimelineMessage[]): void => {
    if (nextSessionID !== sessionID) {
      sessionID = nextSessionID;
      clear();
      signature = null;
      failed = false;
    }
    if (failed) {
      return;
    }
    const now = deps.now?.() ?? Date.now();
    const bucket = Math.floor(now / DAY_MS);
    if (dayBucket !== bucket) {
      dayBucket = bucket;
      clear();
    }
    const next = signatureOf(messages, bucket);
    if (next === signature) {
      return;
    }
    signature = next;
    try {
      const config = deps.getConfig();
      for (const message of messages) {
        if (message.role === "user") {
          applyUser(root, message, config, now);
        } else {
          applyAssistant(root, message, config, now);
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
