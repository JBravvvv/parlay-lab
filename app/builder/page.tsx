"use client";
import { useSessionState } from "@/lib/use-session-state";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MlbLegContext, type MlbGameInfo } from "@/components/props/MlbLegContext";
import { BoardFilters } from "@/components/board/BoardFilters";
import { ALL_MARKETS } from "@/lib/cross-sport";
import { defaultMarkets } from "@/lib/market-scope";
import { inOddsRange } from "@/lib/odds-range";
import { STRATEGIES, type DiscoveryFilter } from "@/lib/discovery";
import { inGameTimeWindow, slateTimeBounds } from "@/lib/game-time-window";
import { WonPaid } from "@/components/ui/WonPaid";
import { PageHeader } from "@/components/ui/PageHeader";
import { PaperBanner } from "@/components/ui/PaperBanner";
import { isFoundDay } from "@/lib/found-mode";
import { usePtToday } from "@/lib/use-pt-today";
import { Panel } from "@/components/ui/Panel";
import { Pill, FilterPill } from "@/components/ui/Pill";
import { EvBadge } from "@/components/ui/EvBadge";
import { OddsCell } from "@/components/ui/OddsCell";
import { EmptyState } from "@/components/ui/states";
import { Reveal } from "@/components/motion/Reveal";
import { useBoard } from "@/lib/useBoard";
import { UfcBuilder } from "@/components/ufc/UfcBuilder";
import { AsgBuilderTab } from "@/components/allstar/AllStarSurfaces";
import { ASG_ENABLED, CFB_ENABLED, NFL_ENABLED, UFC_ENABLED } from "@/lib/features";
import { useSport } from "@/lib/sport";
import { CfbBuilder } from "@/components/cfb/CfbBuilder";
import { NflBuilder } from "@/components/nfl/NflBuilder";
import { getEngine, getMoney, setMoney, getSelectionMode, markNoPlay, todayStr, generatesToday, GEN_CREDITS_EST } from "@/lib/engine-client";
import { syncNow } from "@/lib/ledgerSync";
import { nowLabel, useLiveNow, type LegNow } from "@/lib/liveNow";
import { useCalibration } from "@/lib/useCalibration";
import { gateRebuild, rebuildCounts, type RebuildRow } from "@/lib/gate-rebuild";
import { CAL_START } from "@/engine2/calibration";
import { marketOf } from "@/lib/ledger-segments";
import { MlbPosTag } from "@/components/player/MlbPosTag";
import { fmtMoney, fmtAmerican, fmtPct } from "@/lib/format";
import type { PickRow, Ticket } from "@/engine";
import { BoardLabel } from "@/components/player/PlayerName";
import { SplitsChip } from "@/components/ui/SplitsChip";
import { mlbLegSplit } from "@/lib/splits";
import { useSplits } from "@/lib/use-splits";

/* ---------- engine card types ---------- */
type CardPick = { id: string; stake: number; kelly?: number | null; tier?: number; w: { pl: Ticket & { tier?: string; fair?: string } } };
type CardCalc = {
  pool: unknown[];
  alloc: {
    picks: CardPick[];
    sum: number;
    /* NOTE: the engine returns ev as a FRACTION (0.014 = +1.4%) — multiply by 100 for display */
    ev: number | null;
    legs: Record<string, number>;
    noPlay?: boolean;
    overrode?: boolean;
    unallocated?: number;
    /* 2026-07-22 floors: tickets that cleared the basis EV gate but were refused —
       "nv_tax" (negative EV at the settling book) or "consensus" (small-sample market
       the de-vigged consensus disagrees with) */
    blocked?: BlockedRow[];
  };
  fun: { picks: CardPick[]; sum: number };
  kellyDaily: number;
  dailyCap: number;
  enteredDaily: number;
  overrode: boolean;
};
type LockedEntry = {
  date: string;
  locked: boolean;
  lateLock?: boolean;
  overrode?: boolean;
  daily: number;
  fun: number;
  cardEv?: number;
  games: Record<string, { pk: number | null; start: string }>;
  core: LockedTicket[];
  funT: LockedTicket[];
  /* the server's honest note when the fun pool ran thin (fewer/zero HR longshots) */
  funNote?: string;
  grading?: { tickets: Record<string, { result: string; payout: number }> } | null;
};
type LockedTicket = {
  id: string;
  bucket: string;
  name: string;
  tier?: string;
  stake: number;
  czOdds?: string | number;
  prob?: number;
  czEv?: number | null;
  bsOdds?: string | null;
  bsDec?: number | null;
  bsEv?: number | null;
  confirmed?: number | null;
  supplemental?: boolean;
  late?: boolean;
  lockedAt?: number;
  legs: { label: string; prop: string; cz?: number | null; bs?: number | null; bsBook?: string | null; gkey?: string | null; lkey?: string | null }[];
};
/* supplemental fun locks: what the engine says can still be added today */
type SuppCalc = {
  budget: number;
  staked: number;
  left: number;
  fun: { picks: CardPick[]; sum: number };
};
type SuppResult = { ok: boolean; err?: string; added?: number; sum?: number; left?: number };

/** The sample-rebuild notice (Phase 1). Same words on the card and on NO-PLAY. */
function RebuildNote({ rows, daysIn }: { rows: RebuildRow[]; daysIn: number }) {
  return (
    <div className="rounded-(--radius-panel) border border-line-2 bg-surface-2/50 px-4 py-3 text-[11.5px] leading-relaxed text-muted">
      <b className="text-text">Market sample rebuilding since the 0.5 restart</b>{" "}
      <span className="num">({rebuildCounts(rows)})</span> — consensus gate temporarily strict;{" "}
      <b className="text-text">this is not a model signal</b>.
      <div className="mt-1 text-[10.5px] text-faint">
        {/* the date comes from the constant that defines it — never retyped here */}
        Day {daysIn + 1} since the calibration sample restarted on {CAL_START}. Under {rows[0]?.need ?? 100} graded legs
        a market is treated as unproven, so its tickets must also clear the de-vigged consensus — the card gets
        quieter and NO-PLAY gets likelier until the counts refill (days on props, ~2 weeks on ML/RL). Nothing about
        the model changed. Overriding on this reads as override creep in the Discipline report.
      </div>
    </div>
  );
}

function MoneyInput({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 rounded-full border border-line-2 bg-surface-2 px-3 py-1.5 sm:px-4 sm:py-2">
      <span className="text-[10px] font-bold uppercase tracking-widest text-muted">{label}</span>
      <span className="num text-[13px] text-muted">$</span>
      <input
        type="number"
        min={0}
        value={value || ""}
        placeholder="0"
        disabled={disabled}
        onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
        className="num w-16 bg-transparent text-[14px] font-semibold text-text outline-none disabled:opacity-40"
      />
    </label>
  );
}

