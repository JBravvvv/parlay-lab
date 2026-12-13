"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ASK_CHAT_TEXT_MAX, ASK_CHAT_TTL_S, ASK_CHAT_WAIT_MS, ASK_PAIR_KEY, chatQuestion } from "@/lib/ask-mailbox";
import { awaitAnswer, readPairCode, sendQuestion } from "@/lib/ask-mailbox-client";
import { bumpAskUsage } from "@/lib/ask-claude";
import { getSyncKey } from "@/lib/ledgerSync";
import { askContextText, pageText } from "@/lib/ask-context";
import { SPORT_META, useSport } from "@/lib/sport";

/**
 * ASK CLAUDE, ON EVERY PAGE, AS A TEXT THREAD (2026-12-13, Josh: "It should open a text message like feature box in
 * the app to answer my questions instead of taking me out of the app to claude app or claude browser ... ping
 * directly back to this chat").
 *
 * One round button on every page opens a message thread that stays inside Parlay Lab. What is typed goes through the
 * mailbox (src/lib/ask-mailbox.ts, kind "chat") with the page it was asked from and the words on that page; the chat
 * that built the app, running on Josh's Mac, collects it and writes back. No key, no call to Claude from the app, no
 * link out. The thread and a question still waiting are kept on the device, so leaving the page, closing the box or
 * closing the app loses nothing: the answer is picked up the next time the box is on screen.
 *
 * Mounted once in app/providers.tsx, outside the per-page template, so it does not blink on a tab change.
 */
export const ASK_THREAD_KEY = "pl_ask_chat_v1";
export const ASK_PENDING_KEY = "pl_ask_chat_pending_v1";
export const THREAD_KEPT = 60;

export type ChatTurn = { who: "you" | "claude" | "note"; text: string; at: number };
type Pending = { id: string; at: number; /** the "no answer yet" line has been shown for this question */ noted?: boolean };

const store = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** the stored thread, or an empty one for anything that is not a thread */
export function readThread(raw: string | null | undefined): ChatTurn[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(v)) return [];
    return v
      .filter((t): t is ChatTurn => !!t && typeof t === "object" && typeof (t as ChatTurn).text === "string" && typeof (t as ChatTurn).at === "number" && ["you", "claude", "note"].includes((t as ChatTurn).who))
      .slice(-THREAD_KEPT);
  } catch {
    return [];
  }
}

/** a question still worth waiting for: sent, and not older than the mailbox keeps it */
export function readPending(raw: string | null | undefined, now: number): Pending | null {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<Pending>) : null;
    if (!v || typeof v.id !== "string" || !/^[a-f0-9]{16,64}$/.test(v.id) || typeof v.at !== "number") return null;
    return now - v.at < ASK_CHAT_TTL_S * 1000 ? { id: v.id, at: v.at, ...(v.noted ? { noted: true } : {}) } : null;
  } catch {
    return null;
  }
}

/** the words on the page being looked at, for context; the chat box itself is left out */
function screenText(): string {
  try {
    const data = askContextText();
    return [data, "## Everything on the page\n" + pageText(document.querySelector("main") ?? document.body)].filter(Boolean).join("\n\n");
  } catch {
    return "";
  }
}

