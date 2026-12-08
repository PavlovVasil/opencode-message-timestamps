import { RGBA, StyledText } from "@opentui/core";
import type { TextChunk } from "@opentui/core";
import { isEnabled } from "./config";
import type { Config } from "./config";
import { formatTimestamp } from "./timestamps";

export interface RenderNode {
  readonly id?: string;
  readonly children?: readonly unknown[];
  readonly fg?: unknown;
  add?(child: unknown): unknown;
  insertBefore?(child: unknown, anchor: unknown): unknown;
  remove?(child: unknown): unknown;
  destroy?(): void;
  getChildren?(): readonly unknown[];
  getTextChildren?(): readonly unknown[];
}

export type TimelineMessage = {
  id: string;
  role: "user" | "assistant";
  time?: { created?: number; completed?: number };
};

export type AdapterDeps = {
  getConfig: () => Config;
  now?: () => number;
  onError?: (error: unknown) => void;
};

export type Adapter = {
  update(sessionID: string, root: RenderNode, messages: readonly TimelineMessage[]): void;
  dispose(): void;
};

const SEPARATOR = " · ";
const USER_SUFFIX = "\n";

export type TextStamp = string | object;

const STAMP_KEY = Symbol.for("message-timestamps.stamps");

interface StampStore {
  stamped: Set<string>;
  signature: string | null;
}

function getStampStore(): StampStore {
  const existing: unknown = Reflect.get(globalThis, STAMP_KEY);
  if (typeof existing === "object" && existing !== null) {
    const store = existing as StampStore;
    if (typeof store.signature !== "string" && store.signature !== null) {
      store.signature = null;
    }
    return store;
  }
  const created: StampStore = { stamped: new Set<string>(), signature: null };
  Object.defineProperty(globalThis, STAMP_KEY, {
    value: created,
    configurable: true,
    enumerable: false,
    writable: true,
  });
  return created;
}

export function resetStampStore(): void {
  Reflect.deleteProperty(globalThis, STAMP_KEY);
}

type StampChunk = {
  readonly __isChunk: true;
  readonly text: string;
  readonly fg?: unknown;
};

// Host text nodes accept strings or branded StyledText; the brand symbol is global.
function stampValue(text: string, fg: unknown): TextStamp {
  try {
    const chunks: StampChunk[] = [{ __isChunk: true, text, ...(fg ? { fg } : {}) }];
    return new StyledText(chunks as unknown as TextChunk[]);
  } catch {
    return text;
  }
}

function stampColor(): unknown {
  return RGBA.fromInts(150, 150, 150, 255);
}

function addStamp(node: RenderNode, child: TextStamp): boolean {
  if (node.add === undefined) {
    return false;
  }
  try {
    node.add(child);
    return true;
  } catch {
    return false;
  }
}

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

function textChildList(node: RenderNode): readonly unknown[] {
  try {
    if (node.getTextChildren !== undefined) {
      const children = node.getTextChildren();
      if (Array.isArray(children)) {
        return children;
      }
    }
  } catch {
    return [];
  }
  return [];
}

function positive(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

// Only TextRenderable exposes getTextChildren; boxes may own a children array too.
function isTextLeaf(node: RenderNode): boolean {
  try {
    return typeof node.getTextChildren === "function";
  } catch {
    return false;
  }
}

function isContainer(node: RenderNode): boolean {
  try {
    return typeof node.getChildren === "function";
  } catch {
    return false;
  }
}

function findNodeByID(root: RenderNode, targetID: string): RenderNode | null {
  const seen = new Set<object>();
  const stack: RenderNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined || seen.has(node)) {
      continue;
    }
    seen.add(node);
    if (node.id === targetID) {
      return node;
    }
    const children = childList(node);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (isRenderNode(child) && !seen.has(child)) {
        stack.push(child);
      }
    }
  }
  return null;
}

function findLastMatch(root: RenderNode, predicate: (node: RenderNode) => boolean): RenderNode | null {
  let match: RenderNode | null = null;
  const seen = new Set<object>();
  const stack: RenderNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined || seen.has(node)) {
      continue;
    }
    seen.add(node);
    if (predicate(node)) {
      match = node;
    }
    const children = childList(node);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (isRenderNode(child) && !seen.has(child)) {
        stack.push(child);
      }
    }
  }
  return match;
}

function buildParentMap(root: RenderNode): Map<RenderNode, RenderNode> {
  const parents = new Map<RenderNode, RenderNode>();
  const seen = new Set<object>();
  const stack: RenderNode[] = [root];
  while (stack.length > 0 && parents.size < 4000) {
    const node = stack.pop();
    if (node === undefined || seen.has(node)) {
      continue;
    }
    seen.add(node);
    const children = childList(node);
    for (const child of children) {
      if (!isRenderNode(child) || seen.has(child) || parents.has(child)) {
        continue;
      }
      parents.set(child, node);
      stack.push(child);
    }
  }
  return parents;
}

function findTextLeafDescendant(start: RenderNode, maxDepth: number, cap: number): RenderNode | null {
  const seen = new Set<object>();
  const queue: Array<{ node: RenderNode; depth: number }> = [];
  for (const child of childList(start)) {
    if (isRenderNode(child)) {
      queue.push({ node: child, depth: 1 });
    }
  }
  let visited = 0;
  while (queue.length > 0 && visited < cap) {
    const entry = queue.shift();
    if (entry === undefined || seen.has(entry.node)) {
      continue;
    }
    seen.add(entry.node);
    visited += 1;
    if (isTextLeaf(entry.node)) {
      return entry.node;
    }
    if (entry.depth >= maxDepth) {
      continue;
    }
    for (const child of childList(entry.node)) {
      if (isRenderNode(child) && !seen.has(child)) {
        queue.push({ node: child, depth: entry.depth + 1 });
      }
    }
  }
  return null;
}

