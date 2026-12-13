"use client";
import { useSessionState } from "@/lib/use-session-state";

import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PlayerMark } from "@/components/player/PlayerMark";
import { clubFromLabel } from "@/lib/mlb-visuals";
import { parseBoardLabel } from "@/lib/player-card";
import { isMlbPlayerMarket } from "@/components/player/MlbPosTag";
import { PosTag } from "@/components/player/PosTag";
import { useMlbPositions } from "@/lib/mlb/useMlbPositions";
import { mlbLabelPosition, type PositionResolver } from "@/lib/mlb/positions";
import { marketOfLkey } from "@/lib/lineup-check";

/** a ledger leg's player market from its stored lkey — null when the key names none (the label decides then) */
const legMarket = (lkey: string | null | undefined) => { const m = marketOfLkey(lkey); return isMlbPlayerMarket(m) ? m : null; };
/* ONE position-index observer for the whole Ledger (2026-09-28): a closed day still mounts its tickets, so a hook per
   leg meant one query observer per locked leg, and TanStack tears those down in quadratic time on leaving the page */
const LedgerPositions = createContext<PositionResolver | null>(null);
function LegPos({ label, market }: { label: string; market: string | null }) {
  return <PosTag pos={mlbLabelPosition(useContext(LedgerPositions), label, market)} />;
}
import {
  Area,
  AreaChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { WonPaid } from "@/components/ui/WonPaid";
import { PageHeader } from "@/components/ui/PageHeader";
import { PaperBanner } from "@/components/ui/PaperBanner";
import { Panel } from "@/components/ui/Panel";
import { Pill, FilterPill } from "@/components/ui/Pill";
import { EmptyState } from "@/components/ui/states";
import { Reveal } from "@/components/motion/Reveal";
import { ProScoreboard } from "@/components/mlb/ProScoreboard";
import { useLedger, roiPct, type LedgerEntry, type TicketGrade } from "@/lib/useLedger";
import { ReceiptsPanel } from "@/components/ledger/ReceiptsPanel";
import { SYNC_EVENT, syncNow, useSyncState } from "@/lib/ledgerSync";
import { legPhase, nowLabel, useLiveNow, type GameNow, type LegNow } from "@/lib/liveNow";
import { deepLinkHref, legDeepLink } from "@/components/props/props-model";
import { fmtMoneyExact, fmtMoney } from "@/lib/format";
import { DEFAULT_ERA, LEDGER_ERAS, eraEntries, ledgerStats, type LedgerEra } from "@/lib/ledger-stats";
import { CFB_ENABLED, NFL_ENABLED } from "@/lib/features";
import { useSport } from "@/lib/sport";
import { CfbLedger, CfbLedgerActions } from "@/components/cfb/CfbLedger";
import { NflLedger, NflLedgerActions } from "@/components/nfl/NflLedger";
import { usePtToday } from "@/lib/use-pt-today";

const TIP = {
  contentStyle: {
    background: "var(--color-surface-2)",
    border: "1px solid var(--color-line-2)",
    borderRadius: 10,
    fontSize: 11,
    fontFamily: "var(--font-mono)",
  },
  labelStyle: { color: "var(--color-muted)" },
} as const;

function GradePill({ g }: { g?: TicketGrade }) {
  const r = g?.result ?? "pending";
  const tone =
    r === "won"
      ? "text-pos border-pos/40 bg-pos/10"
      : r === "lost"
        ? "text-neg border-neg/40 bg-neg/10"
        : r === "push"
          ? "text-muted border-line-2 bg-surface-2"
          : r === "ungradable"
            ? "text-gold border-gold/40 bg-gold/10"
            : "text-live border-live/40 bg-live/10";
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${tone}`}>
      {r}
      {r === "won" && g ? ` ${fmtMoneyExact(g.payout)}` : ""}
    </span>
  );
}

const amSign = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/* live cloud-sync status — the phone and desktop share one season record */
function SyncChip() {
  const st = useSyncState();
  if (st.kind === "off")
    return (
      <div className="mb-3 text-[11.5px] text-faint">
        Sync is off — one phrase in <a href="/settings" className="text-pos hover:underline">Settings</a> keeps your
        phone and desktop ledgers automatically identical.
      </div>
    );
  const body =
    st.kind === "synced" ? (
      <span className="text-pos">
        ⟳ Synced · {st.days} locked day{st.days === 1 ? "" : "s"} ·{" "}
        {new Date(st.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
      </span>
    ) : st.kind === "syncing" ? (
      <span className="text-muted">⟳ Syncing…</span>
    ) : st.kind === "not-configured" ? (
      <span className="text-gold">Sync needs its one-time Vercel setup — steps are in Settings</span>
    ) : st.kind === "bad-key" ? (
      <span className="text-neg">Sync phrase doesn&apos;t match Vercel — fix it in Settings</span>
    ) : (
      <span className="text-gold">{st.detail}</span>
    );
  return (
    <div className="num mb-3 flex items-center gap-3 text-[11.5px]">
      {body}
      <button onClick={() => void syncNow()} className="text-[11px] font-semibold text-muted hover:text-text">
        Sync now
      </button>
    </div>
  );
}

function LegLine({
  l,
  r,
  now,
  game,
  dayDone = false,
}: {
  l: { label: string; prop: string; cz?: number | null; lkey?: string | null; gkey?: string | null };
  r?: { result: string; detail: string };
  now?: LegNow | null;
  /** the leg's game from the live schedule poll (undefined until it answers / for a graded day) */
  game?: GameNow | null;
  dayDone?: boolean;
}) {
  const tone =
    r?.result === "won" ? "text-pos" : r?.result === "lost" ? "text-neg" : r ? "text-gold" : "";
  // an undecided leg (no grade yet, or graded "pending" mid-game) shows the live
  // number instead of a bare "pending" label
  const undecided = !r || r.result === "pending";
  /* INSTRUCTION 46 (2026-09-08, Josh's word, verbatim: "clicking the players name in the bet
     which should take you to that bet if it is currently available pregame or live; even if
     the line has changed"): the name is a link into the Parlay Builder at that player +
     market (props-model's deep-link contract) while the game is pregame or live — a final
     game prints plain text. stopPropagation keeps the tap from also toggling the ticket. */
  const phase = legPhase(game, r?.result, dayDone);
  const deep = phase === "final" ? null : legDeepLink(l);
  const player = parseBoardLabel(l.label);
  const club = player ? null : clubFromLabel(l.label); // INSTRUCTION 70: a club leg draws the club's logo
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[11.5px]">
      <span className="min-w-0 text-text">
        {player && <span className="mr-2 inline-flex py-1 align-middle"><PlayerMark player={player.name} team={player.team} headshot={null} size="sm" /></span>}
        {club && <span className="mr-2 inline-flex py-1 align-middle"><PlayerMark player={null} team={club} headshot={null} size="sm" /></span>}
        {deep ? (
          <Link
            replace
            href={deepLinkHref(deep)}
            data-testid="leg-link"
            onClick={(e) => e.stopPropagation()}
            title={phase === "live" ? "Open this bet in the Parlay Builder — the game is live, the line may have moved" : "Open this bet in the Parlay Builder — today's line may have moved"}
            className="font-medium text-pos underline decoration-pos/40 underline-offset-2 hover:decoration-pos"
          >
            {l.label}
          </Link>
        ) : (
          <span title={phase === "final" ? "game is final" : undefined}>{l.label}</span>
        )}
        <LegPos label={l.label} market={legMarket(l.lkey) ?? (player ? null : "")} />{" "}
        <span className="text-muted">· {l.prop}</span>
      </span>
      <span className="num flex shrink-0 items-center gap-2">
        <span className="text-gold">{l.cz != null ? amSign(Number(l.cz)) : "no book price"}</span>
        {undecided && now && (
          <span className="text-[10px] font-bold text-live" title="Live from the official boxscore — updates every minute while the game is in progress">
            ● {nowLabel(now)}
          </span>
        )}
        {r && !(undecided && now) && (
          <span className={`text-[10px] font-bold uppercase ${tone}`}>
            {r.result}
            {r.detail ? ` · ${r.detail}` : ""}
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * One ticket in a day's card. INSTRUCTION 46 (2026-09-08, Josh's word, verbatim: "On
 * Ledger, when expanding/collapsing an individual parlay or pick it should collapse no
 * matter where you click inside that singular box; besides clicking the players name in
 * the bet"): the whole box is the toggle — one click handler on the container, the header
 * is a real <button aria-expanded> so the keyboard still works (its Enter/Space click
 * bubbles to the same handler), and the only thing inside that does NOT toggle is a leg's
 * player/team link, which stops propagation. Replaces the <details>/<summary> (whose
 * body never toggled).
 */
function TicketRow({
  t,
  e,
  g,
  legNow,
  gameNow,
}: {
  t: LedgerEntry["core"][number];
  e: LedgerEntry;
  g?: TicketGrade;
  legNow?: (pk: number | null | undefined, lkey: string | null | undefined) => LegNow | null;
  gameNow?: (pk: number | null | undefined) => GameNow | null;
}) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  const legRes = e.grading?.legs ?? {};
  const pkOf = (gkey?: string | null) => (gkey && e.games ? e.games[gkey]?.pk ?? null : null);
  const dayDone = !!e.grading?.done;
  return (
    <div data-testid="ticket-row" data-open={open ? "1" : "0"} onClick={toggle} className="pick-ticket ledger-ticket-row cursor-pointer select-none p-2">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 text-left"
      >
        <div className="min-w-0">
          <div className="text-[12px] font-medium text-text">
            <span className={`mr-1 inline-block text-[9px] text-faint transition-transform ${open ? "rotate-90" : ""}`}>▶</span>
            {t.bucket === "fun" && <span className="mr-1 text-gold">🎟</span>}
            {t.name}
            {t.supplemental && (
              <span
                className="ml-1.5 rounded-full border border-gold/40 bg-gold/10 px-1.5 py-px text-[8.5px] font-bold uppercase text-gold"
                title={`Locked after the daily lock${t.lockedAt ? ` · ${new Date(t.lockedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""} — inside the same day's FUN budget`}
              >
                supp{t.late ? " · late" : ""}
              </span>
            )}
            {e.overrode && (
              <span
                className="ml-1.5 rounded-full border border-neg/50 bg-neg/10 px-1.5 py-px text-[8.5px] font-bold uppercase text-neg"
                title="Locked through the NO-PLAY gate — this day's stake was an explicit override"
              >
                override
              </span>
            )}
          </div>
          {!open && (
            <div className="text-[10.5px] text-muted">
              {t.legs.map((l, i) => (
                <Fragment key={i}>
                  {i > 0 && " · "}
                  {l.label}
                  <LegPos label={l.label} market={legMarket(l.lkey) ?? (parseBoardLabel(l.label) ? null : "")} />
                </Fragment>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="num text-[11px] text-muted">${t.stake}</span>
          <span className="num text-[11px] text-gold">
            {t.confirmed != null ? `${amSign(t.confirmed)} (NV)` : String(t.czOdds ?? "")}
          </span>
          <WonPaid t={t} grade={g} />
          <GradePill g={g} />
        </div>
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 rounded-[12px] bg-white/[0.03] px-3 py-2.5">
          {t.legs.map((l, i) => (
            <LegLine
              key={`${l.label}|${l.prop}|${i}`}
              l={l}
              r={legRes[`${l.label}|${l.prop}`]}
              now={legNow ? legNow(pkOf(l.gkey), l.lkey) : null}
              game={gameNow ? gameNow(pkOf(l.gkey)) : null}
              dayDone={dayDone}
            />
          ))}
          <div className="num flex flex-wrap gap-x-3 border-t border-white/[0.04] pt-1.5 text-[10.5px] text-faint">
            <span>stake ${t.stake}</span>
            {t.prob != null && <span>hit {String(t.prob)}%</span>}
            {t.tier && <span>{t.bucket === "fun" ? `FUN · ${t.tier}` : t.tier}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

function DayCard({ e }: { e: LedgerEntry }) {
  const g = e.grading?.tickets ?? {};
  const tix = [...e.core, ...e.funT];
  // INSTRUCTION 48 (2026-09-09): show what was actually placed against the allotment
  const deployed = tix.reduce((s, t) => s + (Number(t.stake) || 0), 0);
  // live "now" stats: only days that still have something ungraded poll (a
  // fully graded day requests nothing and the hook goes dormant)
  const liveReqs = useMemo(
    () =>
      !e.grading?.done && e.games
        ? Object.values(e.games).map((gm) => ({ pk: gm.pk ?? null, date: e.date }))
        : [],
    [e],
  );
  const live = useLiveNow(liveReqs);
  return (
    <details className="glass px-4 py-3">
      <summary className="flex cursor-pointer select-none flex-wrap items-center justify-between gap-2">
        <span className="num text-[13px] font-semibold text-text">{e.date}</span>
        <span className="flex items-center gap-2 text-[11px] text-muted">
          {e.overrode && (
            <span className="rounded-full border border-neg/50 bg-neg/10 px-2 py-0.5 text-[9px] font-bold text-neg">
              OVERRIDE
            </span>
          )}
          {e.lateLock && <span className="text-gold">late lock</span>}
          <span className="num">{tix.length} tickets · ${Math.round(deployed * 100) / 100} of ${e.daily + e.fun}</span>
        </span>
      </summary>
      <div className="mt-3 space-y-2">
        {tix.map((t) => (
          <TicketRow key={t.id} t={t} e={e} g={g[t.id]} legNow={live.legNow} gameNow={(pk) => (pk != null ? live.games[pk] ?? null : null)} />
        ))}
      </div>
    </details>
  );
}

export default function LedgerPage() {
  return (
    <>
      <TakenLink />
      <AnytimeLink />
      <LedgerDesk />
    </>
  );
}

/* TAKEN (2026-10-09, Josh: "a notification page/tab/scroll I can check that only has bets locked/taken listed in
   order ... from most recent"). It lives one tap from the Ledger rather than as a new nav entry, so the agreed
   11-entry nav stays as it is; a bet alert's tap opens /taken directly. */
/* ANY-TIME PICKS (2026-11-12). Same reasoning as Taken: one tap from the Ledger, so the agreed 11-entry
   nav stays as it is. The page runs the DraftKings + FanDuel pick engine on demand and shows its record. */
function AnytimeLink() {
  return (
    <Link
      replace
      href="/anytime"
      className="press mb-2 flex min-h-11 items-center justify-between rounded-[10px] border border-white/[0.08] bg-surface-2 px-3 text-[13px] font-bold text-text"
    >
      <span>Any-time picks · run now · DraftKings + FanDuel record</span>
      <span aria-hidden className="text-muted">›</span>
    </Link>
  );
}

function TakenLink() {
  return (
    <Link
      replace
      href="/taken"
      className="press mb-2 flex min-h-11 items-center justify-between rounded-[10px] border border-white/[0.08] bg-surface-2 px-3 text-[13px] font-bold text-text"
    >
      <span>Taken · every locked bet, newest first · bet alerts</span>
      <span aria-hidden className="text-muted">›</span>
    </Link>
  );
}

function LedgerDesk() {
  const sport = useSport();
  /* CFB desk (2026-09-05): the global SportSwitch routes the page to the College Football
     ledger — its own storage keys, its own sync route, never the MLB ledger. Every hook
     above has already run, so this early return is hooks-safe. */
  if (CFB_ENABLED && sport === "cfb") {
    return (
      <>
        <PageHeader
          title="Ledger"
          eyebrow="College Football"
          chip={<CfbChip />}
          sub="Locked CFB paper cards only — append-only, its own bank and its own ledger, graded from final scores at the DraftKings line."
          action={<CfbLedgerActions />}
        />
        <CfbLedger />
      </>
    );
  }

  /* NFL desk (2026-09-08): the shared football ledger on the NFL desk handles — pl_nfl_* keys, /api/nfl/ledger, never the MLB or CFB record. */
  if (NFL_ENABLED && sport === "nfl") {
    return (
      <>
        <PageHeader
          title="Ledger"
          eyebrow="National Football League"
          chip={<NflChip />}
          sub="Locked NFL paper cards only — append-only, its own bank and its own ledger, graded from final scores at the DraftKings line."
          action={<NflLedgerActions />}
        />
        <NflLedger />
      </>
    );
  }

  return <MlbLedgerPage />;
}
function MlbLedgerPage() {
  const { api, refresh } = useLedger();
  const positions = useMlbPositions();
  /* FOUND MODE: today (Pacific) once mounted, for the paper banner's ceiling line */
  const ptToday = usePtToday();
  /* CORE IS THE MAIN CHECK (2026-08-16, Josh's word): the blended "all" view is gone —
     a combined net is exactly the number he ruled out. Core is the default; FUN is its
     own view, never folded in. */
  const [scope, setScope] = useSessionState<"core" | "fun">("app/ledger:scope", "core");
  /* LEDGER ERAS (2026-09-04, Josh's word): the record splits at 9/4/26 when the
     CORE_RULES set first governed a locked card. Default = today forward; the
     8/15–9/3 record stays whole under its own tab, never removed, never blended. */
  const [eraKey, setEraKey] = useSessionState<LedgerEra["key"]>("app/ledger:eraKey", DEFAULT_ERA);
  const era = LEDGER_ERAS.find((e) => e.key === eraKey) ?? LEDGER_ERAS[0];
  const [grading, setGrading] = useState(false);
  const [note, setNote] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [wipeArmed, setWipeArmed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const wipeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // One-tap migration: the old app's SEND TO NEW APP button opens this page
  // with the ledger base64url-encoded in the hash. Import rules still apply —
  // locked days already on this device are never overwritten.
  useEffect(() => {
    if (!api) return;
    const h = window.location.hash;
    if (!h.startsWith("#import=")) return;
    history.replaceState(null, "", window.location.pathname);
    try {
      const b64 = h.slice(8).replace(/-/g, "+").replace(/_/g, "/");
      const txt = decodeURIComponent(escape(atob(b64)));
      api.importText(txt);
      setNote("Ledger received from the old app and merged — check the days below.");
    } catch {
      setNote("The transfer didn't decode — use Import and paste the backup instead.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const eraList = useMemo(() => (api ? eraEntries(api.entries, era) : []), [api, era]);
  const stats = useMemo(() => (api ? ledgerStats(eraList, scope) : undefined), [api, eraList, scope]);
  const proj = api?.projection ?? null;
  const clv = api?.clv;

  const equity = useMemo(
    () => (stats?.days ?? []).map((d) => ({ date: d.date.slice(5), pl: d.cumPl, roi: d.cumRoi != null ? d.cumRoi * 100 : null })),
    [stats],
  );
  const fan = useMemo(
    () =>
      proj
        ? proj.mid.map((m, i) => ({ i, lo: proj.lo[i], mid: m, hi: proj.hi[i] }))
        : [],
    [proj],
  );

  const doGrade = async () => {
    if (!api) return;
    setGrading(true);
    try {
      const n = await api.grade();
      setNote(n > 0 ? `Grades updated for ${n} day${n === 1 ? "" : "s"}.` : "Nothing new to grade yet.");
      if (n > 0) void syncNow();
    } finally {
      setGrading(false);
    }
  };

  // Grades post themselves: any locked day still ungraded (including a day a
  // sync repair just reopened) grades on view, no tap needed. One pass per
  // ledger state — grade() bumps the api memo, so an unguarded effect would
  // loop — but a cloud sync rewriting pl_ledger re-arms it, so a day the
  // sync just changed always gets its own grading pass.
  const autoGraded = useRef(false);
  useEffect(() => {
    const rearm = () => (autoGraded.current = false);
    window.addEventListener(SYNC_EVENT, rearm);
    return () => window.removeEventListener(SYNC_EVENT, rearm);
  }, []);
  useEffect(() => {
    if (autoGraded.current || !api || grading) return;
    // v<2 days need the one-time score-orientation migration even when fully graded
    if (!api.entries.some((e) => !e.grading?.done || (e.grading?.v ?? 1) < 2)) return;
    autoGraded.current = true;
    void doGrade();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const doExport = () => {
    if (!api) return;
    const blob = new Blob([api.exportText()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `parlay-lab-ledger-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setNote("Ledger exported — keep this file safe; it's your season record.");
  };

  const doImport = async (f: File) => {
    if (!api) return;
    api.importText(await f.text());
    setNote("Import merged. Locked days already here were never overwritten.");
    void syncNow();
  };

  /* wipe THIS device only — two taps, and a backup file downloads first.
     With sync on, the cloud copy refills the device afterwards (by design). */
  const doWipe = () => {
    if (!api) return;
    if (!wipeArmed) {
      setWipeArmed(true);
      if (wipeTimer.current) clearTimeout(wipeTimer.current);
      wipeTimer.current = setTimeout(() => setWipeArmed(false), 6000);
      setNote("Wipe clears the ledger on THIS device only, and a backup file downloads first. Tap the button again to confirm.");
      return;
    }
    if (wipeTimer.current) clearTimeout(wipeTimer.current);
    setWipeArmed(false);
    if (api.entries.length) doExport();
    try {
      localStorage.removeItem("pl_ledger");
    } catch {
      /* nothing to clear */
    }
    refresh();
    void syncNow();
    setNote(
      "Wiped — this device starts clean (backup downloaded). Import your phone's ledger below, or turn on Ledger sync in Settings and it fills itself.",
    );
  };

  const doPasteImport = () => {
    if (!api || !pasteText.trim()) return;
    const before = api.entries.length;
    api.importText(pasteText.trim());
    setPasteText("");
    setShowPaste(false);
    setNote(
      `Import merged${before === 0 ? "" : " with what was already here"} — locked days are never overwritten. Check the days below.`,
    );
    void syncNow();
  };

  if (!api) return null;
  const empty = api.entries.length === 0;

  return (
    <LedgerPositions.Provider value={positions}>
      <PageHeader
        title="Ledger"
        sub={`Locked cards only, since ${api.seed} — append-only, auto-graded from official MLB box scores under DraftKings void rules.`}
        action={
          <div className="flex gap-2">
            <Pill variant="primary" onClick={doGrade} disabled={grading || empty}>
              {grading ? "Grading…" : "Grade now"}
            </Pill>
            <Pill variant="ghost" onClick={doExport} disabled={empty}>
              Export
            </Pill>
            <Pill
              variant="ghost"
              disabled={empty}
              onClick={async () => {
                if (!api) return;
                try {
                  await navigator.clipboard.writeText(api.exportText());
                  setNote(
                    "Ledger copied — on your iPhone, open the new app: Ledger → Import → tap the box → Paste (Apple's shared clipboard carries it between your Mac and phone).",
                  );
                } catch {
                  setNote("Clipboard blocked by the browser — use Export and AirDrop the file instead.");
                }
              }}
            >
              Copy for phone
            </Pill>
            <Pill variant="ghost" onClick={() => setShowPaste((s) => !s)}>
              Import
            </Pill>
            <Pill
              variant="ghost"
              disabled={empty}
              onClick={doWipe}
              className={wipeArmed ? "!border-neg/60 !bg-neg/10 !text-neg" : "!text-neg/80"}
            >
              {wipeArmed ? "Confirm wipe" : "Wipe device"}
            </Pill>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])}
            />
          </div>
        }
      />
      <PaperBanner date={ptToday} />
      <SyncChip />
      {note && <div className="mb-4 text-[12px] text-pos">{note}</div>}

      {showPaste && (
        <Panel title="Import a ledger backup" className="mb-4">
          <div className="mb-2 text-[12px] leading-relaxed text-muted">
            Moving from the old app? There: <b>Sharp tab → LEDGER → Backup → EXPORT</b>, then tap inside the box,
            Select All, Copy. Here: paste below. Only missing days are added — locked days on this device are never
            overwritten.
          </div>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={4}
            placeholder='Paste the export here — it starts with [{"date":"…'
            className="num w-full rounded-[14px] border border-line-2 bg-surface-2 p-3 text-[11px] text-text outline-none focus:border-pos/50"
          />
          <div className="mt-2 flex gap-2">
            <Pill variant="primary" onClick={doPasteImport} disabled={!pasteText.trim()}>
              Import pasted backup
            </Pill>
            <Pill variant="ghost" onClick={() => fileRef.current?.click()}>
              …or pick a file
            </Pill>
          </div>
        </Panel>
      )}

      {empty ? (
        <Panel>
          <EmptyState
            title="No locked cards yet"
            body="Set DAILY $ / FUN $ on the Builder, lock a card, and every day lands here with results, ROI and the closing-line record. Moving from the old app? Export the ledger there and Import it here — locked days are never overwritten."
          />
        </Panel>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              {(["core", "fun"] as const).map((s) => (
                <FilterPill key={s} selected={scope === s} onClick={() => setScope(s)}>
                  {s.toUpperCase()}
                </FilterPill>
              ))}
            </div>
            <div className="flex items-center gap-2" data-testid="ledger-eras">
              {LEDGER_ERAS.map((e) => (
                <FilterPill key={e.key} selected={eraKey === e.key} onClick={() => setEraKey(e.key)}>
                  {e.label}
                </FilterPill>
              ))}
            </div>
          </div>
          <div className="-mt-4 text-[10.5px] text-faint">
            {era.sub} · {eraList.length} locked day{eraList.length === 1 ? "" : "s"}
            {era.key === "current" && eraList.length === 0 && " — the first card under the new rules locks today; the 8/15 – 9/3 tab holds the old record."}
          </div>

          <Reveal>
            <div className="mlb-ledger-metrics grid grid-cols-2 gap-2 md:grid-cols-5">
              <Panel className={stats!.pl >= 0 ? "glow-pos" : ""}>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-muted">Net P/L</div>
                <div className={`display num mt-1 text-[22px] ${stats!.pl >= 0 ? "text-pos" : "text-neg"}`}>
                  {fmtMoneyExact(stats!.pl)}
                </div>
              </Panel>
              <Panel>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-muted">ROI</div>
                <div className={`display num mt-1 text-[22px] ${(stats!.roi ?? 0) >= 0 ? "text-pos" : "text-neg"}`}>
                  {roiPct(stats!.roi)}
                </div>
              </Panel>
              <Panel>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-muted">Record</div>
                <div className="display num mt-1 text-[22px] text-text">
                  {stats!.w}-{stats!.l}
                  {stats!.push ? `-${stats!.push}` : ""}
                </div>
              </Panel>
              <Panel>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-muted">Max drawdown</div>
                <div className="display num mt-1 text-[22px] text-text">{fmtMoney(-stats!.dd)}</div>
              </Panel>
              <Panel>
                <div className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-muted">CLV (last-seen)</div>
                <div className="display num mt-1 text-[22px] text-text">
                  {clv && clv.avg != null ? `${clv.avg >= 0 ? "+" : ""}${(clv.avg * 100).toFixed(2)}%` : "n/a"}
                </div>
                {clv && (
                  <div className="num mt-0.5 text-[10px] text-faint">
                    {clv.sighted}/{clv.tot} legs sighted pre-pitch
                  </div>
                )}
              </Panel>
            </div>
          </Reveal>

          <ProScoreboard entries={eraList} />

          {equity.length > 0 && (
            <Reveal>
              <details className="ledger-equity"><summary>Performance charts</summary><div className="grid gap-3 md:grid-cols-2">
                <Panel title="Equity (cumulative P/L)">
                  <div className="h-40">
                    <ResponsiveContainer>
                      <LineChart data={equity} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
                        <XAxis dataKey="date" stroke="var(--color-faint)" fontSize={10} tickLine={false} />
                        <YAxis stroke="var(--color-faint)" fontSize={10} tickLine={false} />
                        <Tooltip {...TIP} />
                        <Line type="monotone" dataKey="pl" stroke="var(--color-pos)" strokeWidth={2} dot={false} isAnimationActive />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>
                <Panel title="Cumulative ROI %">
                  <div className="h-40">
                    <ResponsiveContainer>
                      <LineChart data={equity} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
                        <XAxis dataKey="date" stroke="var(--color-faint)" fontSize={10} tickLine={false} />
                        <YAxis stroke="var(--color-faint)" fontSize={10} tickLine={false} />
                        <Tooltip {...TIP} />
                        <Line type="monotone" dataKey="roi" stroke="var(--color-live)" strokeWidth={2} dot={false} isAnimationActive />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>
              </div></details>
            </Reveal>
          )}

          {proj && fan.length > 0 && (
            <Reveal>
              <Panel title={`Rest-of-season projection — ${proj.days} days at ${fmtMoney(proj.dayAmt)}/day (2,000 seeded paths)`}>
                <div className="h-44">
                  <ResponsiveContainer>
                    <AreaChart data={fan} margin={{ top: 6, right: 8, bottom: 0, left: -14 }}>
                      <XAxis dataKey="i" hide />
                      <YAxis stroke="var(--color-faint)" fontSize={10} tickLine={false} />
                      <Tooltip {...TIP} />
                      <Area type="monotone" dataKey="hi" stroke="none" fill="var(--color-pos)" fillOpacity={0.1} />
                      <Area type="monotone" dataKey="lo" stroke="none" fill="var(--color-bg)" fillOpacity={1} />
                      <Line type="monotone" dataKey="mid" stroke="var(--color-pos)" strokeWidth={2} dot={false} />
                      <Area type="monotone" dataKey="mid" stroke="var(--color-pos)" strokeWidth={2} fill="none" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="num mt-2 text-[11px] text-muted">
                  Season end: 10th pct {fmtMoney(proj.endLo)} · median {fmtMoney(proj.endMid)} · 90th pct{" "}
                  {fmtMoney(proj.endHi)} — a distribution, never a promise. Paths that hit $0 stop betting.
                </div>
              </Panel>
            </Reveal>
          )}

          {stats!.bigHit && scope !== "core" && (
            <Reveal>
              <Panel className="glow-gold">
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-gold">Biggest FUN hit</div>
                <div className="mt-1 text-[14px] text-text">
                  <span className="num font-semibold text-gold">{fmtMoneyExact(stats!.bigHit.payout)}</span> —{" "}
                  {stats!.bigHit.name} <span className="text-muted">({stats!.bigHit.date})</span>
                </div>
              </Panel>
            </Reveal>
          )}

          <Reveal>
            <ReceiptsPanel entries={eraList as never} />
          </Reveal>

          <Reveal>
            <div className="space-y-3">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Locked days · {era.label}</h2>
              {eraList.length === 0 && <div className="text-[12px] text-muted">No locked days in this era yet.</div>}
              {[...eraList].reverse().map((e) => (
                <DayCard key={e.date} e={e} />
              ))}
            </div>
          </Reveal>
        </div>
      )}

      <div className="mt-6 text-[10.5px] text-faint">
        CLV compares your locked price to the last DraftKings price seen before first pitch (Caesars for cards locked before 2026-09-17) — the true closing
        line isn&apos;t visible without paid odds history, so coverage is disclosed. Informational only.
      </div>
    </LedgerPositions.Provider>
  );
}

/* CFB desk chip — the 🏈 badge beside the h1 whenever the global SportSwitch is on College Football */
function CfbChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-cfb/40 bg-cfb/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-cfb">
      🏈 CFB
    </span>
  );
}

/* NFL desk chip — the 🏈 badge beside the h1 whenever the global SportSwitch is on the NFL (2026-09-08) */
function NflChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-nfl/40 bg-nfl/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-nfl">
      🏈 NFL
    </span>
  );
}
