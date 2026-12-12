/**
 * Everything the page code looks for in Snapchat's web client (https://web.snapchat.com): roles,
 * aria labels, data attributes, text structure and the words the page shows in English and Swedish.
 * The table is sent into the tab as JSON beside the code, so a Snapchat change is a change to this
 * file and nothing else.
 *
 * Snapchat's class names are hashed, so none is used here. EVERY entry is UNVERIFIED: this plugin was
 * written without a signed-in web.snapchat.com to look at. docs/page-notes.md lists each assumption,
 * how to check it live and what to change when it is wrong.
 */

export const BASE_URL = "https://web.snapchat.com/";

/** The words the page shows, lower-cased, English then Swedish. Matched whole unless said "contains". */
export const LABELS = {
  /** Contains: a rail entry or its label that says it holds something the reader has not opened. */
  unread: ["unread", "new snap", "new chat", "new message", "oläst", "ny snap", "nytt meddelande"],
  /** Whole: the heading above the reader's own messages. */
  mine: ["me", "you", "jag", "du"],
  /** Whole: a row that is a snap tile, which cannot be read as text. */
  snap: ["snap", "new snap", "snap received", "snap opened"],
  /** Leading words of a row: a snap tile that may carry more after them ("Tap to view 5s"). */
  snapLead: ["tap to view", "tap to load", "tap to open", "tryck för att visa"],
  /** Whole: the send button's accessible name. */
  send: ["send", "skicka"],
  /** Contains: words on a page that wants the reader to sign in. */
  signIn: ["log in", "sign in", "logga in", "scan the qr code", "use your phone"],
};

/** The patterns, as CSS selectors and path fragments. */
export const SELECTORS = {
  /** The signed-out page, or Snapchat's login at accounts.snapchat.com. */
  loginForm:
    'form[action*="login"], input[name="accountIdentifier"], input[type="password"], [data-testid*="login"]',
  /** The hosts Snapchat sends a signed-out browser to. */
  loginHosts: ["accounts.snapchat.com"],
  /** Path fragments of a login page. */
  loginPaths: ["/login", "/accounts/"],
  /** The region of the open conversation (header, messages, composer); the rail lies outside it. */
  pane: 'main, [role="main"], [data-testid*="conversation-view"]',
  /** One conversation in the left rail, outside the pane. */
  railItem:
    '[role="listitem"], [role="option"], [role="row"], [data-testid*="conversation"], li[tabindex]',
  /** Attributes of a rail entry that may hold the conversation's id, tried in this order. */
  idAttrs: ["data-conversation-id", "data-id", "data-testid", "id"],
  /** A conversation id inside an attribute or a link: a UUID, as a regular expression source. */
  idPattern: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
  /** The pictures of a rail entry: two or more means a group. */
  avatar: 'img, [role="img"], canvas',
  /** The conversation's name in the header of the open pane. */
  paneTitle: 'h1, h2, [role="heading"], [data-testid*="title"]',
  /** One message (a bubble) in the open conversation. */
  messageRow: '[data-testid*="message"], [role="listitem"], [role="row"], li',
  /** The part of a message that holds the text. */
  messageText: '[dir="auto"], p, span',
  /** A sender's name above a run of messages, and a heading inside a row. */
  sender: '[data-testid*="sender"], h3, h4',
  /** A message's time. */
  time: 'time[datetime], [data-testid*="timestamp"], [data-testid*="time"]',
  /** A date separator between messages. */
  dateBreak: '[role="separator"], [data-testid*="date"]',
  /** The scrolling element that holds the messages. */
  scroller: '[role="log"], [role="grid"], [data-testid*="message-list"], [style*="overflow"]',
  /** The message composer: a contenteditable box, or a textarea. */
  composer: '[contenteditable="true"], textarea',
  /** Buttons of the pane, among which the send button. */
  sendButton: '[role="button"][aria-label], button[aria-label], button[type="submit"]',
  /** A picture or video inside a message. */
  image: "img",
  video: "video",
};

/** Numbers the page code needs. */
export const LIMITS = {
  /** A picture smaller than this on a side is an avatar or an emoji. */
  imageMin: 64,
  /** Pictures turned into data URLs per thread, and the most bytes of each. */
  maxImages: 8,
  maxImageBytes: 4_000_000,
  /** The pause between scrolls back, in ms, a person's. */
  pauseMin: 600,
  pauseMax: 1400,
  /** Polls of 200 ms for the page to show a chat list or a login: 15 s. */
  stateTries: 75,
  /** Polls of 200 ms for a conversation to open after a click: 10 s. */
  openTries: 50,
  /** Scrolls back at most, whatever the conversation. */
  maxScrolls: 25,
  /** Polls of 100 ms for the composer to empty after a send: 5 s. */
  submitTries: 50,
};

/** What is sent into the tab with every code string. */
export const TABLE = { ...SELECTORS, ...LIMITS, labels: LABELS };

export type Table = typeof TABLE;