function signatureOf(sessionID: string, messages: readonly TimelineMessage[]): string {
  const lastID = messages.length > 0 ? messages[messages.length - 1].id : "-";
  let completed = 0;
  for (const message of messages) {
    if (message.role === "assistant" && positive(message.time?.completed) !== null) {
      completed += 1;
    }
  }
  return `${sessionID}|${messages.length}|${lastID}|${completed}`;
}

function referencesOtherMessage(
  nodeID: string,
  currentID: string,
  messages: readonly TimelineMessage[],
): boolean {
  for (const message of messages) {
    if (message.id === currentID) {
      continue;
    }
    if (nodeID === message.id || nodeID.startsWith(`session-part:${message.id}:`)) {
      return true;
    }
  }
  return false;
}

export function createAdapter(deps: AdapterDeps): Adapter {
  let failed = false;
  const store = getStampStore();
  const stamps = store.stamped;
  let userStamped = new WeakSet<object>();
  let footerStamped = new WeakSet<object>();

  const fail = (error: unknown): void => {
    if (failed) {
      return;
    }
    failed = true;
    deps.onError?.(error);
  };

  const textFor = (ms: number, config: Config, now: number): string =>
    formatTimestamp(ms, { showDate: config.showDate, showSeconds: config.showSeconds }, now);

  const applyUser = (
    root: RenderNode,
    sessionID: string,
    message: TimelineMessage,
    config: Config,
    now: number,
  ): void => {
    if (!isEnabled(config, "user")) {
      return;
    }
    const ms = positive(message.time?.created);
    if (ms === null) {
      return;
    }
    const row = findNodeByID(root, message.id);
    if (row === null) {
      return;
    }
    const leaf = findTextLeafDescendant(row, 6, 200);
    if (leaf === null) {
      return;
    }
    if (userStamped.has(leaf) || stamps.has(`u:${sessionID}:${message.id}`)) {
      return;
    }
    const value = textFor(ms, config, now) + USER_SUFFIX;
    const first = textChildList(leaf)[0];
    const fg = stampColor();
    const place = (child: TextStamp): boolean => {
      try {
        if (first !== undefined && leaf.insertBefore !== undefined) {
          leaf.insertBefore(child, first);
          return true;
        }
      } catch {
        return false;
      }
      return addStamp(leaf, child);
    };
    if (!place(stampValue(value, fg)) && !place(value)) {
      return;
    }
    userStamped.add(leaf);
    stamps.add(`u:${sessionID}:${message.id}`);
  };

  const applyAssistant = (
    root: RenderNode,
    sessionID: string,
    parentMap: Map<RenderNode, RenderNode>,
    message: TimelineMessage,
    config: Config,
    now: number,
    messages: readonly TimelineMessage[],
  ): void => {
    if (!isEnabled(config, "assistant")) {
      return;
    }
    const ms = positive(message.time?.completed);
    if (ms === null) {
      return;
    }
    const prefix = `session-part:${message.id}:`;
    const lastRow = findLastMatch(root, (node) => {
      if (typeof node.id !== "string") {
        return false;
      }
      return node.id === message.id || node.id.startsWith(prefix);
    });
    if (lastRow === null) {
      return;
    }
    const parent = parentMap.get(lastRow);
    if (parent === undefined) {
      return;
    }
    const siblings = childList(parent);
    const index = siblings.indexOf(lastRow);
    if (index < 0) {
      return;
    }
    const candidate = siblings[index + 1];
    if (!isRenderNode(candidate)) {
      return;
    }
    if (!isContainer(candidate) || isTextLeaf(candidate)) {
      return;
    }
    if (typeof candidate.id === "string" && referencesOtherMessage(candidate.id, message.id, messages)) {
      return;
    }
    const leaf = findTextLeafDescendant(candidate, 2, 20);
    if (leaf === null || leaf.add === undefined) {
      return;
    }
    if (footerStamped.has(leaf) || stamps.has(`a:${sessionID}:${message.id}`)) {
      return;
    }
    const value = SEPARATOR + textFor(ms, config, now);
    const fg = stampColor();
    if (!addStamp(leaf, stampValue(value, fg)) && !addStamp(leaf, value)) {
      return;
    }
    footerStamped.add(leaf);
    stamps.add(`a:${sessionID}:${message.id}`);
  };

  const update = (sessionID: string, root: RenderNode, messages: readonly TimelineMessage[]): void => {
    if (failed) {
      return;
    }
    const signature = signatureOf(sessionID, messages);
    if (store.signature === signature) {
      return;
    }
    store.signature = signature;
    try {
      const config = deps.getConfig();
      const now = deps.now?.() ?? Date.now();
      const parentMap = buildParentMap(root);
      for (const message of messages) {
        if (message.role === "user") {
          applyUser(root, sessionID, message, config, now);
        } else {
          applyAssistant(root, sessionID, parentMap, message, config, now, messages);
        }
      }
    } catch (error) {
      fail(error);
    }
  };

  const dispose = (): void => {};

  return { update, dispose };
}