const timeOf = (at: number) => {
  try {
    return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
};

export function AskChat() {
  const pathname = usePathname() ?? "/";
  const sport = useSport();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [paired, setPaired] = useState<boolean | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [unread, setUnread] = useState(false);
  const waitingFor = useRef<string | null>(null);
  const openNow = useRef(open);
  openNow.current = open;
  const end = useRef<HTMLDivElement | null>(null);

  /* the device's own copy: read once after mount, written on every change */
  useEffect(() => {
    const s = store();
    setTurns(readThread(s?.getItem(ASK_THREAD_KEY)));
    setPending(readPending(s?.getItem(ASK_PENDING_KEY), Date.now()));
    const pair = () => setPaired(!!readPairCode(store()));
    pair();
    const onStore = (e: StorageEvent) => { if (e.key === ASK_PAIR_KEY) pair(); };
    window.addEventListener("storage", onStore);
    window.addEventListener("pl-ask-pair", pair);
    return () => { window.removeEventListener("storage", onStore); window.removeEventListener("pl-ask-pair", pair); };
  }, []);

  const say = useCallback((t: Omit<ChatTurn, "at">) => {
    setTurns((prev) => {
      const next = [...prev, { ...t, at: Date.now() }].slice(-THREAD_KEPT);
      try { store()?.setItem(ASK_THREAD_KEY, JSON.stringify(next)); } catch { /* a full or private store keeps the thread for this visit only */ }
      return next;
    });
  }, []);
  const hold = useCallback((p: Pending | null) => {
    setPending(p);
    try {
      if (p) store()?.setItem(ASK_PENDING_KEY, JSON.stringify(p));
      else store()?.removeItem(ASK_PENDING_KEY);
    } catch { /* same as above */ }
  }, []);

  /* wait for the answer to the question in hand; started on send and again whenever the app comes back with one waiting */
  useEffect(() => {
    if (!pending || waitingFor.current === pending.id) return;
    const sync = getSyncKey();
    if (!sync) return;
    const id = pending.id;
    waitingFor.current = id;
    let alive = true;
    void (async () => {
      const fresh = () => Date.now() - pending.at < ASK_CHAT_TTL_S * 1000;
      /* quick looks for the first few minutes, then slow ones for as long as the mailbox keeps the question */
      let ans = pending.noted ? null : await awaitAnswer(id, { sync, waitMs: Math.max(15_000, ASK_CHAT_WAIT_MS - (Date.now() - pending.at)), alive: () => alive });
      if (!alive) return;
      if (!ans && fresh()) {
        if (!pending.noted) {
          say({ who: "note", text: "No answer yet. The chat on your Mac may be busy or closed. This keeps checking; the answer shows here when it comes." });
          try { store()?.setItem(ASK_PENDING_KEY, JSON.stringify({ ...pending, noted: true })); } catch { /* kept for this visit only */ }
        }
        ans = await awaitAnswer(id, { sync, waitMs: Math.max(10_000, ASK_CHAT_TTL_S * 1000 - (Date.now() - pending.at)), pollMs: 10_000, alive: () => alive });
        if (!alive) return;
      }
      waitingFor.current = null;
      if (ans) {
        say({ who: "claude", text: ans.text ?? ans.summary });
        if (!openNow.current) setUnread(true);
      } else {
        say({ who: "note", text: "That question was not answered in time and has been dropped. Send it again when your Mac is on and the Parlay Lab chat is open." });
      }
      hold(null);
    })();
    return () => { alive = false; if (waitingFor.current === id) waitingFor.current = null; };
  }, [pending, say, hold]);

  useEffect(() => {
    if (open) { setUnread(false); end.current?.scrollIntoView({ block: "end" }); }
  }, [open, turns.length, pending]);

  const send = async () => {
    const typed = text.trim();
    if (!typed || sending || pending) return;
    const code = readPairCode(store());
    const sync = getSyncKey();
    if (!code || !sync) return;
    const q = chatQuestion({ desk: SPORT_META[sport].short, page: pathname, screen: screenText(), text: typed });
    if (!q) return;
    say({ who: "you", text: typed });
    setText("");
    setSending(true);
    bumpAskUsage(store(), Date.now());
    const sent = await sendQuestion(q, { sync, code });
    setSending(false);
    if (!sent.ok) {
      say({ who: "note", text: sent.why === "signin" ? "Your sync phrase was refused. Re-enter it in Settings." : "That did not send. Check your connection and try again." });
      return;
    }
    hold({ id: sent.id, at: Date.now() });
  };

  const hasSync = typeof window !== "undefined" && !!getSyncKey();
  const ready = paired === true && hasSync;
  const busy = sending || !!pending;

  return (
    <>
      <button type="button" data-ask-chat-button aria-label="Ask Claude" aria-expanded={open} aria-controls="ask-chat" onClick={() => setOpen((v) => !v)}
        className="press fixed right-3 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-[#d97757]/60 bg-[#d97757] text-[20px] font-black leading-none text-white shadow-lg bottom-[calc(env(safe-area-inset-bottom)+92px)] md:bottom-5 md:right-5">
        <svg aria-hidden viewBox="0 0 24 24" width="22" height="22" className={busy ? "animate-pulse" : ""}><path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
        {unread && <span data-ask-chat-unread aria-label="New answer" className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-neg" />}
      </button>
      {open && (
        <div className="fixed inset-0 z-50" data-ask-chat-layer>
          <button type="button" aria-label="Close Ask Claude" onClick={() => setOpen(false)} className="absolute inset-0 bg-black/50" />
          <section id="ask-chat" role="dialog" aria-label="Ask Claude" data-ask-chat
            className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[82dvh] min-h-[46dvh] w-full max-w-[520px] flex-col rounded-t-[22px] border border-white/[0.12] bg-surface pb-[env(safe-area-inset-bottom)] md:bottom-5 md:right-5 md:left-auto md:mx-0 md:max-h-[640px] md:rounded-[22px]">
            <header className="flex items-center gap-2 border-b border-white/[0.08] px-4 py-3">
              <span aria-hidden className="text-[#d97757]"><svg aria-hidden viewBox="0 0 24 24" width="22" height="22"><path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg></span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] font-black leading-tight text-text">Ask Claude</h2>
                <p className="text-[11px] leading-snug text-muted">Answered by the chat that built Parlay Lab, on your Mac.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="press flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.12] text-[15px] font-bold text-text">✕</button>
            </header>
            <div role="log" aria-live="polite" className="flex-1 space-y-2 overflow-y-auto px-3 py-3" data-ask-chat-thread>
              {!turns.length && ready && (
                <p className="px-2 pt-2 text-center text-[12.5px] leading-snug text-muted">
                  Ask anything about Parlay Lab: a pick, a number, how something works. It sees which page you are on. It answers in words here; it does not change the app from this box.
                </p>
              )}
              {paired === false && (
                <p className="rounded-[14px] border border-white/[0.1] bg-surface-2 px-3 py-2.5 text-[12.5px] leading-snug text-text" data-ask-chat-setup="pair">
                  This device is not connected to your Claude chat yet. Open{" "}
                  <Link href="/settings" replace onClick={() => setOpen(false)} className="font-bold underline">Settings, Ask Claude</Link>, make a pairing code, and give that code to the Parlay Lab chat on your Mac once.
                </p>
              )}
              {paired === true && !hasSync && (
                <p className="rounded-[14px] border border-white/[0.1] bg-surface-2 px-3 py-2.5 text-[12.5px] leading-snug text-text" data-ask-chat-setup="sync">
                  Enter your sync phrase in <Link href="/settings" replace onClick={() => setOpen(false)} className="font-bold underline">Settings</Link> first. Ask Claude is for the owner only.
                </p>
              )}
              {turns.map((t, i) =>
                t.who === "note" ? (
                  <p key={i} data-ask-turn="note" className="px-3 text-center text-[11px] leading-snug text-muted">{t.text}</p>
                ) : (
                  <div key={i} data-ask-turn={t.who} className={t.who === "you" ? "flex justify-end" : "flex justify-start"}>
                    <div className={`max-w-[84%] whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2 text-[14px] leading-snug ${t.who === "you" ? "rounded-br-[6px] bg-[#d97757] text-white" : "rounded-bl-[6px] border border-white/[0.1] bg-surface-2 text-text"}`}>
                      {t.text}
                      <span className="mt-1 block text-[10px] leading-none opacity-70">{timeOf(t.at)}</span>
                    </div>
                  </div>
                ),
              )}
              {busy && (
                <div className="flex justify-start" role="status" data-ask-chat-typing>
                  <div className="animate-pulse rounded-[18px] rounded-bl-[6px] border border-white/[0.1] bg-surface-2 px-3.5 py-2 text-[13px] text-muted">{sending ? "Sending…" : "Claude is answering…"}</div>
                </div>
              )}
              <div ref={end} />
            </div>
            <form className="flex items-end gap-2 border-t border-white/[0.08] px-3 py-2.5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
              <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, ASK_CHAT_TEXT_MAX))} rows={1} disabled={!ready} aria-label="Message Claude" placeholder={ready ? "Message Claude" : "Set up in Settings first"}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
                className="max-h-28 min-h-11 min-w-0 flex-1 resize-none rounded-[20px] border border-white/[0.14] bg-surface-2 px-3.5 py-2.5 text-[16px] leading-snug text-text placeholder:text-faint disabled:opacity-60" />
              <button type="submit" disabled={!ready || busy || !text.trim()} aria-label="Send" className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#d97757] text-[18px] font-black text-white disabled:opacity-40">↑</button>
            </form>
            <p className="px-4 pb-2 text-[10px] leading-snug text-faint">Paper picks; information, not betting advice. Works while your Mac is on with the Parlay Lab chat open.</p>
          </section>
        </div>
      )}
    </>
  );
}
