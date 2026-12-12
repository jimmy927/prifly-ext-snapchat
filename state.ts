/**
 * What the plugin keeps between runs, in `state.json` in its folder: the chats last read and when,
 * when the last write went out, and the seen-state of `snapchat_new`. Read tolerantly: a file that is
 * missing or damaged starts empty, never stops the plugin.
 */

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type ChatRow, parseRow } from "./results";
import type { SeenChat } from "./seen";

export type State = {
  chats: ChatRow[];
  /** When `chats` was read, epoch ms; 0 before the first read. */
  readAt: number;
  /** When the last message went out, epoch ms; 0 when none did. */
  lastWriteAt: number;
  /** The seen-state of `snapchat_new`, by conversation id. */
  seen: Record<string, SeenChat>;
};

export function emptyState(): State {
  return { chats: [], readAt: 0, lastWriteAt: 0, seen: {} };
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseSeen(value: unknown): Record<string, SeenChat> {
  const out: Record<string, SeenChat> = {};
  for (const [id, item] of Object.entries(record(value))) {
    const found = record(item);
    const keys = found["keys"];
    out[id] = {
      keys: Array.isArray(keys) ? keys.filter((x): x is string => typeof x === "string") : [],
      sig: typeof found["sig"] === "string" ? found["sig"] : "",
    };
  }
  return out;
}

export function parseState(value: unknown): State {
  const found = record(value);
  return {
    chats: Array.isArray(found["chats"]) ? found["chats"].flatMap((c) => parseRow(c) ?? []) : [],
    readAt: Number(found["readAt"]) || 0,
    lastWriteAt: Number(found["lastWriteAt"]) || 0,
    seen: parseSeen(found["seen"]),
  };
}

export async function loadState(folder: string): Promise<State> {
  try {
    return parseState(JSON.parse(await readFile(join(folder, "state.json"), "utf8")));
  } catch {
    return emptyState();
  }
}

/** Written beside the file and moved over it, so a crash never leaves half a file. */
export async function saveState(folder: string, state: State): Promise<void> {
  await mkdir(folder, { recursive: true });
  const target = join(folder, "state.json");
  // Unique per call: two saves in flight must not share one temp file.
  const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(temp, JSON.stringify(state, null, 2));
  await rename(temp, target);
}
