/**
 * `snapchat_debug`: what the Helper's web.snapchat.com tab really is, for fixing the selectors
 * against the live page. Read-only: it clicks nothing and types nothing. It reports the tab the
 * Helper found, the page's address and title, how many elements each selector of `selectors.ts`
 * matches, an outline of the DOM (tags with their role, aria-label, data-testid and a little text),
 * and saves a screenshot of the tab to the calling session's scratchpad.
 */

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Helper } from "./helper";
import { SELECTORS } from "./selectors";

/** The probe run in the tab: plain JSON out, nothing changed. */
export function probeCode(selectors: Record<string, unknown>, maxLines: number): string {
  return `/* snapchat:debug */
(async () => {
  const sel = ${JSON.stringify(selectors)};
  const counts = {};
  for (const [k, v] of Object.entries(sel)) {
    if (typeof v !== "string") continue;
    try { counts[k] = document.querySelectorAll(v).length; } catch (e) { counts[k] = "bad selector"; }
  }
  const lines = [];
  const attrs = ["role", "aria-label", "data-testid", "id", "contenteditable", "href", "title", "type", "name"];
  const walk = (el, depth) => {
    if (lines.length >= ${maxLines} || depth > 40) return;
    const tag = el.tagName.toLowerCase();
    if (tag === "script" || tag === "style" || tag === "noscript" || tag === "svg" || tag === "path") return;
    const bits = [];
    for (const a of attrs) {
      const v = el.getAttribute(a);
      if (v !== null && v !== "") bits.push(a + "=" + JSON.stringify(v.slice(0, 80)));
    }
    const cls = typeof el.className === "string" ? el.className.trim().split(/\\s+/).slice(0, 3).join(".") : "";
    let own = "";
    for (const n of el.childNodes) if (n.nodeType === 3) own += n.textContent;
    own = own.trim().replace(/\\s+/g, " ").slice(0, 60);
    const kids = el.children.length;
    if (bits.length > 0 || own !== "" || kids !== 1 || depth < 3) {
      lines.push("  ".repeat(Math.min(depth, 30)) + tag + (cls ? "." + cls : "") + (bits.length ? " [" + bits.join(" ") + "]" : "") + (own ? ' "' + own + '"' : "") + (kids > 1 ? " (" + kids + ")" : ""));
    }
    for (const c of el.children) walk(c, depth + 1);
  };
  if (document.body) walk(document.body, 0);
  const text = (document.body && document.body.innerText || "").replace(/\\n{3,}/g, "\\n\\n").slice(0, 2500);
  // The page's own API calls so far (URL without query, how many times), and the NAMES of what it
  // keeps (cookie and storage keys, never a value): for finding a route that needs no tab.
  const calls = {};
  for (const e of performance.getEntriesByType("resource")) {
    if (e.initiatorType !== "fetch" && e.initiatorType !== "xmlhttprequest" && e.initiatorType !== "other") continue;
    const u = e.name.split("?")[0];
    calls[u] = (calls[u] || 0) + 1;
  }
  const cookieNames = document.cookie.split(";").map((c) => c.split("=")[0].trim()).filter(Boolean);
  let storageKeys = [];
  try { storageKeys = Object.keys(localStorage).slice(0, 80); } catch (e) {}
  // Five chained 100 ms timers: about 500 ms in a live tab, far more where Chrome throttles a hidden one.
  const t0 = performance.now();
  const chained = (async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 100)); return Math.round(performance.now() - t0); })();
  const timers = await Promise.race([chained, new Promise((r) => setTimeout(() => r("over 8000"), 8000))]);
  // How the page signed in and where its keys live: request kinds, statuses, sizes, store and field
  // NAMES and CryptoKey kinds only, never a value.
  const auth = performance.getEntriesByType("resource")
    .filter((e) => /accounts\\/sso|web-chat-session|fidelius|duplex|attestation/i.test(e.name))
    .map((e) => ({ url: e.name.split("?")[0], initiator: e.initiatorType, status: e.responseStatus, bodyBytes: e.encodedBodySize }));
  const stores = [];
  try {
    for (const d of await indexedDB.databases()) {
      const db = await new Promise((ok, no) => { const q = indexedDB.open(d.name); q.onsuccess = () => ok(q.result); q.onerror = no; });
      const s = {};
      for (const n of db.objectStoreNames) {
        const v = await new Promise((ok) => { const q = db.transaction(n).objectStore(n).getAll(null, 5); q.onsuccess = () => ok(q.result); q.onerror = () => ok([]); });
        s[n] = v.map((x) => x instanceof CryptoKey ? "CryptoKey " + x.algorithm.name + " " + x.type + " extractable=" + x.extractable : x && typeof x === "object" ? "{" + Object.keys(x).slice(0, 8).join(",") + "}" : typeof x);
      }
      db.close();
      stores.push({ db: d.name, stores: s });
    }
  } catch (e) { stores.push({ error: String(e) }); }
  let identity;
  try { identity = JSON.parse(localStorage.getItem("uds.e2eeIdentityKey.shared")).map((x) => ({ bytes: atob(x.data).length, updated: x.lastUpdatedTimestamp })); } catch (e) { identity = String(e); }
  return {
    auth,
    stores,
    identity,
    url: location.href,
    title: document.title,
    readyState: document.readyState,
    visibility: document.visibilityState,
    timers,
    calls,
    cookieNames,
    storageKeys,
    counts,
    outline: lines,
    truncated: lines.length >= ${maxLines},
    text,
  };
})()`;
}

