import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NOT_KNOWN, SIGNED_OUT } from "../problem";
import { CANCELLED, MAX_TEXT } from "../tools";
import { ADA, CREW, SENT, SIGNED_OUT_PAGE } from "./fixtures";
import { type Harness, start } from "./harness";

let h: Harness | undefined;
afterEach(async () => {
  await h?.cleanup();
  h = undefined;
});

test("the cancel answer is exactly 'Not done: you cancelled' and nothing is typed", async () => {
  h = await start();
  h.api.answerConfirm(false);
  expect(await h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).toBe(
    "Not done: you cancelled",
  );
  expect(CANCELLED).toBe("Not done: you cancelled");
  expect(h.helper.runs("send")).toEqual([]);
  // A cancelled card does not use up the minute.
  expect(h.snapchat.state.lastWriteAt).toBe(0);
});

test("a plain card shows recipient and exact text, and the send reports it", async () => {
  h = await start();
  const out = await h.api.callTool("snapchat_send", { id: CREW, text: "  see you at 6  " });
  const card = h.api.confirms[0]?.spec;
  expect(card?.summary).toBe("Send this message to Weekend crew (group) on Snapchat.");
  expect(card?.content).toBe("To: Weekend crew (group)\n\nsee you at 6");
  expect(card?.details).toContain(`Conversation: ${CREW}`);
  expect(card?.details).toContain("see you at 6");
  expect(out).toBe(`Sent to Weekend crew (conversation ${CREW}).\nsee you at 6`);
  const [run] = h.helper.runs("send");
  expect(run?.code).toContain('"text":"see you at 6"');
  expect(run?.code).toContain('"name":"Weekend crew"');
  expect(run?.options["retry"]).toBe("never");
});

test("the tab comes to the front for a send, and not for a read", async () => {
  h = await start();
  await h.api.callTool("snapchat_chats", {});
  await h.api.callTool("snapchat_send", { id: ADA, text: "hi" });
  const tabs = h.helper.tabs();
  expect(tabs[0]?.active).toBe(false);
  expect(tabs.at(-1)?.active).toBe(true);
});

test("on a prifly with confirm-edit the card holds only the text, and the edited text goes out", async () => {
  h = await start({ editable: true });
  h.api.answerEdit("  Be there at 6  ");
  const out = await h.api.callTool("snapchat_send", { id: CREW, text: "Be there at 5" });
  expect(h.api.confirms).toEqual([]);
  const card = h.api.edits[0]?.spec;
  expect(card?.content).toBe("Be there at 5");
  expect(card?.summary).toBe("Send this message to Weekend crew (group) on Snapchat.");
  const [run] = h.helper.runs("send");
  expect(run?.code).toContain('"text":"Be there at 6"');
  expect(run?.code).not.toContain("Be there at 5");
  expect(out).toBe(
    `Sent to Weekend crew (conversation ${CREW}).\nThe reader edited the text before sending. What was submitted:\nBe there at 6`,
  );
});

test("an unedited editable card answers as a plain one", async () => {
  h = await start({ editable: true });
  const out = await h.api.callTool("snapchat_send", { id: ADA, text: "hello" });
  expect(out).toBe(`Sent to Ada Lovelace (conversation ${ADA}).\nhello`);
});

test("a cancelled, emptied or too long edit sends nothing", async () => {
  h = await start({ editable: true });
  h.api.answerEdit(null);
  expect(await h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).toBe(
    "Not done: you cancelled",
  );
  h.api.answerEdit("   ");
  expect(await h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).toContain(
    "you emptied the text",
  );
  h.api.answerEdit("x".repeat(MAX_TEXT + 1));
  expect(await h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).toContain("longer than");
  expect(h.helper.runs("send")).toEqual([]);
  expect(h.snapchat.state.lastWriteAt).toBe(0);
});

test("one write a minute: the second is refused before any card, with when to retry", async () => {
  h = await start();
  await h.api.callTool("snapchat_send", { id: ADA, text: "one" });
  const err = await h.api
    .callTool("snapchat_send", { id: ADA, text: "two" })
    .catch((e: Error) => e.message);
  expect(err).toContain("writes go out one a minute");
  expect(err).toContain("Try again in 60 s");
  expect(h.api.confirms).toHaveLength(1);
  expect(h.helper.runs("send")).toHaveLength(1);
  await h.wait(60_000);
  await h.api.callTool("snapchat_send", { id: CREW, text: "two" });
  expect(h.helper.runs("send")).toHaveLength(2);
});

test("the last write time survives a restart", async () => {
  h = await start();
  await h.api.callTool("snapchat_send", { id: ADA, text: "one" });
  const saved = JSON.parse(readFileSync(join(h.folder, "state.json"), "utf8")) as {
    lastWriteAt: number;
  };
  expect(saved.lastWriteAt).toBe(h.clock.clock.now());
});

