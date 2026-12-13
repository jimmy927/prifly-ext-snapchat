# What the plugin assumes about web.snapchat.com

Page code `2026-12-a` (`PAGE_VERSION` in `page.ts`). Checked live on 2026-12-12 and 2026-12-13; the next
section is what was seen and wins over the sections below it, which are the assumptions the plugin was
written from. Anything not in the next section is still **UNVERIFIED**. `test/fixtures/html/live.html` copies
the real markup with invented names; the other fixtures are invented.

## Seen live (2026-12-13)

- **Address**: web.snapchat.com redirects to `https://www.snapchat.com/web/`; an open chat adds its id to the
  path. Only one tab per account runs; a second shows "Too many tabs", and a click takes the session over.
- **Chat list**: `nav [role=listitem]`, name in `#title-<uuid>`, state in `#status-<uuid>`. The inner
  `[role=button]` takes the click. Reading the list and opening a closed chat both work.
- **Open chat**: a sibling of the panel that holds the `nav`, not `#comma1` (that holds a hidden ","). Messages
  are `ul#cv-<uuid> > li`, and that id is what says which chat is open. The list is its own scroller.
- **Day heading**: an `li` holding only `time[datetime="December 13"]`.
- **Sender**: in a chat between people, one person's messages in a row are one outer `li > div > ul`, each
  message an `li` of it. The first holds `header > div` (the name) and `header time[datetime]` (an ISO time);
  the rest have neither. The heading over the reader's own messages is "Me". System lines have no
  heading: ("YOU ARE USING SNAPCHAT FOR WEB") read as the other side's.
- **New group**: `button[title="New Chat"]`, then "Group", a click on a friend's row, the `Group Name` box and
  the submit button "Group Chat". With only one friend picked no group is made: the page opens the existing
  one-to-one chat instead. My AI cannot be a member ("hasn't added you as a friend").
- **Sending**: the box is `[role=textbox][contenteditable]`; `execCommand("insertText")` and a scripted Enter
  are accepted. Enter must come a moment after the text (`typedMin`, `typedMax`): in the same tick the page
  empties the box, logs nothing and sends nothing (seen four times). With the pause the first try arrived and
  was answered. An empty box is therefore no proof; one more message holding the text is (`pageSentShows`).
  Multi-line text has not been tried.
- **Hidden tab**: Chrome stretches timers to about 1 s each, and a screenshot needs the tab in front.
- **`snapchat_new`**: ran once with nothing unread and said so; never seen with a new message.
- **Not tried**: groups, pictures, snaps, a long chat's scroll back, signed out.

## Why the page, and not the web client's own requests

From public knowledge (not checked in this work): the web client is a React single-page app. Its messaging
goes over gRPC-web (`messagingcoreservice.MessagingCoreService/...` style calls such as `SyncConversations`,
`QueryMessages`, `CreateContentMessage`) with protobuf bodies, and message content is increasingly
end-to-end encrypted ("Fidelius"), decrypted by a wasm module inside the page. Calling that from outside the
page (as the Messenger plugin does for unencrypted chats) would need the protobuf schemas, the session and
the keys, none of which are public or stable. So there is **no `fetch` road in this plugin**: the one road is
the Helper's tab, driven like a person (click a chat in the left rail, read the bubbles, type, press Enter).
This is the road the Messenger plugin uses for its end-to-end encrypted chats (`page.ts`, `page-fns.ts`).

The Helper lane is `snapchat.com`, paced 5 s apart (50 % jitter), 90 an hour; the plugin's own `pacing.ts`
refuses sooner with when to retry (reads) and allows one write a minute.

## Suggested live check, in this order

1. Open web.snapchat.com signed out: does the tab end on `accounts.snapchat.com`, or show a QR / login page
   on web.snapchat.com? Run `snapchat_chats`: it should answer the "Not signed in" words (sections 1 and 2).
2. Signed in: `snapchat_chats`. Does it list your chats, with the right names, group flag and unread markers?
   If it says "neither a chat list nor a login" the rail selectors are wrong (section 3).
3. `snapchat_thread` on one chat with text, a picture and (if one exists) a snap: senders, times, day headings,
   `[snap]`, `[picture: path]`, and the scroll back with `cursor` (sections 4 to 6).
