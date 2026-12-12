/** The one line Settings → Extensions shows for this plugin (`api.status`). */

import type { Problem } from "./problem";
import type { State } from "./state";

export const NOT_CHECKED =
  "Not checked yet: asks Snapchat only when a session uses a Snapchat tool";

/** "14:02": the local time of day, as the status line shows when a tool call last read. */
export function timeOfDay(ms: number): string {
  const at = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(at.getHours())}:${two(at.getMinutes())}`;
}

/**
 * "Connected through Chrome 154 · 12 chats · 3 unread · checked 14:02", or what is in the way ("Sign
 * in to web.snapchat.com in your Chrome"). Drawn only from what tool calls already read.
 */
export function statusLine(problem: Problem | null, browser: string, state: State): string {
  if (problem !== null) return problem.title;
  if (state.readAt === 0) return NOT_CHECKED;
  const count = state.chats.length;
  const unread = state.chats.filter((chat) => chat.unread).length;
  const through = browser === "" ? "your browser" : browser;
  return `Connected through ${through} · ${count} chat${count === 1 ? "" : "s"} · ${unread} unread · checked ${timeOfDay(state.readAt)}`;
}