test("an id the chat list does not hold sends nothing and asks for no card", async () => {
  h = await start();
  const err = await h.api
    .callTool("snapchat_send", { id: "nope", text: "hi" })
    .catch((e: Error) => e.message);
  expect(err).toContain("no chat with id nope");
  expect(h.api.confirms).toEqual([]);
  expect(h.helper.runs("send")).toEqual([]);
});

test("an unknown recipient is looked up once in the list, which is one paced read", async () => {
  h = await start();
  await h.api.callTool("snapchat_send", { id: ADA, text: "hi" });
  expect(h.helper.runs("chats")).toHaveLength(1);
  await h.wait(60_000);
  await h.api.callTool("snapchat_send", { id: CREW, text: "hi" });
  expect(h.helper.runs("chats")).toHaveLength(1);
});

test("signed out: nothing is sent, the minute is not used up, and the words say how to sign in", async () => {
  h = await start();
  await h.api.callTool("snapchat_chats", {});
  h.helper.answer("send", SIGNED_OUT_PAGE);
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).rejects.toThrow(
    SIGNED_OUT,
  );
  expect(h.snapchat.state.lastWriteAt).toBe(0);
});

test("the header not naming the recipient is a refusal that leaves the minute free", async () => {
  h = await start();
  h.helper.answer("send", {
    ...SENT,
    filled: false,
    sent: false,
    verified: false,
    reason: "wrong-chat",
  });
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).rejects.toThrow(
    "not the recipient's, so nothing was typed",
  );
  expect(h.snapchat.state.lastWriteAt).toBe(0);
});

test("text left in the box that did not go out is said, and the minute stays used", async () => {
  h = await start();
  h.helper.answer("send", { ...SENT, sent: false, verified: false, reason: "not-sent" });
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).rejects.toThrow(
    "is in Ada Lovelace's message box but did not go out",
  );
  expect(h.snapchat.state.lastWriteAt).toBeGreaterThan(0);
});

test("submitted but never seen in the chat is not confirmed, and never submitted twice", async () => {
  h = await start();
  h.helper.answer("send", { ...SENT, verified: false });
  const out = await h.api.callTool("snapchat_send", { id: ADA, text: "hi" });
  expect(out).toStartWith("Not confirmed: submitted to Ada Lovelace");
  await h.wait(60_000);
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).rejects.toThrow(
    "never sent again",
  );
  expect(h.helper.runs("send")).toHaveLength(1);
});

test("a lost answer is not known to have sent, and the same message is never sent again", async () => {
  h = await start();
  await h.api.callTool("snapchat_chats", {});
  h.helper.loseNext();
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).rejects.toThrow(NOT_KNOWN);
  await h.wait(60_000);
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).rejects.toThrow(
    "never sent again",
  );
  expect(h.helper.runs("send")).toHaveLength(1);
});

test("a Helper that never reached the page sent nothing and frees the minute", async () => {
  h = await start();
  await h.api.callTool("snapchat_chats", {});
  h.helper.failNext("not-paired", "send");
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).rejects.toThrow(
    "Not sent",
  );
  expect(h.snapchat.state.lastWriteAt).toBe(0);
});

test("a timeout may have sent: not known, never resent", async () => {
  h = await start();
  await h.api.callTool("snapchat_chats", {});
  h.helper.failNext("timeout", "send");
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).rejects.toThrow(NOT_KNOWN);
});

test("a prifly with no confirm card sends nothing", async () => {
  h = await start({ old: true });
  expect(await h.api.callTool("snapchat_send", { id: ADA, text: "hi" })).toContain(
    "cannot show a confirm card",
  );
  expect(h.helper.runs("send")).toEqual([]);
});

test("empty and over-long text are refused before anything", async () => {
  h = await start();
  await expect(h.api.callTool("snapchat_send", { id: ADA, text: "  " })).rejects.toThrow(
    "non-empty",
  );
  await expect(
    h.api.callTool("snapchat_send", { id: ADA, text: "x".repeat(MAX_TEXT + 1) }),
  ).rejects.toThrow("longer than");
  expect(h.helper.runs()).toEqual([]);
});

test("the tool takes one id and one text: no recipient list", async () => {
  h = await start();
  const tool = h.api.tools().find((t) => t.name === "snapchat_send");
  const schema = tool?.inputSchema as { properties: Record<string, unknown>; required: string[] };
  expect(Object.keys(schema.properties)).toEqual(["id", "text"]);
  expect(schema.required).toEqual(["id", "text"]);
  await expect(h.api.callTool("snapchat_send", { id: [ADA, CREW], text: "hi" })).rejects.toThrow(
    "id must be a non-empty string",
  );
});