4. `snapchat_new` twice in a row: the second call must show nothing twice (section 7).
5. `snapchat_send` to a throwaway chat only, with a text you are happy to send: the card, then the bubble
   (section 8). Never test a send against someone who did not agree to it.

Record what each step returns as a scrubbed fixture in `test/fixtures/`, and replace the invented ones.

## 1. Where the tab goes (`BASE_URL`, the manifest's `helper.sites`, `helper.ts`)

| Assumption                                                                                                                                              | How to check                                                                   | If wrong                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `https://web.snapchat.com/` is the signed-in chat app, and the Helper's `tab(BASE_URL, {match: "prefix", reuse: true})` finds it again on the next call | Call two tools in a row; read `h.helper.tabs()` / the browser: one tab or two? | web.snapchat.com may redirect to `https://www.snapchat.com/web`. Then the reused tab never matches the prefix and a tab opens per call: set `BASE_URL` in `selectors.ts` to the final address (it is already in the manifest's sites) |
| A signed-out visit redirects to `accounts.snapchat.com`, and the Helper may still `run` code there (it is a listed site)                                | Sign out, call `snapchat_chats`                                                | Add the real login host to the manifest's `sites` and `SELECTORS.loginHosts`                                                                                                                                                          |
| `run` needs no `waitFor`: the code itself polls up to 15 s (`stateTries`) for a rail or a login                                                         | Watch the first call on a cold tab                                             | Raise `LIMITS.stateTries`; the Helper's own timeouts are `READ_TIMEOUT_MS` etc. in `snapchat.ts`                                                                                                                                      |

## 2. Signed in or out (`pageState` in `page-fns.ts`) - UNVERIFIED

Signed out when the host is in `SELECTORS.loginHosts` (`accounts.snapchat.com`), the path starts with one of
`loginPaths` (`/login`, `/accounts/`), a `loginForm` element exists (`form[action*="login"]`,
`input[name="accountIdentifier"]`, `input[type="password"]`, `[data-testid*="login"]`), or, with no chat list
at all, the first 2000 characters of text hold a sign-in phrase (`LABELS.signIn`: "log in", "scan the QR
code", ...). Signed in when the rail has at least one entry. Neither is `unknown`, which the tools report
as "neither a chat list nor a login" (never as signed out, so a changed page is not mistaken for a logout).

| Assumption                                                                                         | How to check                                                                                         | If wrong                          |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------- |
| A password field or login form exists only on a login page                                         | Open the signed-in app and run `document.querySelector(<loginForm>)` in the console: it must be null | Narrow `loginForm`                |
| A signed-out web.snapchat.com may show a QR code page instead of a form                            | Look at it signed out                                                                                | Add its words to `LABELS.signIn`  |
| The sign-in phrases never appear in the first 2000 characters of a signed-in page with no rail yet | Look at a slow load                                                                                  | Drop the text rule in `pageState` |

## 3. The chat list (`pageRailItems`, `pageChatOf`, `pageIdOf`, `pageUnread`) - UNVERIFIED

| Assumption                                                                                                                                                                                     | Selector / label                                                                       | How to check                                                                                                                                                     | If wrong                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| A conversation in the left rail is a `[role=listitem]`, `[role=option]`, `[role=row]`, `[data-testid*=conversation]` or `li[tabindex]` element **outside** the open conversation's pane        | `SELECTORS.railItem`, `pane`                                                           | Inspect a rail entry: role, data attributes                                                                                                                      | Change `railItem`; if the rail lies inside `main`, change `pane` (the rail is "everything not in the pane")                       |
| An entry's visible text is its name first, then the last line, then a short age ("2h", "Yesterday", "now")                                                                                     | `pageChatOf` reads text runs in order; the last run is the time when it matches `^(now | today                                                                                                                                                            | yesterday                                                                                                                         | \d+ ?(s | m   | min | h   | hr  | d   | w   | y))` | Compare `snapchat_chats` to the screen | Reorder or re-pattern in `pageChatOf` |
| The conversation id is a UUID in an attribute of the entry (`data-conversation-id`, `data-id`, `data-testid`, `id`) or in a link's `href` inside it; otherwise the id is `name:<display name>` | `SELECTORS.idAttrs`, `idPattern`                                                       | Look at the entry's attributes. **If no id is exposed, every id is `name:...`**, which breaks for two chats with one name (the second is dropped as a duplicate) | Find the real attribute; if there is none, ids by name are the best the page offers                                               |
| A group shows two or more avatar images/canvases                                                                                                                                               | `SELECTORS.avatar`                                                                     | Compare a group and a person                                                                                                                                     | Use a group icon, or a participant count in the text                                                                              |
| Unread is shown by an `aria-label` or visible text containing one of `LABELS.unread` ("unread", "new snap", "new chat", "new message", Swedish words), or `data-unread="true"`                 | `pageUnread`                                                                           | Have an unread chat and look                                                                                                                                     | Add the real wording; this is the least certain label of all: Snapchat may show only a coloured dot, which no selector here reads |
| Only entries already rendered are listed (the rail is not scrolled); at most `limit`                                                                                                           | `pageChats`                                                                            | Count the rail vs the answer                                                                                                                                     | Scroll the rail in `pageChats` before reading                                                                                     |
| The rail is the same list whatever the reader has open (Chat, not Stories or Spotlight)                                                                                                        | none                                                                                   | Open web.snapchat.com on another tab of the app                                                                                                                  | Click the Chat navigation item first (not implemented)                                                                            |

## 4. Opening a conversation (`pageOpen`, `pageTitle`) - UNVERIFIED

A click on the entry element opens it, and the pane's header (`SELECTORS.paneTitle`: `h1`, `h2`,
`[role=heading]`, `[data-testid*=title]`, inside `SELECTORS.pane` = `main`, `[role=main]`,
`[data-testid*=conversation-view]`) then **contains the chat's name** within 10 s (`openTries`). That header
check is also the guard that stops a message being typed into the wrong chat.

