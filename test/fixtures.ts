/**
 * What the page functions return, as objects (invented: nothing here was recorded from a live
 * Snapchat). The tests feed them to the plugin through the fake Helper, so they pass whether or not
 * the real page looks anything like it: docs/page-notes.md says how to record real ones.
 */

export const VERSION = "2026-12-a";

export const CHATS = {
  version: VERSION,
  state: "signed-in",
  chats: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Ada Lovelace",
      snippet: "New Snap",
      at: "2h",
      unread: true,
      isGroup: false,
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Weekend crew",
      snippet: "see you at 6",
      at: "5h",
      unread: false,
      isGroup: true,
    },
    {
      id: "name:Grace",
      name: "Grace",
      snippet: "ok",
      at: "1d",
      unread: false,
      isGroup: false,
    },
  ],
};

export const ADA = "11111111-1111-4111-8111-111111111111";
export const CREW = "22222222-2222-4222-8222-222222222222";

export const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export const THREAD = {
  version: VERSION,
  state: "signed-in",
  name: "Ada Lovelace",
  hasMore: true,
  messages: [
    {
      from: "Ada Lovelace",
      mine: false,
      day: "Today",
      at: "14:01",
      text: "are you coming?",
      media: [],
    },
    { from: "You", mine: true, day: "Today", at: "14:02", text: "yes, on my way", media: [] },
    {
      from: "Ada Lovelace",
      mine: false,
      day: "Today",
      at: "14:03",
      text: "",
      media: [{ kind: "picture", src: "blob:https://web.snapchat.com/a", dataUrl: PNG }],
    },
    {
      from: "Ada Lovelace",
      mine: false,
      day: "Today",
      at: "14:04",
      text: "",
      media: [{ kind: "snap", src: "" }],
    },
    {
      from: "Ada Lovelace",
      mine: false,
      day: "Today",
      at: "14:05",
      text: "look at this",
      media: [
        { kind: "video", src: "blob:https://web.snapchat.com/v" },
        { kind: "picture", src: "blob:https://web.snapchat.com/b" },
      ],
    },
  ],
};

export const SENT = {
  version: VERSION,
  state: "signed-in",
  filled: true,
  sent: true,
  verified: true,
  reason: "",
};

export const SIGNED_OUT_PAGE = { version: VERSION, state: "signed-out" };
