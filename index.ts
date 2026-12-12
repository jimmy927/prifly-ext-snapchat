/**
 * Snapchat, in prifly: what prifly imports. A toolbox for sessions: they list and read the reader's
 * chats, see what is new, and send messages the reader confirms on a card. Everything goes through the
 * prifly Helper in the reader's own signed-in browser tab on web.snapchat.com; Snapchat has no public
 * messaging API. See README.md and docs/page-notes.md.
 */

import type { ExtensionApi } from "@prifly/extension-api";
import { type Clock, realClock } from "./clock";
import { createHelper } from "./helper";
import { Snapchat } from "./snapchat";
import { loadState } from "./state";
import { snapchatTools } from "./tools";

let current: Snapchat | null = null;

/** The running plugin, for the tests to look inside. */
export function running(): Snapchat | null {
  return current;
}

export async function activate(api: ExtensionApi): Promise<() => void> {
  return await activateWith(api, realClock);
}

/** `activate` with the clock given, which is how the tests move time by hand. */
export async function activateWith(api: ExtensionApi, clock: Clock): Promise<() => void> {
  const state = await loadState(api.folder);
  const snapchat = new Snapchat(api, createHelper(api), state, clock);
  current = snapchat;
  api.tools?.register(snapchatTools(() => current));
  const stop = snapchat.start();
  api.log("activated", { chats: state.chats.length });
  return () => {
    stop();
    current = null;
  };
}