| Assumption                                                                                                   | If wrong                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `element.click()` on the entry (not on a child link) is enough for the React router                          | Click the first `a`/`[role=button]` inside it, or dispatch `mousedown`/`mouseup` too                                                                      |
| The header holds the name and nothing longer that hides it; a group's header shows its name, not its members | Compare with `includes`, as now; for unnamed groups the name is the member list and may not match the rail's. Then change both to compare normalised text |
| The URL does not change per chat (the plugin never navigates by URL)                                         | If it does (for example `/web/<uuid>`), prefer a link `href` for the id and navigate by it                                                                |

## 5. Messages (`pageMessages`, `pageTake`, `pageMessage`) - UNVERIFIED

Read in document order inside the pane: a **date separator** (`SELECTORS.dateBreak`: `[role=separator]`,
`[data-testid*=date]`) sets the day heading; a **sender heading** (`SELECTORS.sender`: `[data-testid*=sender]`,
`h3`, `h4`) sets who sends the messages that follow (or sits inside a message row); a **message row**
(`SELECTORS.messageRow`: `[data-testid*=message]`, `[role=listitem]`, `[role=row]`, `li`) that holds no other
message row is one message. Its text is the text runs left after removing sender, time and button elements.

| Assumption                                                                                                       | If wrong                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Snapchat's web chat shows a sender label (the friend's name, and "ME" for the reader) above each run of messages | If it is not a separate element, `from` falls back to the chat's name and **the reader's own messages read as theirs**. Then find another own-message marker (an alignment class is hashed; an `aria-label`, a `data-` attribute) and set `mine` from it in `pageMessage` |
| "Me" / "You" (English, Swedish "Jag"/"Du") whole-string means the reader                                         | Add the words to `LABELS.mine`                                                                                                                                                                                                                                            |
| A message's time is a `time[datetime]` or `[data-testid*=timestamp                                               | time]`                                                                                                                                                                                                                                                                    | Else `at` is empty; `seen.ts` still works, with less to tell two messages apart |
| Date separators say "Today", weekdays or dates; shown only as given                                              | n/a                                                                                                                                                                                                                                                                       |
| Text, snap tiles and media are in one row element; a bubble is not split over several rows                       | Messages may split in two; merge in `pageTake`                                                                                                                                                                                                                            |

## 6. Pictures, snaps, videos (`pageMedia`, `pageIsSnap`, `pageFetchImage`) - UNVERIFIED

