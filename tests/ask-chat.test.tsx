import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ASK_CHAT_ANSWER_MAX, ASK_CHAT_SCREEN_MAX, ASK_CHAT_TEXT_MAX, ASK_CHAT_TTL_S, ASK_SUMMARY_MAX, ASK_TTL_S, chatQuestion, cleanAnswer, cleanQuestion } from "@/lib/ask-mailbox";
import { awaitAnswer } from "@/lib/ask-mailbox-client";
import { handleAnswer, handleAsk, handleRead, handleTake, type AskAccess, type AskKv } from "@/lib/server/ask-mailbox";

/**
 * 2026-12-13, Josh, verbatim: "make sure the 'ask claude' button functions as we have introduced it in other projects
 * to ping directly back to this chat when asking questions ... It should open a text message like feature box in the
 * app to answer my questions instead of taking me out of the app to claude app or claude browser."
 * The codes are test values made here.
 */
vi.stubGlobal("React", React);
(globalThis as { React?: typeof React }).React = React;
vi.mock("next/navigation", () => ({ usePathname: () => "/ledger" }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => React.createElement("a", { href }, children) }));

import { AskChat, readPending, readThread, THREAD_KEPT } from "@/components/ask/AskChat";

const root = path.join(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const CODE = "0123456789abcdef0123456789abcdef";
const OTHER = "ffffffffffffffffffffffffffffffff";
function memKv(): AskKv & { data: Map<string, { v: string; ttl: number }> } {
  const data = new Map<string, { v: string; ttl: number }>();
  return { data, async get(k) { return data.get(k)?.v ?? null; }, async take(k) { const v = data.get(k)?.v ?? null; data.delete(k); return v; }, async setEx(k, v, s) { data.set(k, { v, ttl: s }); } };
}
const owner = (code: string | null = CODE): AskAccess => ({ synced: true, configured: true, code });
const chat = (code: string | null = CODE): AskAccess => ({ synced: false, configured: true, code });

describe("a typed question", () => {
  it("carries what was typed, the page and the words on it, each cut to its limit", () => {
    const q = chatQuestion({ desk: "NFL", page: "/ledger", screen: "Locked picks\n\n\n\n" + "x".repeat(ASK_CHAT_SCREEN_MAX * 2), text: "  why nine Jets bets?  " });
    expect(q).toMatchObject({ kind: "chat", desk: "NFL", page: "/ledger", note: "why nine Jets bets?", have: [], options: [], open: 0 });
    expect(q!.screen!.length).toBe(ASK_CHAT_SCREEN_MAX);
    expect(q!.screen!.startsWith("Locked picks\n\nx")).toBe(true);
    expect(cleanQuestion({ kind: "chat", note: "y".repeat(ASK_CHAT_TEXT_MAX + 50) })!.note.length).toBe(ASK_CHAT_TEXT_MAX);
  });
  it("is nothing without words, and an unknown kind is still refused", () => {
    expect(chatQuestion({ desk: "NFL", page: "/", screen: "page", text: "   " })).toBeNull();
    expect(cleanQuestion({ kind: "shell", note: "run this" })).toBeNull();
  });
  it("leaves the two pick questions exactly as they were", () => {
    const t = cleanQuestion({ kind: "ticket", desk: "MLB", have: [], options: [{ id: "a", line: "A" }], open: 1, note: "n" });
    expect(t).toEqual({ kind: "ticket", desk: "MLB", have: [], options: [{ id: "a", line: "A" }], open: 1, note: "n" });
  });
});

describe("through the mailbox", () => {
  it("waits 30 minutes, goes to the paired chat once, and the whole answer comes back to the owner only", async () => {
    const kv = memKv();
    const asked = await handleAsk(owner(), chatQuestion({ desk: "NFL", page: "/ledger", screen: "s", text: "hello" }), kv, 1000, () => "a".repeat(24));
    expect(asked).toEqual({ status: 200, body: { ok: true, id: "a".repeat(24) } });
    expect([...kv.data.values()].every((x) => x.ttl === ASK_CHAT_TTL_S)).toBe(true);
    expect((await handleTake(chat(OTHER), kv)).body.q).toBeNull();
    const got = (await handleTake(chat(), kv)).body.q as { kind: string; note: string; page: string };
    expect(got).toMatchObject({ kind: "chat", note: "hello", page: "/ledger" });
    expect((await handleTake(chat(), kv)).body.q).toBeNull();
    const long = "A".repeat(ASK_CHAT_ANSWER_MAX + 500);
    expect((await handleAnswer(chat(OTHER), { id: "a".repeat(24), text: long }, kv, 2000)).status).toBe(404);
    expect((await handleAnswer(chat(), { id: "a".repeat(24), text: long }, kv, 2000)).status).toBe(200);
    const back = (await handleRead(owner(), "a".repeat(24), kv)).body.answer as { text: string; summary: string; legIds: string[] };
    expect(back.text.length).toBe(ASK_CHAT_ANSWER_MAX);
    expect(back.summary.length).toBe(ASK_SUMMARY_MAX);
    expect(back.legIds).toEqual([]);
    expect((await handleRead({ synced: false, configured: true, code: CODE }, "a".repeat(24), kv)).status).toBe(401);
  });
  it("a pick answer is stored as before: no text, ten minutes", async () => {
    const kv = memKv();
    await handleAsk(owner(), { kind: "ticket", desk: "MLB", have: [], options: [{ id: "leg-1", line: "One" }], open: 1, note: "" }, kv, 1, () => "b".repeat(24));
    expect([...kv.data.values()].every((x) => x.ttl === ASK_TTL_S)).toBe(true);
    await handleAnswer(chat(), { id: "b".repeat(24), legIds: ["leg-1"], summary: "Because." }, kv, 2);
    expect((await handleRead(owner(), "b".repeat(24), kv)).body.answer).toEqual({ id: "b".repeat(24), legIds: ["leg-1"], summary: "Because.", at: 2 });
    expect(cleanAnswer({ id: "b".repeat(24), legIds: [], summary: "" }, 1)).toBeNull();
  });
  it("the page reads the whole answer when there is one", async () => {
    let t = 0;
    const fetcher = (async () => new Response(JSON.stringify({ ok: true, answer: { legIds: [], summary: "short", text: "the whole answer" } }), { status: 200 })) as unknown as typeof fetch;
    expect(await awaitAnswer("c".repeat(24), { sync: "test-phrase", fetcher, now: () => t, sleep: async (ms) => { t += ms; } })).toEqual({ legIds: [], summary: "short", text: "the whole answer" });
  });
});

describe("the box", () => {
  it("is a button on the page that opens a thread here, and nothing in it leaves the app", () => {
    const html = renderToStaticMarkup(createElement(AskChat));
    expect(html).toContain("data-ask-chat-button");
    expect(html).toContain('aria-controls="ask-chat"');
    expect(html).not.toContain("<a ");
    const src = read("src/components/ask/AskChat.tsx");
    expect(src).not.toMatch(/claude\.ai|target="_blank"|window\.open|api\.anthropic\.com|ANTHROPIC_API_KEY|x-api-key|\/api\/sharp|the-odds-api|ODDS_API/);
    expect(src.match(/href="([^"]+)"/g)).toEqual(['href="/settings"', 'href="/settings"']);
  });
  it("is mounted once, outside the per-page template", () => {
    expect(read("app/providers.tsx").split("<AskChat />").length - 1).toBe(1);
    expect(read("app/template.tsx")).not.toContain("AskChat");
  });
  it("keeps the thread and a waiting question on the device, and drops what is not one", () => {
    const turns = Array.from({ length: THREAD_KEPT + 5 }, (_, k) => ({ who: "you", text: `m${k}`, at: k }));
    expect(readThread(JSON.stringify(turns))).toHaveLength(THREAD_KEPT);
    expect(readThread(JSON.stringify([{ who: "system", text: "x", at: 1 }, { who: "claude", text: "ok", at: 2 }]))).toEqual([{ who: "claude", text: "ok", at: 2 }]);
    expect(readThread("not json")).toEqual([]);
    const now = 10_000_000;
    expect(readPending(JSON.stringify({ id: "d".repeat(24), at: now - 60_000 }), now)).toEqual({ id: "d".repeat(24), at: now - 60_000 });
    expect(readPending(JSON.stringify({ id: "d".repeat(24), at: now - ASK_CHAT_TTL_S * 1000 - 1 }), now)).toBeNull();
    expect(readPending(JSON.stringify({ id: "../x", at: now }), now)).toBeNull();
  });
  it("the listener never prints the code and the code is not in the repo's scripts", () => {
    const sh = read("tools/ask-listen.sh") + read("tools/ask-answer.sh");
    expect(sh).not.toMatch(/echo[^\n]*\$CODE\b/);
    expect(sh).not.toMatch(/[a-f0-9]{32}/);
    expect(sh).toContain('-H "x-pl-ask: $CODE"');
    expect(sh).not.toMatch(/api\/(cfb|nfl|mlb|sharp|generate|refill|ledger|odds)/);
  });
});