type Probe = {
  url?: unknown;
  title?: unknown;
  readyState?: unknown;
  visibility?: unknown;
  timers?: unknown;
  auth?: unknown;
  stores?: unknown;
  identity?: unknown;
  calls?: Record<string, unknown>;
  cookieNames?: unknown[];
  storageKeys?: unknown[];
  counts?: Record<string, unknown>;
  outline?: unknown[];
  truncated?: unknown;
  text?: unknown;
};

/** The screenshot line: saved to the scratchpad, or why not. */
async function screenshotLine(
  helper: Helper,
  scratchpad: () => string,
  now: number,
): Promise<string> {
  const shot = await helper.screenshot();
  if (!shot.ok) return `Screenshot: failed (${shot.kind}): ${shot.message}`;
  const value = shot.value as { pngBase64?: unknown; width?: unknown; height?: unknown };
  if (typeof value.pngBase64 !== "string")
    return "Screenshot: the Helper answered without a picture.";
  try {
    const path = join(scratchpad(), `snapchat-tab-${now}.png`);
    await writeFile(path, Buffer.from(value.pngBase64, "base64"));
    return `Screenshot: ${path} (${String(value.width)}×${String(value.height)})`;
  } catch (caught) {
    return `Screenshot: taken but not saved: ${caught instanceof Error ? caught.message : String(caught)}`;
  }
}

/** Runs the probe and the screenshot, and answers in Markdown; failures are reported, not thrown. */
export async function debugReport(
  helper: Helper,
  scratchpad: () => string,
  maxLines: number,
  now: number,
): Promise<string> {
  const out: string[] = ["# Snapchat tab, as the Helper sees it", ""];
  const tab = await helper.ensureTab();
  out.push(
    tab.ok ? `Tab: ${JSON.stringify(tab.value)}` : `Tab: failed (${tab.kind}): ${tab.message}`,
  );
  out.push(await screenshotLine(helper, scratchpad, now));
  const probe = await helper.run(probeCode(SELECTORS, maxLines), {
    retry: "safe",
    timeoutMs: 30000,
  });
  if (!probe.ok) {
    out.push(`Probe: failed (${probe.kind}): ${probe.message}`);
    return out.join("\n");
  }
  const p = (probe.value ?? {}) as Probe;
  out.push(
    `URL: ${String(p.url)}`,
    `Title: ${String(p.title)} · readyState ${String(p.readyState)} · ${String(p.visibility)}`,
    `Timers: five chained 100 ms timeouts took ${String(p.timers)} ms`,
    "",
    "## Sign-in calls, key stores and identity (names, sizes and kinds only)",
    "```json",
    JSON.stringify({ auth: p.auth, stores: p.stores, identity: p.identity }, null, 1),
    "```",
    "",
    "## The page's own API calls (URL without query × count)",
    ...Object.entries(p.calls ?? {}).map(([u, n]) => `- ${u} × ${String(n)}`),
    "",
    `Cookie names (no values): ${(p.cookieNames ?? []).map(String).join(", ")}`,
    `localStorage keys (no values): ${(p.storageKeys ?? []).map(String).join(", ")}`,
    "",
    "## Selector matches",
    ...Object.entries(p.counts ?? {}).map(([k, v]) => `- ${k}: ${String(v)}`),
    "",
    `## DOM outline${p.truncated === true ? ` (first ${maxLines} lines)` : ""}`,
    "```",
    ...(p.outline ?? []).map(String),
    "```",
    "",
    "## Visible text (start)",
    "```",
    String(p.text ?? ""),
    "```",
  );
  return out.join("\n");
}
