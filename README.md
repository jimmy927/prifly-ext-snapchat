# prifly-ext-snapchat

Your own Snapchat chats for any prifly session. Ask in plain words ("what is new on Snapchat", "read my
chat with Ada", "tell the weekend crew I'm on my way") and the session answers through four tools:
`mcp__prifly__snapchat_chats`, `snapchat_thread`, `snapchat_new` and `snapchat_send`.

Snapchat has no public messaging API, and its web client's own requests are gRPC-web with end-to-end
encrypted bodies decrypted in the page. So everything goes through the prifly Helper in your own signed-in
browser: a tab on web.snapchat.com, driven like a person (click a chat, read the bubbles, type, press
Enter). No Snap app, no OAuth, no second login, and the plugin never sees a password.

> **Status: unverified against a live Snapchat.** Every selector was written without a signed-in
> web.snapchat.com to look at. `docs/page-notes.md` lists each assumption, how to check it live and what to
> change. An odd answer (an empty chat list, a wrong sender) may be this plugin and not your account.

## What it does

- **`snapchat_chats`** lists recent chats, people and groups, with conversation ids and unread markers.
- **`snapchat_thread`** reads one conversation as Markdown, oldest first, and pages back with a `cursor`.
  Pictures are saved to disk where the page exposes them; snaps and videos show as `[snap]` and `[video]`
  (a snap is never opened for you).
- **`snapchat_new`** shows what others sent since the last call, per chat, each message once (the seen-state
  is in `state.json`). It opens only the chats that show unread or changed, at most 3 per call by default.
- **`snapchat_send`** sends one text to one person or group after you confirm it on a card with the
  recipient and the exact text. On a prifly with `confirm-edit` you can edit the text on the card, and the
  session is told what was really sent. Cancel answers exactly "Not done: you cancelled" and sends nothing.
- **Signed out** answers "Not signed in: sign in to web.snapchat.com in your Chrome (with the prifly Helper
  loaded), then try again." The plugin never logs in and never asks for a password.
- **One status line** in Settings → Extensions, drawn only from what tool calls already read.

## Pacing

Reads are at least 5 s apart and at most 90 an hour; a write is at most one a minute and a send is never
bulk. When a limit applies the tool answers with when to retry; it never sleeps or loops. The Helper's own
pace for the lane (5 s, 50 % jitter, 90 an hour) backs this up. Nothing is requested in the background: no
timer, no read when prifly starts or the Helper connects. Opening a chat in the tab marks it seen on
Snapchat. Snapchat's terms do not allow automated access; the risk of using this on your own account is yours.

## Needs

- A paired **prifly Helper** with **user scripts switched on** (Settings → Browser Helper).
- You signed in to web.snapchat.com in that browser.
- prifly with `api.confirm` and `api.status` (`@prifly/extension-api` v0.7.0). On an older prifly a send
  answers "Not done" and sends nothing.

## Files

| File                                              | What it is                                                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `prifly-extension.json`                           | The manifest: the Helper's sites and why (the manifest has no icon field)                             |
| `index.ts`                                        | What prifly imports: `activate`                                                                       |
| `tools.ts`                                        | The four MCP tools; the confirm card of a send; the `snapchat_new` flow                               |
| `snapchat.ts`                                     | The core: paced reads, the one write a minute, what a lost answer means                               |
| `pacing.ts`                                       | Read and write limits as pure functions                                                               |
| `seen.ts`                                         | The seen-state of `snapchat_new`                                                                      |
| `format.ts`                                       | Chats and threads as Markdown; pictures on disk                                                       |
| `page.ts`, `page-fns.ts`, `page-send.ts`          | The code that runs in the tab, as ordinary typed functions sent with `fn.toString()`                  |
| `selectors.ts`                                    | Every role, aria label, attribute and English / Swedish word the page code looks for                  |
| `results.ts`                                      | Tolerant parsers of what the page code returns                                                        |
| `helper.ts`                                       | The only module touching `api.helper`: status, the one tab, `run`, the pace                           |
| `state.ts`, `status.ts`, `problem.ts`, `clock.ts` | `state.json`; the status line; what is in the way; the clock                                          |
| `prompt.md`                                       | The session instructions added to every session's system prompt                                       |
| `docs/page-notes.md`                              | What is assumed about web.snapchat.com, what is unverified, and how to check it                       |
| `test/`                                           | Fakes of the api, the Helper and the clock; invented page answers (`fixtures.ts`) and html; the tests |

## Checks

`bun install`, `bun run test`, `bun run typecheck` and `bun run check` (biome: 500 lines per file, 120 per
function, cognitive complexity 15, no `any`, no `!`). Nothing uses a real network or browser. Where `bun run`
picks an old Node for `tsc` or `biome`, use `bun --bun run typecheck`.

## Try it in prifly

```sh
ln -s ~/src/prifly-ext-snapchat ~/.local/share/prifly/extensions/snapchat
```

Enable it in the Extensions dialog, pair the Helper, sign in to web.snapchat.com, then ask a session about
your Snapchat chats. Do `docs/page-notes.md`'s live check first.

## License and contributing

Source-available under the Functional Source License 1.1 with an Apache 2.0 future license (`LICENSE.md`): use it, change it and fix it freely, but not to offer a competing product. Each version becomes Apache 2.0 two years after its release.

Pull requests are welcome. Before one can be merged, its author signs the contributor agreement (`CLA.md`), which assigns the copyright in the contribution to The Startup Factory AB; the CLA bot asks for it on the pull request.
