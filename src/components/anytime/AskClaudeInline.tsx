"use client";
import { useEffect, useRef, useState } from "react";
import { ASK_NOTE_MAX, ASK_PAIR_KEY, askStatusText, pairCodeOf, starterMessage, type AskPhase, type AskQuestion } from "@/lib/ask-mailbox";
import { awaitAnswer, readPairCode, savePairCode, sendQuestion } from "@/lib/ask-mailbox-client";
import { bumpAskUsage } from "@/lib/ask-claude";
import { getSyncKey } from "@/lib/ledgerSync";

const store = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};
const PAIR_EVENT = "pl-ask-pair";

function usePairCode(): string | null {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setCode(readPairCode(store()));
    read();
    const onStore = (e: StorageEvent) => { if (e.key === ASK_PAIR_KEY) read(); };
    window.addEventListener("storage", onStore);
    window.addEventListener(PAIR_EVENT, read);
    return () => { window.removeEventListener("storage", onStore); window.removeEventListener(PAIR_EVENT, read); };
  }, []);
  return code;
}

type Turn = { who: "you" | "claude" | "note"; text: string };

/**
 * THE CHAT, IN THE APP (2026-11-29, Josh: "it needs to open a chat in the parlay lab app/website that pings to the
 * claude chat its requesting; it cant open claude code on the web and take you away from the app"). The button opens
 * a chat panel right here. Every message goes through the mailbox to the paired Claude chat and the answer is written
 * back into this panel; nothing on it is a link out of the app. Not paired yet: the panel says so and points at this
 * app's own Settings page.
 */
