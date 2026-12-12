import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ADA, CHATS, CREW, THREAD } from "./fixtures";
import { type Harness, start } from "./harness";

let h: Harness | undefined;
afterEach(async () => {
  await h?.cleanup();
  h = undefined;
});

test("the first call opens the unread chat and shows what others sent, once", async () => {
  h = await start();
  const out = await h.api.callTool("snapchat_new", {});
  expect(out).toContain(`## Ada Lovelace (person) · id \`${ADA}\``);
  expect(out).toContain("are you coming?");
  expect(out).toContain("[snap]");
  // The reader's own message is not news.
  expect(out).not.toContain("yes, on my way");
  expect(out).not.toContain("Weekend crew");
  expect(h.helper.runs("chats")).toHaveLength(1);
  expect(h.helper.runs("thread")).toHaveLength(1);
  expect(h.helper.runs("thread")[0]?.code).toContain(`"id":"${ADA}"`);
});

test("a second call shows nothing twice, and nothing at all when nothing changed", async () => {
  h = await start();
  await h.api.callTool("snapchat_new", {});
  await h.wait(6000);
  // Still unread in the rail, same messages in the chat: nothing new to show.
  const again = await h.api.callTool("snapchat_new", {});
  expect(again).toContain("Nothing new in text");
  expect(again).not.toContain("are you coming?");
  expect(h.helper.runs("thread")).toHaveLength(2);
  await h.wait(6000);
  h.helper.answer("chats", {
    ...CHATS,
    chats: CHATS.chats.map((c) => ({ ...c, unread: false })),
  });
  expect(await h.api.callTool("snapchat_new", {})).toContain("Nothing new: no chat shows unread");
  expect(h.helper.runs("thread")).toHaveLength(2);
});

test("a message that arrives later is the only one shown next time", async () => {
  h = await start();
  await h.api.callTool("snapchat_new", {});
  await h.wait(6000);
  h.helper.answer("thread", {
    ...THREAD,
    messages: [
      ...THREAD.messages,
      {
        from: "Ada Lovelace",
        mine: false,
        day: "Today",
        at: "14:10",
        text: "hello again",
        media: [],
      },
    ],
  });
  const out = await h.api.callTool("snapchat_new", {});
  expect(out).toContain("hello again");
  expect(out).not.toContain("are you coming?");
});

test("a read chat whose rail entry changed is opened too; one that did not is left alone", async () => {
  h = await start();
  await h.api.callTool("snapchat_new", {});
  // Remember the crew chat as seen with its current rail entry.
  h.snapchat.state.seen[CREW] = {
    keys: [],
    sig: (await import("../seen")).railSig({ snippet: "see you at 6", at: "5h" }),
  };
  await h.wait(6000);
  h.helper.answer("chats", {
    ...CHATS,
    chats: CHATS.chats.map((c) =>
      c.id === CREW ? { ...c, snippet: "bring snacks", at: "1m" } : { ...c, unread: false },
    ),
  });
  h.helper.answer("thread", {
    ...THREAD,
    messages: [
      { from: "Sam", mine: false, day: "Today", at: "15:00", text: "bring snacks", media: [] },
    ],
  });
  const out = await h.api.callTool("snapchat_new", {});
  expect(out).toContain("## Weekend crew (group)");
  expect(out).toContain("bring snacks");
  expect(h.helper.runs("thread").at(-1)?.code).toContain(`"id":"${CREW}"`);
});

test("at most max_chats chats are opened and the rest are said", async () => {
  h = await start();
  h.helper.answer("chats", { ...CHATS, chats: CHATS.chats.map((c) => ({ ...c, unread: true })) });
  const out = await h.api.callTool("snapchat_new", { max_chats: 2 });
  expect(h.helper.runs("thread")).toHaveLength(2);
  expect(out).toContain("1 more chat(s) have news; call snapchat_new again");
  // The unopened chat is not marked seen: the next call opens it.
  await h.wait(6000);
  await h.api.callTool("snapchat_new", { max_chats: 1 });
  expect(h.helper.runs("thread")).toHaveLength(3);
});

test("limit shows the newest per chat and says how many older ones were left out", async () => {
  h = await start();
  const out = await h.api.callTool("snapchat_new", { limit: 1 });
  expect(out).toContain("look at this");
  expect(out).not.toContain("are you coming?");
  expect(out).toContain("older unseen message(s) not shown");
});

test("the seen-state is kept in state.json and survives a restart", async () => {
  h = await start();
  await h.api.callTool("snapchat_new", {});
  const saved = JSON.parse(readFileSync(join(h.folder, "state.json"), "utf8")) as {
    seen: Record<string, { keys: string[] }>;
  };
  expect(saved.seen[ADA]?.keys.length).toBeGreaterThan(3);
  const folder = h.folder;
  h.stop();
  const again = await start({ folder });
  await again.wait(0);
  const out = await again.api.callTool("snapchat_new", {});
  expect(out).toContain("Nothing new in text");
  expect(out).not.toContain("are you coming?");
  h = again;
});

test("every chat opened is a read: the hour's cap limits how many are opened", async () => {
  h = await start();
  for (let i = 0; i < 88; i++) {
    h.snapchat.pacer.recordRead(h.clock.clock.now() - 3_000_000 + i);
  }
  h.helper.answer("chats", { ...CHATS, chats: CHATS.chats.map((c) => ({ ...c, unread: true })) });
  await h.api.callTool("snapchat_new", {});
  // 88 earlier reads + the list leaves one read: one chat is opened, not three.
  expect(h.helper.runs("thread")).toHaveLength(1);
});