function TicketCard({ gameInfo, filter, timeWindow, t, stake, kelly, grade, tag, basisMode, legNow, legWarn }: { gameInfo?:MlbGameInfo; filter?:DiscoveryFilter; timeWindow?:readonly [number,number]; t: Ticket & { tier?: string; confirmed?: number | null }; stake: number; kelly?: number | null; grade?: { result: string; payout: number }; tag?: string; basisMode?: boolean; legNow?: (l: { gkey?: string | null; lkey?: string | null }) => LegNow | null; legWarn?: boolean }) {
  /* dk_fd: the primary EV badge is the SELECTION number (basis price); Caesars EV and the
     CZ-tax gap stay visible but informational — settlement is still at CZ/confirmed */
  const primaryEv = basisMode && t.bsEv != null ? Number(t.bsEv) : t.czEv != null ? Number(t.czEv) : null;
  const czTax = basisMode && t.bsEv != null && t.czEv != null ? Number(t.czEv) - Number(t.bsEv) : null;
  /* upgrade 01: surface the ¼-Kelly stake whenever the allocator diverges from it by >2×
     either way — "allocator $49 · Kelly $11" is the tell that the entered daily, not the
     edge, is driving the size */
  const kellyGap = kelly != null && (stake > 2 * kelly || kelly > 2 * stake);
  /* bet % / money % on a club leg (2026-09-18); a prop leg has no public split */
  const splitsFeed = useSplits("mlb");
  /* PHONE (2026-09-19, Josh: "can only see half of a pick on the main view … the pick boxes are so unbelievably
     big. They can be shrunk by 70% vertically … & the info can become expandable"): below 640px the header is
     name · stake · price · EV · result, the legs are one line each, and the rest of the chips (wins/pays,
     naive→joint, Kelly, basis, CZ tax, hit odds) live behind a ▾. From sm up every chip is inline as before. */
  const [open, setOpen] = useState(false);
  const detail = (
    <>
      <WonPaid t={{ stake, czDec: (t as { czDec?: number | null }).czDec ?? null, czOdds: t.czOdds ?? null, confirmed: t.confirmed ?? null }} grade={grade} />
      {t.simJoint && t.probNaive != null && Number(t.probNaive) !== Number(t.prob) && (
        <span
          className="num rounded-full border border-pos/40 bg-pos/10 px-2 py-0.5 text-[10.5px] font-bold text-pos"
          title="Same-game legs priced from joint sim paths, not multiplied marginals"
        >
          naive {String(t.probNaive)}% → joint {String(t.prob)}%
        </span>
      )}
      {kellyGap && (
        <span
          className="num rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[11px] font-bold text-gold"
          title="¼-Kelly stake at this ticket's probability and DraftKings price (2%-of-bankroll cap) — the bankroll-growth-consistent size"
        >
          Kelly {fmtMoney(kelly)}
        </span>
      )}
      {basisMode && t.bsOdds != null && (
        <span
          className="num rounded-full border border-line-2 bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-text"
          title="DK/FD selection basis — the better of DraftKings/FanDuel, the price that picked and sized this ticket"
        >
          basis {String(t.bsOdds)}
        </span>
      )}
    </>
  );
  const tax = czTax != null && (
    <span
      className="num rounded-full border border-line-2 bg-surface-2 px-2 py-0.5 text-[10.5px] text-muted"
      title="Informational: EV at the DraftKings price, and the tax vs the DK/FD basis — you settle at DK, selection never sees it"
    >
      @book {Number(t.czEv) >= 0 ? "+" : ""}{Number(t.czEv).toFixed(1)}% · tax {czTax >= 0 ? "+" : ""}{czTax.toFixed(1)}%
    </span>
  );
  const hasDetail = true;
  if (filter && !t.legs.every(l => (filter.markets.length === defaultMarkets(ALL_MARKETS,["mlb"]).length || filter.markets.includes(String(l.market ?? marketOf(l.lkey ?? "")))) && inOddsRange(l.cz == null ? NaN : Number(l.cz), filter.odds ?? {min:null,max:null}))) return null;
  if(timeWindow&&!t.legs.every(l=>inGameTimeWindow(gameInfo?.[String(l.gkey)]?.start,timeWindow)))return null;
  return (
    <div className={`pick-ticket glass px-3 py-1.5 ${Number(t.czEv) > 0 ? "ev-glow" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="min-w-0 flex-1 truncate text-[12px] font-semibold text-text sm:flex-none sm:text-[12.5px]">
          {t.name}
          {tag && (
            <span className="ml-2 rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-gold">
              {tag}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <span className="num rounded-full border border-pos/50 bg-pos/10 px-2 py-0.5 text-[11.5px] font-bold text-pos sm:px-2.5 sm:text-[12px]">
            {fmtMoney(stake)}
          </span>
          {/* inline from sm up; on the phone these move into the ▾ drawer below */}
          <span className="hidden sm:contents">{detail}</span>
          <OddsCell odds={(t.czOdds ?? "") as never} book="caesars" />
          {primaryEv != null && <EvBadge ev={primaryEv} />}
          <span className="hidden sm:contents">{tax}</span>
          {grade && (
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                grade.result === "won"
                  ? "border-pos/40 bg-pos/10 text-pos"
                  : grade.result === "lost"
                    ? "border-neg/40 bg-neg/10 text-neg"
                    : "border-line-2 bg-surface-2 text-muted"
              }`}
            >
              {grade.result}
            </span>
          )}
          {hasDetail && (
            <button
              type="button"
              aria-expanded={open}
              aria-label={open ? "Hide ticket details" : "Show ticket details"}
              data-testid="ticket-detail-toggle"
              onClick={() => setOpen((v) => !v)}
              className="press flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.03] text-[9px] leading-none text-muted sm:hidden"
            >
              <span aria-hidden>{open ? "▴" : "▾"}</span>
            </button>
          )}
        </div>
      </div>
      {/* the phone drawer — the chips the wide header shows inline */}
      {open && (
        <div data-testid="ticket-detail" className="mt-1 flex flex-wrap items-center gap-1.5 sm:hidden">
          {detail}
          {tax}
        </div>
      )}
      {/* fix-file Phase 3: soft warning at the 3-leg ceiling (4+ is hard-blocked upstream) */}
      {legWarn && (
        <div className="mt-1 text-[10.5px] text-gold">
          ⚠ 3 legs — the graded record's ceiling: 2-leg tickets ran −0.7% ROI; 3+ legs went 1-25.
        </div>
      )}
      <div className="ticket-legs mt-1 space-y-px sm:mt-1.5 sm:space-y-0.5">
        {t.legs.map((l, i) => (
          <div key={i} className="flex items-baseline justify-between gap-2 text-[11px] leading-tight">
            <span className="text-muted">
              <span className="text-text"><BoardLabel label={l.label} market={l.lkey ? marketOf(l.lkey) : null} /></span> {l.prop}<MlbLegContext leg={l} info={gameInfo}/>
              {(l as { lu?: string }).lu === "projected" && (
                <span
                  className="ml-1.5 rounded-full border border-gold/40 bg-gold/10 px-1.5 py-px text-[8.5px] font-bold text-gold"
                  title="Lineup not posted yet — projected everyday starter; DraftKings auto-voids the leg if he sits"
                >
                  PROJ
                </span>
              )}
              {legNow &&
                (() => {
                  const n = legNow(l as { gkey?: string | null; lkey?: string | null });
                  return n ? (
                    <span
                      className="num ml-1.5 text-[10px] font-bold text-live"
                      title="Live from the official boxscore — updates every minute while the game is in progress"
                    >
                      ● {nowLabel(n)}
                    </span>
                  ) : null;
                })()}
            </span>
            <span className="num flex shrink-0 items-center gap-1.5">
              <SplitsChip split={mlbLegSplit(splitsFeed, { label: l.label, sub: l.prop, gkey: (l as { gkey?: string | null }).gkey ?? null })} compact />
              {basisMode && (l as { bs?: number | null }).bs != null && (
                <span className="mr-1.5 text-text" title="DK/FD basis price for this leg">
                  {fmtAmerican(Number((l as { bs?: number }).bs))} ({(l as { bsBook?: string }).bsBook ?? "DK"})
                </span>
              )}
              {l.cz != null && <span className="text-gold">{fmtAmerican(Number(l.cz))}</span>}
            </span>
          </div>
        ))}
      </div>
      {t.prob != null && (
        <div className={`num mt-1 text-[10px] text-faint ${open ? "" : "hidden sm:block"}`}>
          {Number(t.prob).toFixed(1)}% to hit ≈ 1 in {Math.max(1, Math.round(100 / Math.max(Number(t.prob), 0.01)))} slates
        </div>
      )}
    </div>
  );
}