- A picture is an `img` at least 64 px wide (`imageMin`) with a `src` (often `blob:`). The newest 8 are
  fetched from inside the page (`fetch(src)` -> data URL, at most 4 MB each) and saved to disk by the plugin
  (`threads/<id>/from-<cursor>-<n>.<ext>` in the plugin's folder). A picture that cannot be fetched stays
  `[picture]`. **Check** that a `blob:` or CDN URL fetches from the page (it may be CORS-blocked or expire).
- A **snap** is a row whose whole text is a snap tile's words (`LABELS.snap`: "tap to view", "tap to load",
  "new snap", ...). It is marked `[snap]` and **never opened** by the plugin (opening a snap marks it seen and
  may destroy it; that is the reader's decision). Check the real tile wording, and what an opened or expired
  snap says; unknown wording just shows as text.
- A **video** is a `video` element (`[video]`, no bytes saved). Stickers, GIFs, voice notes, calls and shared
  stories are not recognised: they show as their text, if any, or not at all (a row with nothing is dropped).
- The plugin does not claim these pictures are the originals: they are what the page shows.

## 7. Paging back and "new" (`pageGather`, `seen.ts`) - UNVERIFIED

- Paging back sets `scrollTop = 0` on `SELECTORS.scroller` (`[role=log]`, `[role=grid]`,
  `[data-testid*=message-list]`, `[style*=overflow]`), waits a person's 0.6 to 1.4 s, and reads again, until
  `skip + max` messages are in hand, two scrolls bring nothing new, or 25 scrolls are done. If `scroller` is
  wrong nothing scrolls and only the loaded messages are read (the answer then says "start of the chat as far
  as the page showed it", which may be untrue: **check that a long chat pages back**).
- The `cursor` is the number of newest messages already shown (an offset, not an id): if messages arrive
  between two calls, the pages shift by that many. A message has no id in the page, so `seen.ts` knows it by
  a hash of sender, day, time, text and media kinds: two identical messages in one minute count as one.
- `snapchat_new` opens a chat only when the rail shows it unread, or it was seen before and its rail line
  or time changed; the first call has no earlier state, so it shows the newest messages of the chats that
  show unread. A chat read on the reader's phone since drops its unread marker and is then skipped.

## 8. Sending (`pageSend`, `pageFill`, `pageSubmit`, `pageSentShows`) - UNVERIFIED

The send code opens the chat (section 4), requires the header to name the recipient, finds the composer
(`SELECTORS.composer`: `[contenteditable=true]` or `textarea`, inside the pane), requires it to be empty
(the reader's own unsent words are never sent or overwritten), puts the text in, presses Enter, and polls up
to 5 s for the box to empty. If it did not empty, it clicks the send button (an `aria-label` equal to one of
`LABELS.send`: "send", "skicka"). It then looks for the reader's own newest message holding the first 40
characters of the text: `verified`.

| Assumption                                                                                                                                                    | How to check                                | If wrong                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The composer is a `contenteditable` or `textarea`, and `document.execCommand("insertText")` (or the native value setter plus an `input` event) is taken by it | Try a send to a throwaway chat              | A Draft/Slate/Lexical editor may ignore it: dispatch a `beforeinput` `InputEvent` instead, or use the Helper's key input if it gains one                         |
| Enter sends (not Shift+Enter) and a synthetic `keydown` Enter is accepted                                                                                     | Same                                        | Click the send button first; the code already falls back to it after 1.5 s                                                                                       |
| Multi-line text: Enter would send mid-text, so line breaks are inserted with `insertLineBreak`                                                                | Send a two-line message to a throwaway chat | Use `insertParagraph`, or refuse multi-line text                                                                                                                 |
| The tab must be in front for `focus()` and typing to work: `snapchat_send` asks for `active: true`                                                            | n/a                                         | n/a                                                                                                                                                              |
| Sent = box empty again; verified = own bubble seen                                                                                                            | n/a                                         | A box that empties without a send (a reset) would read as sent: `verified` is the second opinion, and an unverified send is reported as such, never as a failure |

A result the plugin cannot read, a timeout or a lost answer is "not known whether the message went out", and
that exact (chat, text) is never sent again by the plugin until it restarts.

## 9. Not covered

- Message requests, spotlight, stories, calls, group management, reactions, replies, deleting, saving
  messages: nothing reads or does them.
- Typing a snap, a picture or a voice note: text only.
- Read receipts: opening a conversation in the tab marks its messages seen on Snapchat's side, as the
  reader's own opening it would. `snapchat_new` and `snapchat_thread` therefore have a visible effect to the
  other people in those chats; the prompt tells sessions to read only the chats a task needs.
- Snapchat's terms do not allow automated access; the risk of using this on your own account is yours.