export function AskClaudeInline({ label, build, onAnswer, noteLabel = "Message Claude (optional)" }: {
  label: string;
  /** the question as it stands right now, with what the owner typed; null = nothing to ask */
  build: (note: string) => AskQuestion | null;
  /** put the picks on the page; says how many were seated and how many had left the board */
  onAnswer?: (legIds: readonly string[]) => { seated: number; refused: number };
  noteLabel?: string;
}) {
  const code = usePairCode();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<AskPhase>({ kind: "idle" });
  const [note, setNote] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const alive = useRef(true);
  /* the answer can arrive two minutes after the tap: seat it with the page as it is THEN, never as it was at the tap */
  const seatNow = useRef(onAnswer);
  seatNow.current = onAnswer;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const busy = phase.kind === "sending" || phase.kind === "waiting";
  const say = (t: Turn) => setTurns((prev) => [...prev, t].slice(-30));
  const fail = (why: Extract<AskPhase, { kind: "failed" }>["why"]) => {
    const p: AskPhase = { kind: "failed", why };
    setPhase(p);
    say({ who: "note", text: askStatusText(p) });
  };
  const ask = async () => {
    if (busy || !code) return;
    const typed = note.trim();
    const q = build(typed);
    if (!q) { fail("nothing"); return; }
    const sync = getSyncKey();
    if (!sync) { fail("signin"); return; }
    say({ who: "you", text: typed || (q.kind === "ticket" ? `Pick ${q.open === 1 ? "my last leg" : `${q.open} legs`} from the ${q.options.length} that fit.` : "What is your read on these picks?") });
    setNote("");
    setPhase({ kind: "sending" });
    bumpAskUsage(store(), Date.now());
    try { window.dispatchEvent(new Event("pl-ask-claude")); } catch { /* nothing listens */ }
    const sent = await sendQuestion(q, { sync, code });
    if (!alive.current) return;
    if (!sent.ok) { fail(sent.why); return; }
    setPhase({ kind: "waiting", since: Date.now() });
    const ans = await awaitAnswer(sent.id, { sync, alive: () => alive.current });
    if (!alive.current) return;
    if (!ans) { fail("unreachable"); return; }
    const put = seatNow.current ? seatNow.current(ans.legIds) : { seated: 0, refused: 0 };
    const done: AskPhase = { kind: "answered", seated: put.seated, refused: put.refused, summary: ans.summary };
    setPhase(done);
    say({ who: "claude", text: ans.summary });
    if (put.seated || put.refused) say({ who: "note", text: askStatusText(done) });
  };
  return (
    <div data-ask-claude="chat" className="space-y-1.5">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="ask-claude-chat"
        className="press inline-flex min-h-9 items-center gap-1.5 rounded-[10px] border border-[#d97757]/50 bg-[#d97757]/10 px-3 text-[12px] font-bold text-text">
        <span aria-hidden className={`text-[#d97757] ${busy ? "animate-pulse" : ""}`}>✳</span>
        {label}
        <span aria-hidden className="text-[10px] text-muted">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div id="ask-claude-chat" className="rounded-[12px] border border-white/[0.09] bg-surface-2/70 p-2">
          {!code ? (
            <p className="text-[11.5px] leading-snug text-muted">
              This chat is not connected to your Claude yet. Pair it once in <a href="/settings" className="font-bold text-text underline">Settings, Ask Claude</a>, then come back here. It never leaves Parlay Lab.
            </p>
          ) : (
            <>
              <div role="log" aria-live="polite" className="max-h-64 space-y-1.5 overflow-y-auto">
                {!turns.length && <p className="text-[11px] leading-snug text-faint">Ask here and Claude answers here. Send with nothing typed and it works from what is on this page.</p>}
                {turns.map((t, i) => (
                  <p key={i} data-ask-turn={t.who} className={t.who === "you" ? "ml-8 rounded-[10px] bg-[#d97757]/15 px-2.5 py-1.5 text-[11.5px] leading-snug text-text"
                    : t.who === "claude" ? "mr-8 rounded-[10px] border border-white/[0.08] bg-surface px-2.5 py-1.5 text-[11.5px] leading-snug text-text"
                    : "px-1 text-[10.5px] leading-snug text-gold"}>
                    {t.text}
                  </p>
                ))}
                {busy && <p role="status" className="mr-8 animate-pulse px-1 text-[11px] text-muted">{askStatusText(phase)}</p>}
              </div>
              <form className="mt-2 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
                <input type="text" value={note} onChange={(e) => setNote(e.target.value.slice(0, ASK_NOTE_MAX))} disabled={busy} aria-label={noteLabel} placeholder={noteLabel}
                  className="h-10 min-w-0 flex-1 rounded-[10px] border border-white/10 bg-surface px-2.5 text-[12px] text-text placeholder:text-faint" />
                <button type="submit" disabled={busy} aria-busy={busy} className="press h-10 rounded-[10px] border border-[#d97757]/50 bg-[#d97757]/10 px-3 text-[12px] font-bold text-text disabled:opacity-60">Send</button>
              </form>
              <p className="mt-1 text-[10px] leading-snug text-faint">Paper picks; information, not betting advice. Claude's full reasoning is kept in your answering chat.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Settings: pair this device with the answering chat. The code is made here and never leaves the device except in a header. */
export function AskClaudePair() {
  const code = usePairCode();
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const changed = () => { try { window.dispatchEvent(new Event(PAIR_EVENT)); } catch { /* nothing listens */ } };
  const create = () => {
    try {
      const made = pairCodeOf(crypto.getRandomValues(new Uint8Array(16)));
      if (!made || savePairCode(store(), made) === "bad") { setNote("This browser could not make a code."); return; }
      setNote("Code made. Now copy the starter message into a new Claude chat on your Mac.");
      changed();
    } catch {
      setNote("This browser could not make a code.");
    }
  };
  const save = (raw: string | null) => {
    const r = savePairCode(store(), raw);
    if (r === "bad") { setNote("That is not a pairing code. Copy it from the device where you made it."); return; }
    setText("");
    setNote(r ? "Saved. This device now uses the same answering chat." : "Removed. Ask Claude will ask you to pair again.");
    changed();
  };
  const copy = async (what: string, done: string) => {
    try {
      await navigator.clipboard.writeText(what);
      setNote(done);
    } catch {
      setNote("This browser would not copy. Try again from a tap.");
    }
  };
  return (
    <div data-ask-claude-pair className="w-full space-y-1.5 py-2">
      <p className="text-[11.5px] leading-snug text-muted">
        Answers inside Parlay Lab: pair this app with one Claude chat on your Mac. Ask Claude then sends the question there and puts Claude's picks straight on the page. It answers only while that chat is open and your Mac is awake.
      </p>
      <p className="text-[11.5px] leading-snug text-muted" data-ask-chat-pair-note>
        The Ask Claude button on every page uses the same code. To have the chat that built Parlay Lab answer it, make a code here, tap "Copy code for another device" and paste the code into that chat once.
      </p>
      <p className="text-[11.5px] font-semibold text-text">{code ? "Paired on this device." : "Not paired on this device yet."}</p>
      <div className="flex flex-wrap items-center gap-2">
        {!code && <button type="button" onClick={create} className="press h-10 rounded-[10px] border border-[#d97757]/50 bg-[#d97757]/10 px-3 text-[12px] font-bold text-text">Make a pairing code</button>}
        {code && <button type="button" onClick={() => copy(starterMessage(code), "Starter message copied. Paste it into a new Claude chat on your Mac and send it.")} className="press h-10 rounded-[10px] border border-[#d97757]/50 bg-[#d97757]/10 px-3 text-[12px] font-bold text-text">Copy starter message</button>}
        {code && <button type="button" onClick={() => copy(code, "Code copied. Paste it in Settings on your other device.")} className="press h-10 rounded-[10px] border border-white/15 bg-surface-2 px-3 text-[12px] font-bold text-text">Copy code for another device</button>}
        {code && <button type="button" onClick={() => save(null)} className="press h-10 rounded-[10px] border border-white/10 px-3 text-[12px] font-semibold text-muted">Unpair</button>}
      </div>
      {!code && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="text" autoComplete="off" spellCheck={false} aria-label="Pairing code from another device" placeholder="Or paste a code from another device" value={text} onChange={(e) => setText(e.target.value)}
            className="h-10 min-w-0 flex-1 rounded-[10px] border border-white/15 bg-surface-2 px-2.5 text-[12px] text-text" />
          <button type="button" onClick={() => save(text)} disabled={!text.trim()} className="press h-10 rounded-[10px] border border-white/15 bg-surface-2 px-3 text-[12px] font-bold text-text disabled:opacity-40">Save</button>
        </div>
      )}
      {note && <p role="status" className="text-[11px] text-gold">{note}</p>}
    </div>
  );
}