/* Tickets that cleared the EV gate and were refused anyway.
   REBUILT 2026-07-26. On the real board that day this panel IS the story: 18 tickets
   cleared +2% EV and every one died at the small-sample consensus gate, because CAL_START
   reset mktN and made that gate universal. A card empty because a counter is rebuilding
   looks identical to a card empty because the model found nothing — unless this says so.
   Reasons are ordered by count so whatever dominates leads; today that is `consensus`,
   and `no_ind_consensus` is currently a non-event (zero tickets). */
type BlockedRow = {
  name: string;
  type?: string | null;
  bsEv?: number | null;
  czEv?: number | null;
  consEv?: number | null;
  reason: string;
};

const BLOCK_LABEL: Record<string, string> = {
  consensus: "consensus disagrees",
  nv_tax: "NV price turns it negative",
  no_ind_consensus: "no independent consensus",
};

function BlockedPanel(props: { rows: BlockedRow[]; basisMode: boolean }) {
  const rows = props.rows;
  /* PHONE (2026-09-19): the summary line stays; the per-ticket list and the consensus paragraph fold behind
     a Show/Hide button below 640px so the card's own tickets are not a page-scroll away */
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;

  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.reason] = (counts[r.reason] || 0) + 1;
  const order: string[] = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);

  let best: number | null = null;
  for (const r of rows) if (r.czEv != null && (best === null || r.czEv > best)) best = r.czEv;

  const sorted: BlockedRow[] = [];
  for (const reason of order) for (const r of rows) if (r.reason === reason) sorted.push(r);

  return (
    <Panel>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">Cleared the gate, refused anyway</div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="blocked-list"
          data-testid="blocked-toggle"
          onClick={() => setOpen((v) => !v)}
          className="press shrink-0 rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-semibold text-muted sm:hidden"
        >
          {open ? "Hide" : "Show"}
        </button>
      </div>
      <div className="num mt-1 text-[12px] text-text">
        <b>{rows.length}</b> {rows.length === 1 ? "ticket" : "tickets"} had your edge and were stopped
        {order.map((r) => ` · ${counts[r]} ${BLOCK_LABEL[r] || r}`).join("")}
        {best !== null ? <span className="text-muted"> (best refused: +{best}% EV at DraftKings)</span> : null}
      </div>
      {counts.consensus ? (
        <div className={`mt-1 text-[10.5px] leading-relaxed text-faint ${open ? "" : "hidden sm:block"}`}>
          The consensus gate applies to every market under 100 graded legs. That counter restarted at CAL_START, so it
          is strict everywhere right now — see the calibration banner. Safe direction and temporary, but it is why the
          card is thin.
        </div>
      ) : null}
      <div id="blocked-list" className={`mt-2 space-y-1.5 ${open ? "" : "hidden sm:block"}`}>
        {sorted.map((b, i) => (
          <div key={i} className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
            <span className="font-semibold text-text">{b.name}</span>
            {b.czEv != null ? <span className="num text-pos">+{b.czEv}% EV</span> : null}
            <span className={b.reason === "nv_tax" ? "text-neg" : "text-gold"}>
              {BLOCK_LABEL[b.reason] || b.reason}
              <span className="num text-muted">
                {b.reason === "consensus"
                  ? ` (small-sample market · consensus EV ${b.consEv != null ? b.consEv + "%" : "—"})`
                  : b.reason === "no_ind_consensus"
                    ? " (every book behind this fair is the settling book, or the line is one-sided)"
                    : ` (book ${b.czEv != null ? b.czEv + "%" : "no quote"}) · no override`}
              </span>
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}


export default function BuilderPage() {
  const desk = useSport();
  if (CFB_ENABLED && desk === "cfb") {
    return (
      <>
        <PageHeader
          title="The Card"
          eyebrow="College Football"
          chip={<CfbChip />}
          sub="A CFB paper card with full core allocation from September 14, including forced selections — its own bank and its own ledger, never mixed with MLB."
        />
        <CfbBuilder />
      </>
    );
  }

  /* NFL desk (2026-09-08): the shared football card builder on the NFL desk handles (its own paper banner, bank and ledger). */
  if (NFL_ENABLED && desk === "nfl") {
    return (
      <>
        <PageHeader
          title="The Card"
          eyebrow="National Football League"
          chip={<NflChip />}
          sub="An NFL paper card with full Sunday allocation, varied stakes and fresh O/U props alongside game picks — its own bank and its own ledger, never mixed with MLB or CFB."
        />
        <NflBuilder />
      </>
    );
  }
  return <MlbBuilderPage />;
}
function MlbBuilderPage() {
  const [ticketFilter,setTicketFilter]=useSessionState<DiscoveryFilter>("app/builder:ticketFilter", {markets:defaultMarkets(ALL_MARKETS,["mlb"]),sports:["mlb"],timing:["pregame","live"],strategies:STRATEGIES.map(s=>s.key),timeWindow:[0,24]});
  const timeWindow=ticketFilter.timeWindow;
  const { data: board } = useBoard();
  // the global SportSwitch (🏈 CFB); the `sport` state below is the MLB desk's own ufc/asg sub-switch
  const desk = useSport();
  const [money, setMoneyState] = useState({ daily: 0, fun: 0, bankroll: 750 });
  const [cardV, setCardV] = useState(0);
  const [status, setStatus] = useState("");
  /* FOUND MODE: today (Pacific) once mounted — undefined in the static render, so the build day is never baked in */
  const ptToday = usePtToday();
  const foundToday = isFoundDay(ptToday);
  const [slip, setSlip] = useSessionState<PickRow[]>("app/builder:slip", []);
  const [query, setQuery] = useSessionState("app/builder:query", "");
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  // localStorage only after mount — an initializer read would diverge from the
  // server's "mlb" and trip a hydration mismatch
  const [sport, setSport] = useState<"mlb" | "ufc" | "asg">("mlb");
  useEffect(() => {
    try {
      const s = localStorage.getItem("pl_builder_sport");
      if (UFC_ENABLED && s === "ufc") setSport("ufc");
      else if (ASG_ENABLED && s === "asg") setSport("asg");
    } catch { /* fresh device */ }
  }, []);
  const pickSport = (s: "mlb" | "ufc" | "asg") => {
    setSport(s);
    try { localStorage.setItem("pl_builder_sport", s); } catch {}
  };

  useEffect(() => setMoneyState(getMoney()), []);
  // dk_fd: mounted-gated localStorage read (hydration rule)
  const [basisMode, setBasisMode] = useState(false);
  useEffect(() => setBasisMode(getSelectionMode() === "dk_fd"), []);
  // active EV gate + sizing-guide config, straight from the engine (mounted only)
  const [gatePct, setGatePct] = useState<number | null>(null);
  const [kellyGuide, setKellyGuide] = useSessionState("app/builder:kellyGuide", false);
  const [consMinN, setConsMinN] = useState<number | null>(null);
  useEffect(() => {
    const mode = getSelectionMode();
    const cfg = getEngine().get<{ coreEvMin?: number; dailyKellyGuide?: boolean; consMinN?: number }>("SH_CFG");
    // the gate only exists on the disciplined paths (dk_fd / ev_gated)
    setGatePct(mode === "dk_fd" || mode === "ev_gated" ? (cfg?.coreEvMin ?? 0) : null);
    setKellyGuide(cfg?.dailyKellyGuide !== false);
    setConsMinN(cfg?.consMinN ?? 100);
  }, []);

  const eng = typeof window !== "undefined" ? getEngine() : null;
  const d = board?.data;

  const locked: LockedEntry | null = useMemo(() => {
    if (!eng) return null;
    void cardV;
    const e = eng.get<(dt: string) => LockedEntry | null>("shLedgerFind")(todayStr());
    return e?.locked ? e : null;
  }, [eng, cardV]);
  /* INSTRUCTION 48 (2026-09-09): "LOCKED" is the first lock, not the day closed — the server
     keeps appending sweeps while pregame games remain. `now` refreshes with every locked
     recompute so the "still filling" line retires once the last first pitch has passed. */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => setNow(Date.now()), [cardV, locked]);

  // live "now" stats on the locked card's legs while games are in progress
  const liveReqs = useMemo(
    () => (locked?.games ? Object.values(locked.games).map((g) => ({ pk: g.pk, date: g.start ?? null })) : []),
    [locked],
  );
  const liveNow = useLiveNow(liveReqs);
  const ticketGameInfo: MlbGameInfo | undefined = d?.gameInfo ?? locked?.games;
  const lockedLegNow = useCallback(
    (l: { gkey?: string | null; lkey?: string | null }): LegNow | null =>
      locked?.games && l.gkey ? liveNow.legNow(locked.games[l.gkey]?.pk ?? null, l.lkey) : null,
    [locked, liveNow],
  );

  const card: CardCalc | null = useMemo(() => {
    if (!eng || !d || locked) return null;
    void cardV;
    return eng.get<(x: unknown) => CardCalc | null>("shCardCalc")(d);
  }, [eng, d, cardV, locked]);

  /* SELECTION-TIGHTENING NOTICE (Phase 1). The 0.5 restart zeroed every market's
     graded count, and mktN feeds the small-sample consensus gate — so for a few
     days the card is quieter and NO-PLAY is likelier for a reason that has
     nothing to do with edge. Unlabelled, that looks exactly like the model
     going cold, and an override booked on that misread would put false creep
     into the Discipline report. Scope: the card's own markets when there is a
     card, every market when there isn't (that's the "why is it strict" case). */
  const [genCount, setGenCount] = useState(0);
  useEffect(() => setGenCount(generatesToday()), [cardV, board]);

  const cal = useCalibration();
  const rebuild = useMemo(() => {
    if (consMinN == null) return null;
    const rel = cal.summary?.reliability ?? null;
    const mktN = rel ? Object.fromEntries(Object.entries(rel).map(([m, f]) => [m, f?.n ?? 0])) : null;
    const cardMarkets = (card?.alloc.picks ?? []).flatMap((p) =>
      (p.w.pl.legs ?? []).map((l) => marketOf(String(l.lkey ?? ""))),
    );
    const r = gateRebuild(mktN, consMinN, todayStr(), cardMarkets);
    return r.rebuilding ? r : null;
  }, [cal, consMinN, card]);

  /* Hardening Phase 3: record today's NO-PLAY verdict the moment the gate shows
     it (write-once per date; cloud-syncs). Honored vs overridden is derived
     later: an override lock on this date flips it to "overridden". */
  useEffect(() => {
    if (card?.alloc.noPlay && board?.date === todayStr()) markNoPlay(todayStr(), getSelectionMode());
  }, [card, board]);

  /* SHADOW CARD (display-only): the exact shAllocate + shFunPick pipeline run
     against the fresh board while today's real card is locked — pure recompute,
     zero ledger writes, no lock path */
  const shadow: CardCalc | null = useMemo(() => {
    if (!eng || !d || !locked) return null;
    void cardV;
    return eng.get<(x: unknown) => CardCalc | null>("shCardCalc")(d);
  }, [eng, d, cardV, locked]);

  const supp: SuppCalc | null = useMemo(() => {
    if (!eng || !locked) return null;
    void cardV;
    return eng.get<(x: unknown) => SuppCalc | null>("shSupplementalCalc")(d ?? null);
  }, [eng, d, cardV, locked]);

  const shadowDiff = useMemo(() => {
    if (!shadow || !locked) return null;
    const lockedIds = new Set([...locked.core, ...locked.funT].map((t) => t.id));
    const picks = [...shadow.alloc.picks, ...shadow.fun.picks];
    const kept = picks.filter((p) => lockedIds.has(p.id)).length;
    return { total: picks.length, kept, fresh: picks.length - kept, lockedN: lockedIds.size };
  }, [shadow, locked]);

  const lockSupp = () => {
    if (!eng) return;
    const r = eng.get<() => SuppResult>("shLockSupplemental")();
    if (r.ok) {
      setStatus(
        `Supplemental locked — ${r.added} ticket${r.added === 1 ? "" : "s"}, $${r.sum} recorded · $${r.left} of the FUN budget left today.`,
      );
      void syncNow(); // push the append so grading + CLV cover it from the cloud copy too
    } else {
      setStatus(r.err ?? "Supplemental lock didn't take.");
    }
    setCardV((v) => v + 1);
  };

  const updateMoney = useCallback((patch: Partial<typeof money>) => {
    setMoneyState((m) => {
      const next = { ...m, ...patch };
      if (debounce.current) clearTimeout(debounce.current);
      debounce.current = setTimeout(() => {
        setMoney(patch);
        setCardV((v) => v + 1);
      }, 300);
      return next;
    });
  }, []);

  const lock = () => {
    if (!eng) return;
    /* FOUND MODE (2026-10-03): the server locks each bet as the engine finds it — a device lock would write a
       second, competing card for the day */
    if (isFoundDay(todayStr())) {
      setStatus("Found day — the server locks every bet the engine finds, as it finds it; there is nothing to lock by hand.");
      return;
    }
    eng.get<() => void>("shLockCard")();
    const e = eng.get<(dt: string) => LockedEntry | null>("shLedgerFind")(todayStr());
    if (e?.locked) {
      const coreS = e.core.reduce((s, t) => s + t.stake, 0);
      const funS = e.funT.reduce((s, t) => s + t.stake, 0);
      setStatus(`Card locked — $${coreS} core + $${funS} fun recorded. Grades post as games go final.`);
    } else {
      setStatus("Lock didn't take — set a DAILY $ or FUN $ amount and make sure today's board is generated.");
    }
    setCardV((v) => v + 1);
  };

  const confirmPrice = (tid: string, val: string) => {
    if (!eng) return;
    eng.get<(id: string, v: string) => void>("shConfirmPrice")(tid, val);
    setCardV((v) => v + 1);
  };

  /* one locked ticket + its NV price-confirm input — shared by the CORE and FUN sections
     so splitting the panel (2026-08-19) could not fork the ticket behavior */
  const renderLockedTicket = (t: LockedTicket) => {
    if (!locked) return null;
    const started = t.legs.some((l) => {
      const gi = l.gkey ? locked.games[l.gkey] : null;
      return gi?.start && new Date(gi.start).getTime() <= Date.now();
    });
    return (
      <div key={t.id}>
        <TicketCard gameInfo={ticketGameInfo} filter={ticketFilter} timeWindow={timeWindow}
          t={{ name: t.name, legs: t.legs, czOdds: t.czOdds, czEv: t.czEv ?? null, bsOdds: t.bsOdds ?? null, bsEv: t.bsEv ?? null, prob: t.prob, confirmed: t.confirmed ?? null } as never}
          stake={t.stake}
          grade={locked.grading?.tickets?.[t.id]}
          tag={t.supplemental ? (t.late ? "supplemental · late" : "supplemental") : undefined}
          basisMode={basisMode}
          legNow={lockedLegNow}
        />
        {!started && !locked.grading?.tickets?.[t.id] && (
          <div className="mt-1.5 flex items-center gap-2 px-1">
            <span className="text-[10px] uppercase tracking-wide text-faint">NV price</span>
            <input
              defaultValue={t.confirmed ?? ""}
              placeholder={String(t.czOdds ?? "")}
              onBlur={(e) => e.target.value && confirmPrice(t.id, e.target.value)}
              className="num w-20 rounded-full border border-line-2 bg-surface-2 px-2.5 py-1 text-[11px] text-gold outline-none focus:border-gold/60"
            />
          </div>
        )}
      </div>
    );
  };

  /* ---------- manual slip ---------- */
  const playable: PickRow[] = useMemo(() => {
    if (!d) return [];
    const seen = new Set<string>();
    return Object.entries(d.categories)
      .filter(([k]) => k !== "all")
      .flatMap(([market, v]) => v.map(r=>({...r,market:r.market??market})))
      .filter((r) => {
        const k = `${r.label}|${r.sub}`;
        // Phase 2: suspended lines can't enter a slip — visible on the Board only
        if (r.cz == null || r.susp || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }, [d]);

  const results = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return playable
      .filter((r) => ticketFilter.markets.includes(String(r.market ?? marketOf(r.lkey ?? ""))) && inOddsRange(Number(r.czOdds ?? r.cz),ticketFilter.odds??{min:null,max:null}))
      .filter((r) => `${r.label} ${r.sub}`.toLowerCase().includes(q) && !slip.some((s) => s.label === r.label && s.sub === r.sub))
      .slice(0, 6);
  }, [query, playable, slip, ticketFilter]);

  const slipCalc = useMemo(() => {
    if (slip.length < 1) return null;
    const amToDec = (am: number) => (am > 0 ? 1 + am / 100 : 1 + 100 / -am);
    let p = 1;
    let dec = 1;
    // Phase 1 (fix file item 4): per-leg EV vs fair, live as legs come and go —
    // the leg with the worst price-vs-fair gap is what drags a ticket negative
    const legEvs: (number | null)[] = [];
    for (const r of slip) {
      const lp = (Number(r.prob) || 0) / 100;
      const cz = Number(String(r.czOdds).replace(/[^\d.-]/g, ""));
      const ld = amToDec(cz);
      p *= lp;
      dec *= ld;
      legEvs.push(lp > 0 && isFinite(ld) ? lp * ld - 1 : null);
    }
    const worstIdx: number | null =
      slip.length >= 2
        ? legEvs.reduce<number | null>(
            (best, e, i) => (e != null && (best == null || e < (legEvs[best] as number)) ? i : best),
            null,
          )
        : null;
    const fairDec = p > 0 ? 1 / p : null;
    const ev = p * dec - 1;
    const kelly = eng ? eng.get<(pp: number, dd: number) => number>("shKelly")(p, dec) : 0;
    const stake = ev > 0 ? Math.round(Math.min(0.02, kelly / 4) * money.bankroll) : 0; // Kelly is $0 at edge ≤ 0
    const games = slip.map((r) => String((r as { game?: string }).game ?? "")).filter(Boolean);
    const sameGame = new Set(games).size < games.length;
    return { p, dec, fairDec, ev, stake, sameGame, legEvs, worstIdx };
  }, [slip, eng, money.bankroll]);

  const decToAm = (dc: number) => (dc >= 2 ? Math.round((dc - 1) * 100) : -Math.round(100 / (dc - 1)));

  /* morning honesty: how many slate games have Caesars-playable props RIGHT NOW —
     games missing here are why an early card can't cover them yet */
  const czCover = useMemo(() => {
    if (!d) return null;
    const total = Object.keys(d.gameInfo ?? {}).length;
    if (!total) return null;
    const have = new Set<string>();
    for (const [k, rows] of Object.entries(d.categories)) {
      if (k === "all" || k === "ml" || k === "rl") continue;
      for (const r of rows) if (r.gkey && r.cz != null) have.add(String(r.gkey));
    }
    return { have: have.size, total };
  }, [d]);

  /* CFB desk (2026-09-05): the global SportSwitch routes the page to the College Football
     card builder (it carries its own paper banner). Every hook above has already run. */


  return (
    <>
      <PageHeader
        title="The Card"
        sub={
          sport === "ufc"
            ? "UFC — build any parlay from the card's DraftKings moneylines, priced against market consensus"
            : sport === "asg"
            ? "All-Star Game — a sized card of STRAIGHT bets (Caesars NV takes no ASG parlays)"
            : "Exact-sum daily card from the engine's allocator, the FUN bucket, and a manual slip — all priced at DraftKings"
        }
      />
      <PaperBanner date={ptToday} /><BoardFilters value={ticketFilter} onChange={setTicketFilter} markets={ALL_MARKETS} showSports={false} hideStyles hideTiming timeBounds={slateTimeBounds(Object.values(ticketGameInfo ?? {}).map(g=>g?.start))}/>
      <p className="mb-2 text-[10px] text-muted">Filters change visible picks only; card allocations stay the same.</p>

      {(UFC_ENABLED || ASG_ENABLED) && (
        <div className="mb-3 flex items-center gap-2">
          <FilterPill selected={sport === "mlb"} onClick={() => pickSport("mlb")}>⚾ MLB</FilterPill>
          {UFC_ENABLED && <FilterPill selected={sport === "ufc"} onClick={() => pickSport("ufc")}>🥊 UFC</FilterPill>}
          {ASG_ENABLED && <FilterPill selected={sport === "asg"} onClick={() => pickSport("asg")}>⭐ ASG</FilterPill>}
        </div>
      )}

      {sport === "ufc" ? (
        <UfcBuilder />
      ) : sport === "asg" ? (
        <AsgBuilderTab />
      ) : (
        <>
      <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-4">
        <MoneyInput label="Daily" value={money.daily} onChange={(n) => updateMoney({ daily: n })} disabled={!!locked} />
        <MoneyInput label="Fun" value={money.fun} onChange={(n) => updateMoney({ fun: n })} disabled={!!locked} />
        {/* Phase 6: bankroll is managed — base + logged deposits/withdrawals + graded P/L; edits live in Settings */}
        <span
          className="flex items-center gap-2 rounded-full border border-line-2 bg-surface-2 px-3 py-1.5 sm:px-4 sm:py-2"
          title="Managed bankroll: $2,500 base + logged deposits/withdrawals + realized graded P/L. Deposits and withdrawals are logged in Settings — the number itself is never hand-edited."
        >
          <span className="text-[10px] font-bold uppercase tracking-widest text-muted">Bankroll</span>
          <span className="num text-[14px] font-semibold text-text">{fmtMoney(money.bankroll)}</span>
          <span className="text-[9px] font-bold uppercase tracking-wide text-faint">managed</span>
        </span>
        {!locked && foundToday && (
          <span className="text-[11px] text-muted">Bets lock on their own as the engine finds them · up to $2500 today + today&apos;s wins</span>
        )}
        {!locked && !foundToday && (
          <Pill variant="gold" onClick={lock} disabled={!card || (card.alloc.picks.length === 0 && card.fun.picks.length === 0)}>
            🔒 Lock card
          </Pill>
        )}
      </div>
      {status && <div className="mb-4 text-[12px] text-pos">{status}</div>}
      {/* stale-quote VERIFY guard: dk_fd selection is only as good as its basis feed */}
      {basisMode && board && Date.now() - board.at > 20 * 60_000 && (
        <div className="num mb-4 text-[11.5px] text-gold">
          ⚠ DK/FD basis quotes are {Math.round((Date.now() - board.at) / 60_000)} min old — regenerate the board
          before locking so selection prices are verified fresh.
        </div>
      )}
      {!locked && czCover && (
        <div className={`num mb-3 text-[11px] sm:mb-4 sm:text-[11.5px] ${czCover.have < czCover.total ? "text-gold" : "text-muted"}`}>
          DraftKings props live for {czCover.have} of {czCover.total} games right now
          {czCover.have < czCover.total && (
            <span className="hidden sm:inline">
              {" — the rest usually post closer to first pitch. If you're generating early, regenerate right before locking so the card can cover the whole day."}
            </span>
          )}
        </div>
      )}

      {locked ? (
        <div className="space-y-3">
        <Reveal>
          <Panel
            title={`Today's card — LOCKED${locked.lateLock ? " (after first pitch, flagged)" : ""}${locked.overrode ? " · override day" : ""}`}
            className="glow-gold"
          >
            <div className="mb-3 text-[11.5px] text-muted">
              <b className="num text-text">{fmtMoney(locked.core.reduce((s, t) => s + t.stake, 0))}</b> core +{" "}
              <b className="num text-gold">{fmtMoney(locked.funT.reduce((s, t) => s + t.stake, 0))}</b> fun ·
              append-only, no retroactive edits. Confirm the NV app&apos;s price on any ticket until its first pitch.
            </div>
            {(() => {
              const coreSum = locked.core.reduce((s, t) => s + t.stake, 0);
              const pregame = Object.values(locked.games ?? {}).some((g) => g?.start && Date.parse(g.start) > now);
              return coreSum < locked.daily && pregame ? (
                <p data-testid="mlb-locked-filling" className="mt-1 text-[11px] text-gold">
                  Still filling — {fmtMoney(coreSum)} of {fmtMoney(locked.daily)} core placed. The desk keeps adding
                  while pregame games remain; a locked ticket never changes.
                </p>
              ) : null;
            })()}
            {/* CORE — the main check (2026-08-16: core is the only +/- that counts in net P/L) */}
            <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-[10px] font-bold uppercase tracking-widest text-text">Core money</span>
              <span className="num text-[11.5px] text-muted">
                {fmtMoney(locked.core.reduce((s, t) => s + t.stake, 0))} · {locked.core.length}{" "}
                {locked.core.length === 1 ? "ticket" : "tickets"}
              </span>
              <span className="text-[10px] text-faint">the main check — counts in net P/L</span>
            </div>
            {locked.core.length > 0 ? (
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{locked.core.map(renderLockedTicket)}</div>
            ) : (
              <div className="text-[12px] text-muted">No core tickets on this lock.</div>
            )}
            {/* FUN — its own block, gold like the dashboard's FUN line (2026-08-19, Josh: core and
                fun bets on the locked card were "just continuous" — they must read as two buckets) */}
            <div className="mt-4 border-t border-gold/25 pt-3">
              <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-[10px] font-bold uppercase tracking-widest text-gold">Fun money</span>
                <span className="num text-[11.5px] text-muted">
                  {fmtMoney(locked.funT.reduce((s, t) => s + t.stake, 0))} · {locked.funT.length}{" "}
                  {locked.funT.length === 1 ? "ticket" : "tickets"}
                </span>
                <span className="text-[10px] text-faint">HR longshots — tracked by itself, never in the core net</span>
              </div>
              {locked.funT.length > 0 ? (
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{locked.funT.map(renderLockedTicket)}</div>
              ) : (
                <div className="text-[12px] text-muted">{locked.funNote ?? "No fun tickets on today's card."}</div>
              )}
            </div>
          </Panel>
        </Reveal>

        {/* SUPPLEMENTAL FUN LOCKS — fun bucket only, inside the day's frozen FUN budget */}
        {supp && (
          <Reveal>
            <Panel title="Supplemental fun locks">
              <div className="num mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
                <span>
                  FUN budget <b className="text-text">{fmtMoney(supp.budget)}</b>
                </span>
                <span>
                  staked across today&apos;s locks <b className="text-text">{fmtMoney(supp.staked)}</b>
                </span>
                <span>
                  remaining <b className={supp.left > 0 ? "text-gold" : "text-muted"}>{fmtMoney(supp.left)}</b>
                </span>
              </div>
              {supp.left <= 0 ? (
                <div className="text-[12px] text-muted">
                  FUN budget fully deployed — supplemental locks reset tomorrow. The core card stays one lock per day,
                  always.
                </div>
              ) : !d ? (
                <div className="text-[12px] text-muted">
                  Generate today&apos;s board (Board tab) and the remaining {fmtMoney(supp.left)} can buy fresh
                  longshots — same rules as the at-lock FUN pick, and never a leg already on today&apos;s card.
                </div>
              ) : supp.fun.picks.length === 0 ? (
                <div className="text-[12px] text-muted">
                  No fun-eligible tickets clear the rules right now — longshot tiers (+800 up), at least a 0.1% true
                  hit rate, and no leg that already rides today&apos;s card. Regenerate closer to the evening games.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {supp.fun.picks.map((p) => (
                      <TicketCard gameInfo={ticketGameInfo} filter={ticketFilter} timeWindow={timeWindow} key={p.id} t={p.w.pl} stake={p.stake} tag="supplemental" basisMode={basisMode} />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Pill variant="gold" onClick={lockSupp}>
                      🔒 Lock supplemental — {fmtMoney(supp.fun.sum)}
                    </Pill>
                    <span className="text-[10.5px] text-faint">
                      Appends to today&apos;s ledger entry (own lock time, marked supplemental) — append-only, the core
                      card and existing grades are untouchable.
                    </span>
                  </div>
                </div>
              )}
            </Panel>
          </Reveal>
        )}

        {/* SHADOW CARD — display-only: what the pipeline would pick right now */}
        {shadow && shadowDiff && (
          <Reveal>
            <Panel title="If unlocked — current card" className="border border-dashed border-line-2">
              <div className="mb-3 text-[11.5px] text-muted">
                <b className="text-gold">Hypothetical.</b> The exact allocator + fun-pick pipeline run against the
                freshly generated board at your entered amounts — today&apos;s real card is the locked one above, and
                nothing here is recorded or lockable. Board parlay tabs sort by hit probability, not card order.
              </div>
              <div className="num mb-3 text-[11.5px] text-text">
                Diff vs locked: {shadowDiff.kept} of {shadowDiff.total} current ticket
                {shadowDiff.total === 1 ? "" : "s"} match the locked card · {shadowDiff.fresh} new ·{" "}
                {shadowDiff.lockedN} locked
              </div>
              {shadow.alloc.noPlay && shadow.fun.picks.length === 0 && shadow.alloc.picks.length === 0 ? (
                <div className="text-[12px] text-muted">
                  Right now the pipeline would sit: NO-PLAY — no ticket clears the EV gate on the current board.
                </div>
              ) : (
                <div className="space-y-4">
                  {shadow.alloc.picks.length > 0 && (
                    <div>
                      <div className="num mb-2 text-[11px] text-muted">
                        Core · {fmtMoney(shadow.alloc.sum)} across {shadow.alloc.picks.length} tickets · card EV{" "}
                        <EvBadge ev={(shadow.alloc.ev ?? 0) * 100} />
                      </div>
                      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                        {shadow.alloc.picks.map((p) => (
                          <TicketCard gameInfo={ticketGameInfo} filter={ticketFilter} timeWindow={timeWindow} key={p.id} t={p.w.pl} stake={p.stake} kelly={p.kelly} basisMode={basisMode} legWarn={p.w.pl.legs.length >= 3} />
                        ))}
                      </div>
                    </div>
                  )}
                  {shadow.fun.picks.length > 0 && (
                    <div>
                      <div className="num mb-2 text-[11px] text-gold">FUN · {fmtMoney(shadow.fun.sum)}</div>
                      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                        {shadow.fun.picks.map((p) => (
                          <TicketCard gameInfo={ticketGameInfo} filter={ticketFilter} timeWindow={timeWindow} key={p.id} t={p.w.pl} stake={p.stake} basisMode={basisMode} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          </Reveal>
        )}
        </div>
      ) : !d ? (
        <Panel>
          <EmptyState title="Generate today's board first" body="The card allocates across tickets the engine already produced — open the Board tab and generate, then come back." />
        </Panel>
      ) : !card || (money.daily === 0 && money.fun === 0) ? (
        <Panel>
          <EmptyState
            title="Enter a DAILY $ (and optional FUN $)"
            body="DAILY spreads across at least 4 tickets — max 25% on any one, never HR props, K's parlays only as last-resort fill (capped 15%), never past +1400, never the same pick twice. FUN buys 1–3 honest longshots."
          />
        </Panel>
      ) : (
        <div className="space-y-3">
          {/* upgrade 01: NO-PLAY is a first-class result — $0 recommended, staking takes an explicit override */}
          {card.alloc.noPlay && money.daily > 0 && (
            <Panel>
              <div className="space-y-3 py-2 text-center">
                <div className="text-[15px] font-semibold text-text">No positive-EV core card at DraftKings today</div>
                <div className="text-[12px] text-muted">
                  Recommended stake <span className="num font-bold text-text">$0</span>. Zero edge means zero stake — passing is a
                  position, and it costs nothing. Fun bucket unaffected.
                </div>
                {rebuild && (
                  <div className="text-left">
                    <RebuildNote rows={rebuild.rows} daysIn={rebuild.daysIn} />
                  </div>
                )}
                <Pill
                  variant="ghost"
                  onClick={() => {
                    eng?.get<(on: boolean) => void>("shSetOverride")(true);
                    setCardV((v) => v + 1);
                  }}
                >
                  Allocate anyway (tracked as an override)
                </Pill>
              </div>
            </Panel>
          )}

          <BlockedPanel rows={card.alloc.blocked ?? []} basisMode={basisMode} />

          {card.overrode && (
            <div className="flex items-center justify-between rounded-(--radius-panel) border border-neg/40 bg-neg/10 px-4 py-3 text-[12px] text-neg">
              <span>
                Override active — no ticket cleared breakeven EV, allocating anyway. The ledger stamps this day and tracks
                override P/L separately.
              </span>
              <button
                className="shrink-0 font-semibold underline"
                onClick={() => {
                  eng?.get<(on: boolean) => void>("shSetOverride")(false);
                  setCardV((v) => v + 1);
                }}
              >
                Undo
              </button>
            </div>
          )}

          {card.alloc.ev != null && card.alloc.ev <= 0 && card.alloc.picks.length > 0 && !card.overrode && (
            <div className="rounded-(--radius-panel) border border-gold/40 bg-gold/10 px-4 py-3 text-[12px] text-gold">
              Model suggests reduced action today: slate EV ≈ {(card.alloc.ev * 100).toFixed(1)}%. Allocating{" "}
              {fmtMoney(card.alloc.sum)} as requested.
            </div>
          )}

          {/* Odds spend is invisible until the month runs out: the server cap bounds
              /api/generate only, and an in-app regenerate never reaches it. Shown, not
              enforced — the price-age lock guard depends on being able to regenerate. */}
          {genCount >= 2 && (
            <div className="num rounded-(--radius-panel) border border-line-2 bg-surface-2/50 px-4 py-2 text-[11px] text-muted">
              {genCount} board generates on this device today · ~{(genCount * GEN_CREDITS_EST).toLocaleString()} Odds credits
              {genCount >= 4 && <span className="text-gold"> — heavy for one day</span>}
            </div>
          )}

          {/* Phase 1: on the card too — a quieter card needs the same explanation
              the NO-PLAY banner gets, before it reads as the model going cold */}
          {rebuild && card.alloc.picks.length > 0 && <RebuildNote rows={rebuild.rows} daysIn={rebuild.daysIn} />}

          {card.alloc.picks.length > 0 && (
            <Reveal>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                  Today&apos;s card · {fmtMoney(card.alloc.sum)} across {card.alloc.picks.length} tickets
                </h2>
                <span className="num flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted">
                  <span>entered {fmtMoney(card.enteredDaily)}</span>
                  <span title="Sum of each ticket's ¼-Kelly stake (2%-of-bankroll cap per ticket) — the bankroll-math-consistent daily">
                    Kelly-consistent <b className="text-text">{fmtMoney(card.kellyDaily)}</b>
                  </span>
                  <span>
                    {/* engine ev is a fraction; EvBadge (like ticket czEv) speaks percent */}
                    card EV <EvBadge ev={(card.alloc.ev ?? 0) * 100} />
                  </span>
                  {gatePct != null && (
                    <span
                      title={`Core tickets must clear +${gatePct}% EV at the selection price (${basisMode ? "DK/FD basis" : "DraftKings"}) — below the gate is a NO-PLAY, not a smaller bet`}
                    >
                      gate: <b className="text-text">+{gatePct}% EV min</b>
                    </span>
                  )}
                </span>
              </div>
              {/* dailyKellyGuide — advisory only, never blocks: oversizing is the one leak
                  discipline can't cap, so it gets named while the record is still young */}
              {kellyGuide && card.kellyDaily > 0 && card.enteredDaily > 5 * card.kellyDaily && (
                <div className="num mb-2 text-[11px] text-gold">
                  Entered {fmtMoney(card.enteredDaily)} is {(card.enteredDaily / card.kellyDaily).toFixed(1)}x the
                  Kelly-consistent {fmtMoney(card.kellyDaily)} — consider sizing down until CLV turns positive.
                </div>
              )}
              {card.enteredDaily > card.dailyCap && (
                <div className="mb-2 text-[11px] text-gold">
                  Daily capped at 10% of bankroll: allocating {fmtMoney(card.dailyCap)} of the {fmtMoney(card.enteredDaily)} entered.
                </div>
              )}
              {(card.alloc.unallocated ?? 0) > 0 && (
                <div className="mb-2 text-[11px] text-gold">
                  {fmtMoney(card.alloc.unallocated!)} unallocated — pool too thin to absorb it at disciplined sizing
                  (no ticket takes more than 4× its ¼-Kelly stake). Betting it anyway would be sizing off the wallet,
                  not the edge.
                </div>
              )}
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {card.alloc.picks.map((p) => (
                  <TicketCard gameInfo={ticketGameInfo} filter={ticketFilter} timeWindow={timeWindow} key={p.id} t={p.w.pl} stake={p.stake} kelly={p.kelly} basisMode={basisMode} legWarn={p.w.pl.legs.length >= 3} />
                ))}
              </div>
            </Reveal>
          )}

          {card.fun.picks.length > 0 && (
            <Reveal>
              <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">
                FUN money · {fmtMoney(card.fun.sum)} — high variance, most days lose, tracked separately
              </h2>
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {card.fun.picks.map((p) => (
                  <TicketCard gameInfo={ticketGameInfo} filter={ticketFilter} timeWindow={timeWindow} key={p.id} t={p.w.pl} stake={p.stake} basisMode={basisMode} />
                ))}
              </div>
            </Reveal>
          )}
        </div>
      )}

      {/* ---------- manual slip ---------- */}
      <Reveal>
        <Panel title="Manual slip — combine any playable picks" className="mt-4">
          {!d ? (
            <div className="text-[12px] text-muted">Generate the board to search picks.</div>
          ) : (
            <>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search a player or market…"
                className="w-full rounded-full border border-line-2 bg-surface-2 px-4 py-2.5 text-[13px] text-text outline-none focus:border-pos/50"
              />
              {results.length > 0 && (
                <div className="mt-2 space-y-1">
                  {results.map((r) => (
                    <button
                      key={`${r.label}|${r.sub}`}
                      onClick={() => {
                        setSlip((s) => [...s, r]);
                        setQuery("");
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[12.5px] hover:bg-white/[0.05]"
                    >
                      <span>
                        <span className="text-text">{r.label}<MlbPosTag label={r.label} market={r.lkey ? marketOf(r.lkey) : null} /></span> <span className="text-muted">{r.sub}</span>
                      </span>
                      <span className="num text-gold">{String(r.czOdds)}</span>
                    </button>
                  ))}
                </div>
              )}
              {slip.length > 0 && (
                <div className="mt-4 space-y-2">
                  {slip.map((r, i) => {
                    const lev = slipCalc?.legEvs?.[i] ?? null;
                    const worst = slipCalc?.worstIdx === i && lev != null && lev < 0;
                    return (
                      <div key={`${r.label}|${r.sub}`} className="flex items-center justify-between gap-2 text-[12.5px]">
                        <span>
                          <span className="text-text"><BoardLabel label={r.label} market={r.lkey ? marketOf(r.lkey) : null} /></span> <span className="text-muted">{r.sub}</span>
                          {worst && (
                            <span className="ml-2 rounded-full border border-neg/40 bg-neg/10 px-2 py-0.5 text-[9.5px] font-bold text-neg">
                              WORST PRICE VS FAIR
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-2">
                          {lev != null && (
                            <span className={`num text-[11px] ${lev >= 0 ? "text-pos" : "text-neg"}`}>
                              {lev >= 0 ? "+" : ""}
                              {(lev * 100).toFixed(1)}%
                            </span>
                          )}
                          <span className="num text-gold">{String(r.czOdds)}</span>
                          <button
                            onClick={() => setSlip((s) => s.filter((_, j) => j !== i))}
                            aria-label="remove"
                            className="rounded-full px-2 text-muted hover:text-neg"
                          >
                            ✕
                          </button>
                        </span>
                      </div>
                    );
                  })}
                  {slipCalc && slip.length >= 2 && (
                    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/[0.05] pt-3">
                      <span className="num text-[13px] text-text">
                        {fmtPct(slipCalc.p)} true · <span className="text-gold">{fmtAmerican(decToAm(slipCalc.dec))}</span> @ DK
                      </span>
                      {slipCalc.fairDec && (
                        <span className="num text-[12px] text-muted">fair {fmtAmerican(decToAm(slipCalc.fairDec))}</span>
                      )}
                      <EvBadge ev={slipCalc.ev * 100} />
                      {slipCalc.stake > 0 && (
                        <span className="num text-[12px] text-muted">¼-Kelly {fmtMoney(slipCalc.stake)}</span>
                      )}
                      {slipCalc.sameGame && (
                        <span className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] font-bold text-gold">
                          ⚠ same-game legs — outcomes correlated, EV shown assumes independence
                        </span>
                      )}
                      <Pill variant="ghost" onClick={() => setSlip([])} className="!px-3 !py-1 text-[11px]">
                        Clear
                      </Pill>
                    </div>
                  )}
                  {/* Phase 1 EV gate on the slip: below zero is a hard no; 0..gate is a warning band */}
                  {slipCalc && slip.length >= 2 && slipCalc.ev < 0 && (
                    <div className="mt-2 rounded-(--radius-panel) border border-neg/40 bg-neg/10 px-3 py-2 text-[12px] text-neg">
                      Engine grades this ticket {(slipCalc.ev * 100).toFixed(1)}% EV. Parlay Lab does not lock
                      negative-EV tickets — the flagged leg is what drags it under.
                    </div>
                  )}
                  {slipCalc && slip.length >= 2 && slipCalc.ev >= 0 && gatePct != null && slipCalc.ev * 100 < gatePct && (
                    <div className="mt-2 rounded-(--radius-panel) border border-gold/40 bg-gold/10 px-3 py-2 text-[12px] text-gold">
                      +{(slipCalc.ev * 100).toFixed(1)}% EV is below the +{gatePct}% gate — playable only as an
                      explicit override, and the ledger would stamp it.
                    </div>
                  )}
                  {/* fix-file Phase 3: leg-count discipline, live on the slip */}
                  {slip.length === 3 && (
                    <div className="mt-2 text-[11px] text-gold">
                      ⚠ 3 legs — the ceiling. 2-leg tickets are running −0.7% ROI; 3+ legs are 1-25.
                    </div>
                  )}
                  {slip.length >= 4 && (
                    <div className="mt-2 rounded-(--radius-panel) border border-neg/40 bg-neg/10 px-3 py-2 text-[12px] text-neg">
                      {slip.length} legs — core money is hard-capped at 3 legs (3+ leg tickets went 1-25), and even
                      the FUN bucket stops at 4. This build can&apos;t take daily money.
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </Panel>
      </Reveal>

      <div className="mt-3 text-[10.5px] text-faint">
        Card discipline is hard-coded: at least 4 tickets whenever the pool allows, no ticket over 25% of the daily or
        4× its ¼-Kelly stake (whichever is smaller — money the pool can&apos;t absorb at disciplined sizing is shown
        unallocated, never forced onto tickets), one prop never rides two tickets, HR props parlay only with HR props
        and never into the core card, and Pitcher K&apos;s parlays are last-resort fill only (capped at 15% — they went
        0-for-4 as lead tickets). Informational only, not betting advice.
      </div>
        </>
      )}
    </>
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
