/**
 * The code strings sent into the reader's web.snapchat.com tab (`api.helper.run`, MAIN world). They
 * are data: a Snapchat change is a new release of this plugin, never a change to the Helper.
 *
 * Each string is a self-contained `(async () => { ... })()`. The functions of `page-fns.ts` are put
 * in with `fn.toString()`, the inputs are embedded as JSON, and the value it ends in is plain JSON
 * stamped with `version`. The first line is a comment naming the kind, which the tests' fake Helper
 * answers by.
 *
 * Snapchat has no public messaging API and its web client talks gRPC-web with end-to-end encrypted
 * bodies decrypted in the page, so the page is the only road: the code opens a conversation with a
 * click on its rail entry, reads the rendered bubbles, and types into the composer.
 */

import {
  pageChatOf,
  pageChats,
  pageEmbed,
  pageFetchImage,
  pageGather,
  pageHas,
  pageIdOf,
  pageIs,
  pageIsOpen,
  pageIsSnap,
  pageKey,
  pageLeaf,
  pageMedia,
  pageMessage,
  pageMessages,
  pageOpen,
  pageOpenNow,
  pageRailItems,
  pageSleep,
  pageState,
  pageTake,
  pageTexts,
  pageThread,
  pageTitle,
  pageUnread,
  pageWaitState,
  type ThreadArgs,
} from "./page-fns";
import {
  pageBoxText,
  pageCaretAtEnd,
  pageComposer,
  pageCountText,
  pageEmptied,
  pageFill,
  pageSend,
  pageSentShows,
  pageSubmit,
} from "./page-send";
import { LIMITS, TABLE } from "./selectors";

export const PAGE_VERSION = "2026-12-a";

export type CodeKind = "chats" | "thread" | "send";

type PageFn = (...args: never[]) => unknown;

/** What every code string needs to see a conversation list or a login. */
const STATE_HELPERS = [
  pageTexts,
  pageHas,
  pageIs,
  pageUnread,
  pageIdOf,
  pageChatOf,
  pageRailItems,
  pageState,
  pageWaitState,
];

/** And to open a conversation and read what is open. */
const OPEN_HELPERS = [
  ...STATE_HELPERS,
  pageTitle,
  pageIsOpen,
  pageOpenNow,
  pageOpen,
  pageIsSnap,
  pageMedia,
  pageMessage,
  pageLeaf,
  pageTake,
  pageMessages,
];

/** The string for one kind: the helper functions it needs, then the main one called with the inputs. */
function build(kind: CodeKind, main: PageFn, helpers: PageFn[], args: unknown): string {
  const source = [...helpers, main].map((fn) => fn.toString()).join("\n");
  const call = `${main.name}(document, ${JSON.stringify(TABLE)}, ${JSON.stringify(args)})`;
  return `/* snapchat:${kind} ${PAGE_VERSION} */\n(async () => {\n${source}\nreturn await ${call};\n})()`;
}

/** `{state, chats: [{id, name, snippet, at, unread, isGroup}]}` from the left rail. */
export function chatsCode(limit: number): string {
  const args = { version: PAGE_VERSION, limit, stateTries: LIMITS.stateTries };
  return build("chats", pageChats, STATE_HELPERS, args);
}

export type ThreadRequest = { id: string; name: string; skip: number; max: number };

/**
 * `{state, name, messages: [{from, mine, day, at, text, media}], hasMore}`: opens the conversation
 * `id` first, reads `max` messages after skipping the newest `skip`. The pause between scrolls back
 * is random between `pause.min` and `pause.max` ms, a person's by default.
 */
export function threadCode(
  request: ThreadRequest,
  pause = { min: LIMITS.pauseMin, max: LIMITS.pauseMax },
): string {
  const helpers = [...OPEN_HELPERS, pageKey, pageSleep, pageGather, pageFetchImage, pageEmbed];
  const args: ThreadArgs = {
    version: PAGE_VERSION,
    ...request,
    pauseMin: pause.min,
    pauseMax: pause.max,
    maxScrolls: LIMITS.maxScrolls,
    maxImages: LIMITS.maxImages,
    maxImageBytes: LIMITS.maxImageBytes,
    stateTries: LIMITS.stateTries,
    openTries: LIMITS.openTries,
  };
  return build("thread", pageThread, helpers, args);
}

/**
 * `{state, filled, sent, verified, reason}`: opens the conversation, checks its header names the
 * recipient, puts the text in the composer and submits it. Only after the reader confirmed the exact
 * text.
 */
export function sendCode(id: string, name: string, text: string): string {
  const helpers = [
    ...OPEN_HELPERS,
    pageCaretAtEnd,
    pageBoxText,
    pageComposer,
    pageFill,
    pageEmptied,
    pageSubmit,
    pageCountText,
    pageSentShows,
    pageSleep,
  ];
  const args = {
    version: PAGE_VERSION,
    id,
    name,
    text,
    stateTries: LIMITS.stateTries,
    openTries: LIMITS.openTries,
    submitTries: LIMITS.submitTries,
    shownTries: LIMITS.shownTries,
    typedMin: LIMITS.typedMin,
    typedMax: LIMITS.typedMax,
  };
  return build("send", pageSend, helpers, args);
}
