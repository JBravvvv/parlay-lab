"use client";
import { StickerHero, countWord, plural } from "@/components/sticker/StickerHero";
import { useSessionState } from "@/lib/use-session-state";
import { LabelWithPos, PosTag } from "@/components/player/PosTag";
import { shownFootballPosition, useRosterPositions } from "@/lib/football/useRosterPositions";
import { boardCategoryValue, defaultMarkets } from "@/lib/market-scope";
import { BoardFilters } from "@/components/board/BoardFilters";
import { MultiSelect } from "@/components/props/MultiSelect";
import Link from "next/link";
import {FirstSundaySix} from "@/components/nfl/FirstSundaySix";
import { useLiveClock } from "@/lib/use-live-clock";
import { footballQuoteCurrent } from "@/lib/football/gen-pool";
import { gameTimeLabel, slateTimeBounds } from "@/lib/game-time-window";
import { DiscoveryFilters } from "@/components/props/DiscoveryFilters";
import { CrossBoardResults } from "@/components/props/CrossBoardResults";
import { ALL_MARKETS } from "@/lib/cross-sport";
import { STRATEGIES,marketRanksBy,discoveryMatches,type DiscoveryFilter } from "@/lib/discovery";
import { ticketMatches } from "@/lib/ticket-discovery";
import { PickContext } from "@/components/props/PickContext";
import {useFootballPrices,useFootballPropsPrices} from "@/lib/sportsbook/useFootballPrices";
import {useSportsbook} from "@/lib/sportsbook/store";
import {bookName} from "@/lib/sportsbook/books";

import { useEffect, useMemo, useState } from "react";
import { useIsFetching, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { DateRail } from "@/components/games/DateRail";
import { Reveal } from "@/components/motion/Reveal";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EvBadge } from "@/components/ui/EvBadge";
import { GradeChip } from "@/components/ui/GradeChip";
import { SplitsChip } from "@/components/ui/SplitsChip";
import { LeanChip } from "@/components/ui/LeanChip";
import { footballLeanIndex } from "@/lib/prop-lean";
import { findGameSplits, sideSplit, type SideSplit, type SplitsFeed } from "@/lib/splits";
import { useSplits } from "@/lib/use-splits";
import { KellyChip } from "@/components/ui/KellyChip";
import { OddsCell } from "@/components/ui/OddsCell";
import { Panel } from "@/components/ui/Panel";
import { FilterPill, Pill } from "@/components/ui/Pill";
import { Segmented } from "@/components/ui/Segmented";
import { StatTile } from "@/components/ui/StatTile";
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from "@/components/ui/states";
import { useLeague } from "@/components/football/LeagueContext";
import type { DeskClient, DeskHandles } from "@/lib/football/league";
import { CFB_PROPS_STALE_MS, cfbCacheLabel, cfbPricedAtLabel, cfbPropsQueryKey, cfbPropsStaleMs, cfbQueryKey, loadCfbProps } from "@/lib/cfb/client";
import { baseMarketOf, isH1Market, MARKET_WORDS, SIDE_MARKETS } from "@/lib/cfb/markets";
import { fmtLine } from "@/lib/cfb/model";
import { buildCfbPicks, CFB_PICK_CATEGORIES, setBandOf } from "@/lib/cfb/picks";
import { CFB_PARLAY_CATEGORIES, CFB_PROP_MARKETS, type CfbParlay, type CfbParlayCategory, type CfbParlayLeg, type CfbPickRow, type CfbPicks, type CfbPropsBoard } from "@/lib/cfb/props-types";
import { CFB_BANK_BASE } from "@/lib/cfb/rules";
import { decimalToAmerican, payout, profit } from "@/lib/calc-math";
import { usd } from "@/lib/ticket-payout";
import { getSyncKey } from "@/lib/ledgerSync";
import { refillDesk, refillReason } from "@/lib/refill-client";

/**
 * THE LEAGUE SEAM (2026-09-08, the NFL build): this Board is the shared football picks surface.
 * Every league-specific read — the props / parlays tables, the bank base, the client (query
 * keys, loaders, the cache-label formatters), the desk hook and the accent tone — comes off
 * `useLeague()` (default CFB_DESK, so an unwrapped render is the College Football Board it was;
 * src/components/nfl/NflPicksBoard.tsx mounts it under the NFL provider). The pinned CFB
 * names inside the components (`CFB_PROPS`, `CFB_PARLAYS`, `cfbCacheLabel`, `cfbPricedAtLabel`,
 * `PROPS_CACHE_H`, `LIVE_CACHE_MIN`) are LOCALS read off the league in scope — under the NFL
 * provider they are NFL_DESK's tables and formatters, not the CFB constants they shadow.
 * The exported CFB_*_KEY_PREFIX constants and refreshCfbBoard stay the CFB desk's own contract.
 */

/** the props query's staleTime: what is left of the loaded board's window (its ttlSec less its age), else the league's
    PROPS_STALE_MS (the CFB constant when no client is given). CfbPicksBoard binds this to its league's client as
    its local `propsBoardStaleMs`. */
function boardStaleMs(board: CfbPropsBoard | undefined, client?: DeskClient): number {
  if (board) return (client?.propsStaleMs ?? cfbPropsStaleMs)(board);
  return client ? client.PROPS_STALE_MS : CFB_PROPS_STALE_MS;
}
import type { CfbGame, CfbSlate } from "@/lib/cfb/types";
import { quotaRemaining } from "@/lib/fetcher";
import { fmtAmerican, fmtMoney, fmtPct } from "@/lib/format";
import { railLabel } from "@/lib/games";
import { gradeFromEv, gradeRank, gradeSortKey } from "@/lib/grade";
import { bookShort } from "./CfbGameCard";
import { PairMark, PlayerMark, TeamMark } from "./TeamMark";

/**
 * THE CFB BOARD — picks + parlays (2026-09-05, Josh: "The games list doesn't need to be on the
 * 'Board' when it's already on the 'Games' tab; what should be on the 'Board' tab is all of the
 * prop parlay options like MLB has with live, mixed, safe. Longshots, etc"). The games list
 * lives on Games; this surface is the MLB Board's shape for College Football: a day rail, four
 * stat tiles, TOP 50 / ALL scope, a category strip (sides, then one tab per player-prop
 * market), a search box, the ranked read-only table S → F on the EV at the selected book, and under it
 * the generated parlay sets in three views (PARLAYS / MIXED / LIVE) with tier and type filters.
 *
 * INSTRUCTION 42 (2026-09-05, Josh: "It should be grading every possible pick available on the
 * board … there needs to be A TON more [parlays] — 50 parlay options under each category"):
 * the pick categories now admit LIVE rows (graded like upcoming rows, no Kelly stake — the
 * table prints a LIVE tag in its place), the PICKS tile counts them ("N sides · M props · L
 * live"), and the parlay section is a chip-row of twelve category pills (ML … REC YDS, COMBOS,
 * MIXED live+pregame, LIVE) read off `picks.sets`, each up to CFB_PARLAYS.perCategory (50)
 * ranked tickets, with the tier filter underneath. Every count is the data's own.
 *
 * Review fixes (2026-09-05, INSTRUCTION 42): only the ACTIVE layout mounts (the phone carousel
 * or the ≥768px grid, decided by `useIsDesktop`) instead of both in one tree; the carousel
 * mounts PHONE_CHUNK tickets and appends more on a "Show more" tap up to SHOW_CAP; the sheen
 * runs on the top SHINE_TOP ranks only; a MIXED ticket tags its in-play LEG instead of wearing
 * a whole-ticket LIVE pill (only the LIVE set badges the ticket).
 *
 * INSTRUCTION 43 (2026-09-05, Josh: "It should be showing 50+ Anytime TD parlays"): a
 * single-market set that tier 1 (every leg EV ≥ CFB_PARLAYS.minLegEvPct) cannot fill extends to
 * selected-book-priced legs down to CFB_PARLAYS.setFloorEvPct; those tickets carry `gated: false`,
 * rank after the gated ones, and wear an EDGE − tag (`OpenTag`) beside the tier chip with the
 * EV chip dimmed — the Board says which tickets loosened the gate instead of hiding it. The
 * PARLAYS tile and the blurb count them ("N below gate"); the set blurbs read their leg count
 * and price band off `setBandOf` (anytime TD is 2–4 legs, +300 to +24900), never a literal.
 *
 * INSTRUCTION 44 (2026-09-05, Josh: "no they should be using in game lines as well; make it also
 * use in game prop lines for all of the same props as they are available"): the single-market
 * sets and COMBOS now build from pregame AND in-game Caesars legs (the engine stamps
 * `liveLegs` on each ticket). A ticket with in-game legs wears a small "N in-game" tag
 * (`InGameTag`, live tone, pulse dot) in its header chip row beside the tier chip on both cards —
 * on the ten pregame sets only, since MIXED's name and per-leg LIVE tag already say it and LIVE
 * wears the whole-ticket pill; the PARLAYS tile appends "N with in-game legs" counted over those
 * same ten sets; the set blurbs say the lines are pregame and in-game. Every N is the data's.
 *
 * Two feeds: the slate (sides — rows appear at once) and the props board (`/api/cfb/props`,
 * one query per date, stale for the board's own ttlSec (10 min live / 2 h pre-kick), never polled — a fresh pull costs
 * quota per event, and the route holds a daily credit budget it will not spend past). Every
 * figure is the feed's own or the model's own at the selected book' price; a missing value says "—".
 * Read-only, like the MLB Board: the Builder writes tickets, this page never does.
 */

const CATS: readonly { key: (typeof CFB_PICK_CATEGORIES)[number]; label: string; prop: boolean }[] = [
  { key: "all", label: "Sides & Props", prop: false },
  { key: "ml", label: "ML", prop: false },
  { key: "spread", label: "SPREAD", prop: false },
  { key: "total", label: "TOTAL", prop: false },
  { key: "ml_1h", label: "1H ML", prop: false },
  { key: "spread_1h", label: "1H SPREAD", prop: false },
  { key: "total_1h", label: "1H TOTAL", prop: false },
  { key: "anytime_td", label: "ANYTIME TD", prop: true },
  { key: "pass_tds", label: "PASS TDS", prop: true },
  { key: "pass_yds", label: "PASS YDS", prop: true },
  { key: "receptions", label: "Receptions O/U", prop: true },
  { key: "rush_yds", label: "Rush YDs O/U", prop: true },
  { key: "rec_yds", label: "Rec YDs O/U", prop: true },
  { key: "receptions_alt", label: "Receptions X+", prop: true },
  { key: "pass_tds_alt", label: "Pass TDs X+", prop: true },
  { key: "rush_yds_alt", label: "Rush YDs X+", prop: true },
  { key: "rec_yds_alt", label: "Rec YDs X+", prop: true },
  { key: "first_td", label: "First TD", prop: true },
  { key: "tds_over", label: "2+ TDs / TD ladders", prop: true },
];
type Cat = (typeof CATS)[number]["key"];

const SCOPES = [
  { key: "top", label: "Top 50" },
  { key: "all", label: "All" },
] as const;
type Scope = (typeof SCOPES)[number]["key"];
const TOP_N = 50;
/** featured cards in the TOP EDGES carousel */
export const FEATURED_N = 4;

const MARKET_WORD: Record<string, string> = { ...MARKET_WORDS };
/** the side (game-line) categories, full game and first half — the ones that never wait on the props pull */
const SIDE_CAT: ReadonlySet<string> = new Set(SIDE_MARKETS);
for (const m of CFB_PROP_MARKETS) MARKET_WORD[m.id] = m.label;

/* ---------- the one refresh control (INSTRUCTION 40, 2026-09-05) ----------
   Josh: "The green 'Refresh Board' button is gone from the Board screen". The page header
   carries ONE green primary pill (the MLB desk's "Refresh MLB" placement) and it refetches
   BOTH feeds: the slate (4-minute data cache) and the player-props board (Redis / a
   CFB_PROPS.revalidateSec cache with a daily credit budget) — a refresh inside either window
   spends no Odds API quota. The prefixes are the key builders' own first two segments, so a
   renamed key can never strand one feed. */

/** every ["cfb","slate",…] and ["cfb","props",…] query, whatever date / bankroll they carry */
export const CFB_SLATE_KEY_PREFIX = cfbQueryKey(null, CFB_BANK_BASE).slice(0, 2);
export const CFB_PROPS_KEY_PREFIX = cfbPropsQueryKey(null, CFB_BANK_BASE).slice(0, 2);

/** invalidate (and refetch, where mounted) the slate AND the props board */
export function refreshCfbBoard(qc: QueryClient): Promise<void> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: CFB_SLATE_KEY_PREFIX }),
    qc.invalidateQueries({ queryKey: CFB_PROPS_KEY_PREFIX }),
  ]).then(() => undefined);
}

/** the same two-prefix refresh for ANY league's board — the league's own key builders' first two segments
    (the NFL desk's ["nfl","slate"] / ["nfl","props"]); the CFB desk keeps refreshCfbBoard above */
export function refreshLeagueBoard(qc: QueryClient, L: Pick<DeskHandles, "client" | "bankBase">): Promise<void> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: L.client.queryKey(null, L.bankBase).slice(0, 2) }),
    qc.invalidateQueries({ queryKey: L.client.propsQueryKey(null, L.bankBase).slice(0, 2) }),
  ]).then(() => undefined);
}

/** JOSH'S REFRESH (2026-09-19, verbatim): "The CFB & NFL boards should function the same way as the MLB one does."
    The forced re-pull: every ACTIVE slate and props query of this desk (whatever date / bankroll is on screen) is
    fetched again with `refresh: true`, so the routes bypass the odds cache and the stored board, re-price every selected
    game with rows under the day's budget, and store the answer — the football twin of the MLB pill's stored server
    re-price. The sync phrase travels in the request header (never the URL); without one stored the loaders send no
    flag and this is an ordinary re-read. Nothing on screen yet → today's default keys. */
export async function forceRefreshLeagueBoard(
  qc: QueryClient,
  L: Pick<DeskHandles, "client" | "bankBase">,
): Promise<{ slates: CfbSlate[]; boards: CfbPropsBoard[] }> {
  const cache = qc.getQueryCache();
  const activeKeys = (prefix: readonly unknown[], fallback: readonly unknown[]): (readonly unknown[])[] => {
    const keys = cache.findAll({ queryKey: prefix as unknown[], type: "active" }).map((q) => q.queryKey as readonly unknown[]);
    return keys.length ? keys : [fallback];
  };
  /* the key builders' own shape: [league, feed, date | "today", bankroll] */
  const dateOf = (k: readonly unknown[]): string | undefined => (typeof k[2] === "string" && k[2] !== "today" ? k[2] : undefined);
  const bankOf = (k: readonly unknown[]): number => (typeof k[3] === "number" && k[3] > 0 ? k[3] : L.bankBase);
  const pull = async <T,>(key: readonly unknown[], fn: () => Promise<T>): Promise<T> => {
    await qc.cancelQueries({ queryKey: key as unknown[], exact: true });
    return qc.fetchQuery<T>({ queryKey: key as unknown[], queryFn: fn, staleTime: 0 });
  };
  // Props also refresh first-half lines. Read the slate afterward so those prices are current too.
  const boards = await Promise.all(
    activeKeys(L.client.propsQueryKey(null, L.bankBase).slice(0, 2), L.client.propsQueryKey(null, L.bankBase)).map(k =>
      pull<CfbPropsBoard>(k, () => L.client.loadProps(dateOf(k), { bankroll: bankOf(k), refresh: true }))),
  );
  const slates = await Promise.all(
    activeKeys(L.client.queryKey(null, L.bankBase).slice(0, 2), L.client.queryKey(null, L.bankBase)).map(k =>
      pull<CfbSlate>(k, () => L.client.loadSlate(dateOf(k), { bankroll: bankOf(k), refresh: true }))),
  );
  return { slates, boards };
}

/** JOSH (2026-09-19): "It should show the time of last board refresh." The stamp of the newest ACTIVE board of this
    desk — the props board's own `generatedAt` (the honest pull stamp: the moment its rows were priced, unmoved by a
    cache-served re-read), else the slate's. Active queries only, so a lingering board of another date never wins. */
export type BoardStamp = { at: number; feed: "props" | "slate"; games: number; rows: number; live: number };

export function boardStampOf(qc: QueryClient, slatePrefix: readonly unknown[], propsPrefix: readonly unknown[]): BoardStamp | null {
  const cache = qc.getQueryCache();
  const newest = <T,>(prefix: readonly unknown[], atOf: (d: T) => number): { data: T; at: number } | null => {
    let best: { data: T; at: number } | null = null;
    for (const q of cache.findAll({ queryKey: prefix as unknown[], type: "active" })) {
      const d = q.state.data as T | undefined;
      if (!d) continue;
      const at = atOf(d);
      if (!Number.isFinite(at) || at <= 0) continue;
      if (!best || at > best.at) best = { data: d, at };
    }
    return best;
  };
  const slate = newest<CfbSlate>(slatePrefix, (s) => Number(s.generatedAt));
  const props = newest<CfbPropsBoard>(propsPrefix, (b) => Date.parse(b.generatedAt));
  const games = slate?.data.games.length ?? 0;
  if (props) return { at: props.at, feed: "props", games, rows: props.data.rows.length, live: Number(props.data.live ?? 0) || 0 };
  if (slate) return { at: slate.at, feed: "slate", games, rows: 0, live: 0 };
  return null;
}

/** The header's "updated h:mm" — app/board/page.tsx mounts it in the football PageHeader's sub (desktop, appended to
    the sentence) and as the whole phone sub (`phone`: "N games · N prop rows · updated h:mm", the MLB header's shape).
    It reads the query cache directly and re-reads on every cache event, so it follows whatever date the board below
    is showing without owning any state of its own. */
export function CfbBoardStamp({ phone = false }: { phone?: boolean }) {
  const qc = useQueryClient();
  const L = useLeague();
  const [stamp, setStamp] = useState<BoardStamp | null>(null);
  useEffect(() => {
    const slatePrefix = L.id === "cfb" ? CFB_SLATE_KEY_PREFIX : L.client.queryKey(null, L.bankBase).slice(0, 2);
    const propsPrefix = L.id === "cfb" ? CFB_PROPS_KEY_PREFIX : L.client.propsQueryKey(null, L.bankBase).slice(0, 2);
    const read = () => {
      const next = boardStampOf(qc, slatePrefix, propsPrefix);
      setStamp((prev) =>
        prev?.at === next?.at && prev?.games === next?.games && prev?.rows === next?.rows && prev?.feed === next?.feed && prev?.live === next?.live
          ? prev
          : next,
      );
    };
    read();
    return qc.getQueryCache().subscribe(read);
  }, [qc, L]);
  const time = stamp ? new Date(stamp.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;
  if (phone) {
    return (
      <span data-testid="cfb-board-updated" data-feed={stamp?.feed}>
        {stamp && time ? `${stamp.games} games · ${stamp.rows} prop rows${stamp.live ? ` · ${stamp.live} live` : ""} · updated ${time}` : "loading the board…"}
      </span>
    );
  }
  return (
    <span data-testid="cfb-board-updated" data-feed={stamp?.feed}>
      {time ? ` · updated ${time}` : ""}
    </span>
  );
}

/** The header's green "Refresh Board" pill — app/board/page.tsx mounts it as the CFB PageHeader action
    (the NFL page mounts it under the NFL provider through NflRefreshPill). */
export function CfbRefreshPill({ label = "Generate Board" }: { label?: string } = {}) {
  const qc = useQueryClient();
  const L = useLeague();
  /* the league's two feed prefixes: the pinned CFB constants, else the desk's own key builders */
  const slateKey = L.id === "cfb" ? CFB_SLATE_KEY_PREFIX : L.client.queryKey(null, L.bankBase).slice(0, 2);
  const propsKey = L.id === "cfb" ? CFB_PROPS_KEY_PREFIX : L.client.propsQueryKey(null, L.bankBase).slice(0, 2);
  const cfbFetching = useIsFetching({ queryKey: CFB_SLATE_KEY_PREFIX }) + useIsFetching({ queryKey: CFB_PROPS_KEY_PREFIX });
  const ownFetching = useIsFetching({ queryKey: slateKey }) + useIsFetching({ queryKey: propsKey });
  /* INSTRUCTION 49: the refill call counts as fetching — one pinned `disabled={fetching}`, one "Pulling…" label */
  const [refilling, setRefilling] = useState(false);
  const fetching = (L.id === "cfb" ? cfbFetching : ownFetching) > 0 || refilling;
  /** the props route's PRE-KICK window in hours (props.revalidateSec) and its in-play window in minutes — the pill's
      title can see no board, so it names both; a loaded board prints its own window through the cache label */
  const PROPS_CACHE_H = L.props.revalidateSec / 3600;
  const LIVE_CACHE_MIN = L.props.liveRevalidateSec / 60;
  /* INSTRUCTION 49: after the re-price, with the sync phrase stored, run the desk's refill pass
     (POST /api/refill — the same server pass the five slots run) and print its one-line answer */
  const [note, setNote] = useState<string | null>(null);
  const onClick = async () => {
    /* JOSH'S REFRESH (2026-09-19, verbatim): "The CFB & NFL boards should function the same way as the MLB one does."
       Without the sync phrase the tap is what it was — the two feeds re-read, served from their caches inside the
       windows. WITH it, the desk's slate and props board are RE-PULLED (forceRefreshLeagueBoard: odds cache and
       stored board bypassed, every selected game with rows re-priced under the day's budget, the answer stored),
       then the refill pass as before, and the note names the time. Cost, Josh's call in those words: up to
       maxEvents × ~31 credits on a full CFB Saturday (60 events under the 2,500 rail, 372 held for live), 16 events
       under the NFL rail — the routes' budget rails are not lifted, and a board's note says what they refused. */
    if (!getSyncKey()) {
      await (L.id === "cfb" ? refreshCfbBoard(qc) : refreshLeagueBoard(qc, L));
      return;
    }
    setRefilling(true);
    try {
      const pulled = await forceRefreshLeagueBoard(qc, L);
      const r = await refillDesk(L.id);
      const at = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      setNote(
        [`board re-pulled ${at}`, pulled.boards.find((b) => b.note)?.note ?? null, refillReason(r.body)].filter(Boolean).join(" · "),
      );
      void L.sync.syncNow();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setRefilling(false);
    }
  };
  return (
    <>
      <Pill
        variant="primary"
        onClick={() => void onClick()}
        disabled={fetching}
        title={`With your sync phrase stored: a FULL re-pull — the slate's lines and every priced player-prop game are re-priced now and stored (no daily odds-credit cap), then the desk's refill pass runs (the same one the 08:00/09:30/12:00/15:00/16:45 PT slots run). Without it: re-reads the two feeds — sides cache up to 4 minutes per date, player props ${PROPS_CACHE_H} h pre-kick / ${LIVE_CACHE_MIN} min while a priced game is in play, and a re-read inside the window spends no quota.`}
        data-testid="cfb-refresh-board"
      >
        {fetching ? "Pulling…" : label}
      </Pill>
      {note && <span className="ml-2 text-xs text-muted" data-testid="cfb-refill-note">{note}</span>}
    </>
  );
}

/** "$10 wins $X" off the book's own decimal price — profit on a $10 stake, to the cent like every other payout on the desk */
const WIN_STAKE = 10;
function winsOn(dec: number): number {
  return profit(WIN_STAKE, dec);
}

function rowMatches(r: CfbPickRow, needle: string): boolean {
  return !needle || r.label.toLowerCase().includes(needle) || r.sub.toLowerCase().includes(needle);
}

/** the team behind a row / leg, off the slate (null for totals and unknown ids) */
function teamOf(games: Map<string, CfbGame>, gameId: string, teamId: string | null | undefined) {
  const g = games.get(gameId);
  if (!g || teamId == null) return null;
  return teamId === g.home.id ? g.home : teamId === g.away.id ? g.away : null;
}

/** the small in-play tag the table prints in place of a stake on a live row (INSTRUCTION 42) */
function LiveTag() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-live/50 bg-live/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-live" title="In play — graded on EV at the selected book, no ¼-Kelly stake on a live line" data-testid="cfb-live-tag">
      <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-live" aria-hidden /> live
    </span>
  );
}

/**
 * INSTRUCTION 46 (2026-09-08, Josh's word, verbatim: "Board & Builder should have player headshot
 * as well as team logo" / "it should be the team logo the player plays for not both team logos"):
 * a PROP pick is the player's headshot with HIS team's logo (PlayerMark — initials in the team
 * colour when ESPN has no headshot for him); a side is its team; the pair is ONLY a total.
 */
function Mark({
  games,
  gameId,
  teamId,
  kind,
  size = "sm",
  player,
  headshot,
  pos,
}: {
  games: Map<string, CfbGame>;
  gameId: string;
  teamId: string | null | undefined;
  kind: "side" | "prop";
  size?: "xs" | "sm" | "md";
  player?: string | null;
  headshot?: string | null;
  pos?: string | null;
}) {
  const L = useLeague();
  const g = games.get(gameId);
  const team = teamOf(games, gameId, teamId);
  if (kind === "prop" && player) return <PlayerMark teamIds={g ? [g.home.id, g.away.id] : []} player={player} headshot={headshot ?? null} team={team} pos={pos ?? null} size={size} />;
  if (team) return <TeamMark team={team} size={size} showRank showAbbr={false} />;
  if (g && kind === "side" && teamId == null) return <PairMark away={g.away} home={g.home} size={size} />;
  const accent = L.id === "nfl" ? "border-nfl/40 bg-nfl/10 text-nfl" : "border-cfb/40 bg-cfb/10 text-cfb";
  const tone = kind === "prop" ? accent : "border-line-2 bg-surface-2 text-muted";
  return (
    <span className={`num inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full border px-1 text-[8.5px] font-bold ${tone}`} aria-hidden>
      {kind === "prop" ? "P" : "—"}
    </span>
  );
}

/* ---------- the desk ---------- */

const NO_GAMES: never[] = [];

export function CfbPicksBoard({promotionOnly=false,parlaysOnly=false}:{promotionOnly?:boolean;parlaysOnly?:boolean}={}) {
  const L = useLeague();
  /* the league's own tables and client under the pinned CFB names (see the seam note above) */
  const { props: CFB_PROPS, parlays: CFB_PARLAYS } = L;
  const { cacheLabel: cfbCacheLabel, pricedAtLabel: cfbPricedAtLabel } = L.client;
  const PROPS_CACHE_H = CFB_PROPS.revalidateSec / 3600;
  const LIVE_CACHE_MIN = CFB_PROPS.liveRevalidateSec / 60;
  const propsBoardStaleMs = (board: CfbPropsBoard | undefined) => boardStaleMs(board, L.client);
  const { today, date, pick, rail, bankroll, q, slate: rawSlate } = L.useDesk();
  useEffect(()=>{
    if(!promotionOnly) return;
    const sunday=new Date(`${today}T12:00:00Z`);
    sunday.setUTCDate(sunday.getUTCDate()+(7-sunday.getUTCDay())%7);
    pick(sunday.toISOString().slice(0,10));
  },[promotionOnly,today]);

  const slate=useFootballPrices(rawSlate,bankroll??L.bankBase,L.rules);
  const selectedBook=bookName(useSportsbook());
  const [discovery,setDiscovery]=useSessionState<DiscoveryFilter>("cfb/CfbPicksBoard:discovery", {timing:["pregame","live"],markets:defaultMarkets(ALL_MARKETS,[L.id]),strategies:STRATEGIES.map(s=>s.key),sports:[L.id],timeWindow:[0,24]});
  const [cat, setCat] = useSessionState<Cat>("cfb/CfbPicksBoard:cat", "all");
  const [scope, setScope] = useSessionState<Scope>("cfb/CfbPicksBoard:scope", "top");
  const [search, setSearch] = useSessionState("cfb/CfbPicksBoard:search", "");
  /* bet % / money % on side rows (2026-09-18) — props have no public split */
  const splitsFeed = useSplits(L.id);

  /** the slate for the picked date only — a rail mid-switch reads as loading */
  const current = slate && slate.date === date ? slate : null;
  const propsOn = bankroll != null && current != null && current.games.length > 0 && !current.oddsMissing;
  const propsQ = useQuery<CfbPropsBoard>({
    queryKey: L.client.propsQueryKey(date, bankroll ?? L.bankBase),
    queryFn: () => L.client.loadProps(date, { bankroll: bankroll ?? undefined }),
    // stale for the board's own window (ttlSec: 600 s while a priced game is live, else the
    // route's 2 h) — after a live pull the LIVE / MIXED parlays must not sit on a 10-min board
    // for 2 h (2026-09-05); still never polled
    staleTime: (q) => propsBoardStaleMs(q.state.data),
    refetchInterval: false,
    retry: 0,
    enabled: propsOn,
  });
  const pricedProps=useFootballPropsPrices(propsQ.data,bankroll??L.bankBase,L.rules);
  const liveClock=useLiveClock();
  /* a position on every pick (2026-09-28): ESPN rosters fill the rows the props context could not join — the same
     shared, keyless fetch the Parlay Builder reads — and each row carries the position it shows */
  const roster = useRosterPositions(L.id, pricedProps?.rows, current?.games ?? NO_GAMES, propsOn);
  const propRows = useMemo(()=>pricedProps?.rows.filter(r=>footballQuoteCurrent(r,pricedProps.pricedAt,liveClock||Date.now(),L.props.liveRevalidateSec*1000)).map(r=>{const pos=shownFootballPosition(roster.positionOf(r),r.pos);return pos===r.pos?r:{...r,pos};})??null,[pricedProps,liveClock,L.props.liveRevalidateSec,roster.positionOf]);
  const propsPending = propsOn && propsQ.isPending;

  const games = useMemo(() => new Map((current?.games ?? []).map((g) => [g.id, g])), [current]);
  const picks: CfbPicks | null = useMemo(
    () => (current ? buildCfbPicks({...current,games:current.games.map(g=>g.status==="live"?{...g,rows:[]}:g)}, propRows, { now: Date.now(), bankroll: bankroll ?? L.bankBase, parlays: L.parlays, idPrefix: L.idPrefix, rules: L.rules }) : null),
    [current, propRows, bankroll, L.bankBase, L.parlays, L.idPrefix, L.rules],
  );

  const needle = search.trim().toLowerCase();
  const isAlternate = (market: string) => market.endsWith("_alt") || market === "first_td" || market === "tds_over";
  const catRows = picks?.categories[cat] ?? [];
  /* the select names the list: a Customize set that is neither one category nor the default board reads "Custom markets" */
  const catValue = boardCategoryValue(cat, discovery.markets, ALL_MARKETS, discovery.sports);
  const chanceRanks=useMemo(()=>marketRanksBy(picks?.categories.all??[],r=>r.market,r=>r.player??r.label,r=>(r.fair??0)*100),[picks]);
  const matchingRows = useMemo(() => {
    const hit = catRows.filter((r) => rowMatches(r, needle) && discoveryMatches({chanceRank:chanceRanks.get(r),market:r.market,am:r.cz?.price??NaN,prob:(r.fair??0)*100,ev:r.evCz??-Infinity,start:games.get(r.gameId)?.start,started:r.status==="live",sport:L.id},discovery));
    return hit;
  }, [catRows, needle, scope, discovery, games, L.id]);

  const rows = scope === "top" ? matchingRows.slice(0, TOP_N) : matchingRows;
  const all = matchingRows;
  const sides = all.filter((r) => r.kind === "side").length;
  const propsN = all.length - sides;
  const plusEv = all.filter((r) => (r.evCz ?? -1) > 0);
  const top = plusEv[0] ?? null;
  /** the featured strip: the ranked +EV picks that carry a selected-book price (S → F, EV, fair) */
  const featured = useMemo(() => plusEv.filter((r) => r.cz != null), [plusEv]);
  /** every ticket across the twelve category sets (INSTRUCTION 42) — the engine emits each leg set under one category only, so the sets are disjoint */
  const setTickets = useMemo(() => (picks ? CFB_PARLAY_CATEGORIES.flatMap((k) => picks.sets[k] ?? []) : []), [picks]);
  const parlayCount = setTickets.length;
  const tierCount = (tier: string) => setTickets.filter((t) => t.tier === tier).length;
  /** INSTRUCTION 43: tickets across the sets built past the −3 leg gate (`gated: false`) */
  const openCount = setTickets.filter((t) => !t.gated).length;
  /** INSTRUCTION 44: tickets in the ten pregame sets (single-market + combo) carrying at least one in-game leg (`liveLegs` > 0) —
      MIXED and LIVE are in-game by definition (LIVE is already the tile's "N live"), so they are not counted here */
  const inGameCount = setTickets.filter((t) => t.liveLegs > 0 && t.category !== "mixed" && t.category !== "live").length;
  const liveRows = picks?.liveRows ?? 0;
  const liveGames = current?.games.filter((g) => g.status === "live").length ?? 0;
  const quota = quotaRemaining();
  /* the desk's accent on the table's market chip and Caesars-line note (both literal class strings) */
  const marketChip = "pick-market";
  const accentText = L.id === "nfl" ? "text-nfl" : "text-cfb";

  /* PROP MARKET LEAN (2026-09-18): the vig-free share of the settlement book's over/under pair on
     every prop row — price-implied, never a bet count (see src/lib/prop-lean.ts) */
  const leanIndex = useMemo(() => footballLeanIndex(propRows, "cz"), [propRows]);

  const columns: Column<CfbPickRow>[] = useMemo(
    () => [
      {
        key: "pick",
        header: "Pick",
        stickyLeft: 0,
        sortValue: (r) => r.label,
        cell: (r) => (
          <div className="flex max-w-[176px] items-center gap-2 md:max-w-[280px]">
            <Mark games={games} gameId={r.gameId} teamId={r.kind === "side" ? (baseMarketOf(r.market) === "total" ? null : sideTeamId(r, games)) : propTeamId(r, propRows)} kind={r.kind} player={r.player} headshot={r.headshot} pos={r.pos} />
            <div className="min-w-0">
              <div className="pick-identity-name text-text">{r.label}</div>
              <div className="truncate text-[10.5px] text-faint">
                {/* the position rides line two (2026-09-28): line one is capped at 176px on a phone, and a tag seated
                    after the name pushed the line being bet into the ellipsis */}
                {r.kind === "prop" && <PosTag pos={r.pos} className="mr-1" />}
                {r.kind === "prop" && <span className={`mr-1 rounded-sm px-1 text-[9px] font-bold uppercase tracking-wide ${marketChip}`}>{MARKET_WORD[r.market] ?? r.market}</span>}
                {r.sub}
                <PickContext pick={{sport:L.id,game:r.gameId,player:r.player??undefined,market:r.market,line:propRows?.find(p=>p.key===r.key)?.line,side:propRows?.find(p=>p.key===r.key)?.side==="under"?"u":"o",start:games.get(r.gameId)?.start}}/>
                {r.kind === "side" && <SplitsChip split={sideSplitOf(r, games, splitsFeed)} className="ml-1.5" />}
                {r.kind === "prop" && leanIndex.get(r.key) && <LeanChip lean={leanIndex.get(r.key)!.lean} side={leanIndex.get(r.key)!.side} compact className="ml-1.5" />}
              </div>
            </div>
          </div>
        ),
      },
      /* INSTRUCTION 69: by letter, then by EV inside the letter — the same key the MLB board sorts on */
      { key: "grade", header: "Grade", fit: true, sortValue: (r) => gradeSortKey(gradeRank(r.grade), r.evCz), cell: (r) => <GradeChip grade={r.grade} basis="EV @ selected book" /> },
      {
        key: "fair",
        header: "Fair",
        numeric: true,
        fit: true,
        sortValue: (r) => r.fair ?? -1,
        cell: (r) =>
          r.fair != null && r.fairAm != null ? (
            <span className="num" title={r.push > 0 ? `${fmtPct(r.fair)} win · ${fmtPct(r.push)} push` : `${fmtPct(r.fair)} to hit`}>
              {fmtAmerican(r.fairAm)} <span className="text-[10px] text-faint">{fmtPct(r.fair, 0)}</span>
            </span>
          ) : (
            <span className="text-faint">—</span>
          ),
      },
      {
        key: "cz",
        header: "Book",
        headerTitle: "Price at the selected sportsbook (DraftKings settles every desk)",
        numeric: true,
        fit: true,
        sortValue: (r) => r.cz?.price ?? -100000,
        cell: (r) =>
          r.cz ? (
            <span className="inline-flex items-baseline gap-1">
              <OddsCell odds={r.cz.price} book="caesars" />
              {baseMarketOf(r.market) !== "ml" && r.cz.line != null && r.line != null && Math.abs(r.cz.line - r.line) > 1e-9 && (
                <span className={`num text-[9.5px] ${accentText}`} title="The selected sportsbook line differs from the consensus line">
                  @{baseMarketOf(r.market) === "spread" ? fmtLine(r.cz.line) : r.cz.line}
                </span>
              )}
            </span>
          ) : (
            <span className="text-faint">—</span>
          ),
      },
      {
        key: "best",
        header: "Best",
        numeric: true,
        fit: true,
        sortValue: (r) => r.best?.price ?? -100000,
        cell: (r) =>
          r.best ? (
            <span className="num text-[12px] text-muted">
              {fmtAmerican(r.best.price)} <span className="text-[9.5px] text-faint">{bookShort(r.best)}</span>
            </span>
          ) : (
            <span className="text-faint">—</span>
          ),
      },
      { key: "ev", header: "EV", headerTitle: "EV at the selected book's price", numeric: true, fit: true, sortValue: (r) => r.evCz ?? -999, cell: (r) => (r.evCz != null ? <EvBadge ev={r.evCz} /> : <span className="text-faint">—</span>) },
      {
        key: "kelly",
        header: "¼-Kelly",
        numeric: true,
        fit: true,
        sortValue: (r) => r.kelly ?? -1,
        // INSTRUCTION 42 (2026-09-05): live rows carry no stake — a LIVE tag sits where the ¼-Kelly chip would
        cell: (r) => (r.status === "live" ? <LiveTag /> : r.kelly != null ? <KellyChip stake={r.kelly} /> : <span className="text-faint">—</span>),
      },
    ],
    [games, propRows, marketChip, accentText, splitsFeed, leanIndex],
  );

  const loading = bankroll == null || q.isPending || (slate != null && current == null && !q.isError);
  const catIsProp = CATS.find((c) => c.key === cat)?.prop ?? false;
  if(parlaysOnly) return <div className="space-y-3"><DateRail dates={rail} date={date} today={today} onPick={pick} />{loading ? <SkeletonRows rows={5}/> : q.isError ? <ErrorState title="Could not load parlays" body={(q.error as Error).message} onRetry={()=>void q.refetch()}/> : picks ? <CfbParlaysSection picks={picks} games={games} propsPending={propsPending} liveGames={liveGames}/> : <EmptyState title="No priced parlays yet" body="Choose another slate date or generate the Board."/>}</div>;
  if(promotionOnly) return <div className="sunday-six-page space-y-3">
    <Link replace href="/board" className="board-mode-link">← Back to NFL Board</Link>
    <div className="sunday-six-hero"><span className="text-gold text-xs font-bold uppercase tracking-widest">Caesars exclusive · weekly promotion</span><h1 className="display text-2xl font-bold">First Sunday Six</h1><p className="text-sm text-muted">Explore the early-slate touchdown race, compare estimated chances and review the weekly bonus-pool scenario.</p></div>
    <label className="flex items-center gap-3 text-sm font-bold text-gold">Slate date <input aria-label="First Sunday Six slate date" type="date" value={date} onChange={e=>{if(e.target.value)pick(e.target.value);}} className="rounded-lg border border-gold/40 bg-surface px-3 py-2 text-text" /></label>
    <button type="button" className="rounded-lg border border-gold/50 bg-gold/15 px-4 py-2 text-sm font-bold text-gold disabled:opacity-50" disabled={q.isFetching||propsQ.isFetching} onClick={()=>{void q.refetch();void propsQ.refetch();}}>{q.isFetching||propsQ.isFetching?'Loading suggestions…':'Refresh suggestions'}</button>
    {loading&&<p role="status">Loading NFL slate…</p>}
    {q.isError&&<p role="alert" className="text-neg">The NFL slate could not be loaded. Try again shortly.</p>}
    {propsPending&&<p role="status">Loading this Sunday’s First TD estimates…</p>}
    {propsQ.isError&&<p role="alert" className="text-neg">First TD estimates could not be loaded. Use Refresh suggestions to retry.</p>}
    <FirstSundaySix date={date} games={current?.games??[]} board={propsQ.data} now={liveClock||Date.now()} positionOf={roster.positionOf}/>
  </div>;


  return (
    <div className="space-y-3">
      <StickerHero
        eyebrow={`Board · ${L.short}`}
        headline={picks ? (all.length === 0 ? "Nothing priced yet." : `${all.length} ${plural(all.length, "pick")} priced. ${countWord(plusEv.length)} +EV.`) : "Pricing the board."}
        tiles={picks ? [{ value: all.length, label: "picks priced" }, { value: plusEv.length, label: `+EV at ${selectedBook}` }, { value: selectedBook, label: "your book" }] : undefined}
      />
      <DateRail dates={rail} date={date} today={today} onPick={pick} />
      <div className="board-pulse md:hidden" aria-label="Board summary">
        <span><b>{picks ? all.length : "—"}</b> picks</span>
        <span className="text-pos"><b>{picks ? plusEv.length : "—"}</b> +EV</span>
        {L.id === "nfl" && <Link replace href="/first-sunday-six">★ First Sunday Six <span aria-hidden>↗</span></Link>}
      </div>
      <div className="hidden md:block">
        {L.id === "nfl" && <Link replace href="/first-sunday-six" className="board-promo-link">★ First Sunday Six →</Link>}
      <div className="board-summary grid grid-cols-2 gap-2 md:grid-cols-4">
        <StatTile
          label="Picks"
          value={picks ? String(all.length) : "—"}
          sub={picks ? `${sides} sides · ${propsPending ? "props pricing…" : `${propsN} props`}${liveRows > 0 ? ` · ${liveRows} live` : ""}` : railLabel(date)}
          tone={L.id}
          icon="🏈"
        />
        <StatTile label="+EV at selected book" value={picks ? String(plusEv.length) : "—"} sub={picks ? `of ${all.length} priced picks` : undefined} tone={plusEv.length > 0 ? "pos" : "muted"} />
        <StatTile
          label="Best edge"
          value={top ? <span className="block truncate text-[16px]">{top.label}</span> : "—"}
          sub={top && top.evCz != null && top.cz ? <><PosTag pos={top.kind === "prop" ? top.pos : null} className="mr-1" />{`${fmtAmerican(top.cz.price)} · ${top.evCz > 0 ? "+" : ""}${top.evCz.toFixed(1)}%${top.kelly != null ? ` · ¼K ${fmtMoney(top.kelly)}` : ""}`}</> : "no +EV pick yet"}
          tone={top ? "pos" : "muted"}
        />
        <StatTile
          label="Parlays"
          value={picks ? String(parlayCount) : "—"}
          sub={picks ? `${tierCount("SAFER")} safer · ${tierCount("LONGSHOT")} longshot · ${tierCount("MIX")} mix${liveGames ? ` · ${liveGames} live` : ""}${openCount ? ` · ${openCount} below gate` : ""}${inGameCount ? ` · ${inGameCount} with in-game legs` : ""}` : undefined}
          tone={parlayCount > 0 ? "gold" : "muted"}
        />
      </div>

      </div>
      <div className="board-category" data-testid="cfb-board-cats">
        <MultiSelect single label="Pick category" value={[catValue]} options={[...(catValue==="custom"?[{key:"custom",label:`Custom markets · ${picks?.categories.all.filter(r=>discovery.markets.includes(r.market)).length ?? 0}`}]:[]),...CATS.map(c=>({key:c.key,group:c.key==="all"?undefined:!c.prop?"Sides":isAlternate(c.key)?"Alt Props":"Props",label:`${c.label} · ${c.prop && propsPending ? '…' : (c.key==="all"?picks?.categories.all.filter(r=>defaultMarkets(ALL_MARKETS,[L.id]).includes(r.market)).length:picks?.categories[c.key]?.length) ?? 0}`}))]} onChange={v=>{if(v[0]==="custom")return;const next=v[0] as typeof cat;setCat(next);setDiscovery(d=>({...d,markets:next==="all"?defaultMarkets(ALL_MARKETS,d.sports):[next]}));}}/>
      </div>

      {/* the category names the list (2026-09-28): an odds or time change kept a one-category market set while the
          select fell back to Sides & Props — and re-picking it was a dead radio. One category's market = that category */}
      <BoardFilters value={discovery} onChange={v=>{setDiscovery(v);setCat(v.markets.length===1&&CATS.some(c=>c.key===v.markets[0])?v.markets[0] as Cat:"all");}} markets={ALL_MARKETS} timeBounds={slateTimeBounds((current?.games ?? []).map(g=>g.start))}/>
      {discovery.sports.some(s=>s!==L.id)&&<CrossBoardResults date={date} filter={discovery}/>}
      <div className="board-search-row flex flex-wrap items-center gap-2">
        <Segmented options={SCOPES} value={scope} onChange={setScope} size="md" tone={L.id} label="Scope" />
        <label className="relative min-w-0 flex-1 basis-[160px]">
          <span className="sr-only">Search picks</span>
          <input
            type="search"
            aria-label="Search picks"
            placeholder="Search picks…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
            data-league={L.id}
            className="num h-11 w-full rounded-full border border-line-2 bg-white/[0.04] px-4 text-[16px] text-text outline-none placeholder:text-faint focus:border-cfb/60 data-[league=nfl]:focus:border-nfl/60 md:h-9 md:text-[13px]"
          />
        </label>
      </div>


      {loading ? (
        <Panel>
          <SkeletonRows rows={8} />
        </Panel>
      ) : q.isError ? (
        <Panel>
          <ErrorState title={`Couldn't load the ${L.short} slate`} body={(q.error as Error).message} onRetry={() => void q.refetch()} />
        </Panel>
      ) : !current || current.games.length === 0 ? (
        <Panel>
          <EmptyState title={`No ${L.noun} games on ${railLabel(date)}`} body="Pick another date on the rail — it lists every date the odds feed has an upcoming kickoff." />
        </Panel>
      ) : current.oddsMissing ? (
        <div className="rounded-(--radius-panel) border border-neg/30 bg-neg/5 px-4 py-3 text-[12px] leading-relaxed text-muted">
          <b className="text-neg">Scores only.</b> The server had no odds feed for this load (no key, or the fetch failed) — no prices, no EV, no
          grades, no props and no parlays; nothing is estimated in their place. The Games tab still shows the slate.
        </div>
      ) : (
        <>
          {featured.length > 0 && <TopEdges rows={featured} total={plusEv.length} games={games} propRows={propRows} />}

          <Reveal>
            {rows.length === 0 ? (
              <Panel>
                {catIsProp && propsPending ? (
                  <div className="space-y-3">
                    <div className="text-[11px] text-muted">Pricing player props at the selected book…</div>
                    <SkeletonRows rows={5} />
                  </div>
                ) : (
                  <EmptyState
                    title={needle ? `Nothing matches “${search.trim()}”` : cat === "all" ? "No playable picks yet" : `No ${CATS.find((c) => c.key === cat)?.label} picks yet`}
                    body={
                      needle
                        ? `Try a ${L.id === "nfl" ? "team" : "school"}, a player or an abbreviation.`
                        : catIsProp && propsQ.isError
                          ? "The player-props feed did not answer — sides are still priced."
                          : catIsProp
                            ? `A prop needs ${CFB_PROPS.minBooks} books at a line and a selected-book price before it is a pick.`
                            : "A pick needs a selected-book price on a game that is upcoming or in play."
                    }
                  />
                )}
              </Panel>
            ) : (
              <DataTable pageSize={10} columns={columns} rows={rows} rowKey={(r) => r.key} maxHeight="62vh" stagger={scope === "top"} rowClassName={(r) => ((r.evCz ?? -1) > 0 ? "ev-glow" : "")} defaultSort={{ key: "grade", dir: -1 }} resetKey={`${date}|${scope}|${cat}|${search}|${JSON.stringify(discovery)}`} />
            )}
          </Reveal>

          <div className="text-[10.5px] leading-relaxed text-faint" data-testid="cfb-props-footnote">
            {propsPending ? (
              <span className="inline-flex items-center gap-2">
                <Skeleton className="h-3 w-3 rounded-full" /> pricing player props · sides are live now
              </span>
            ) : propsQ.isError ? (
              <span>
                <span className="text-neg">Player props unavailable</span> — {(propsQ.error as Error).message}. Sides only until the feed answers.
              </span>
            ) : propsQ.data ? (
              <span>
                priced <span className="num">{propsQ.data.fetched - propsQ.data.noProps}</span> of <span className="num">{propsQ.data.events}</span> games
                {propsQ.data.live ? ` · ${propsQ.data.live} in play` : ""} · cached {cfbCacheLabel(propsQ.data)}
                {propsQ.data.capped ? ` · capped at ${CFB_PROPS.maxEvents} priced games per slate` : ""}
                {propsQ.data.stale
                  ? ` · ${propsQ.data.live || "some"} in-play game${propsQ.data.live === 1 ? "" : "s"} show lines as priced at ${cfbPricedAtLabel(propsQ.data)}${propsQ.data.budgeted ? " — refresh for current odds" : ""}`
                  : propsQ.data.budgeted
                    ? " · stored prices — refresh for current odds"
                    : ""}
                {selectedBook === "DraftKings" && propsQ.data.czMissing
                  ? ` · ${propsQ.data.czMissing} game${propsQ.data.czMissing === 1 ? "" : "s"} post player props at other books but no DraftKings line yet — re-checked every ${CFB_PROPS.czMissingRevalidateSec / 60} min inside ${CFB_PROPS.czMissingWindowSec / 3600} h of kickoff`
                  : ""}
                {propsQ.data.noProps ? ` · ${propsQ.data.noProps} game${propsQ.data.noProps === 1 ? "" : "s"} on the slate ha${propsQ.data.noProps === 1 ? "s" : "ve"} no player props posted at the books we price` : ""}
              </span>
            ) : null}
            {scope === "top" && catRows.filter((r) => rowMatches(r, needle)).length > TOP_N && (
              <span>
                {" "}
                · showing the top {TOP_N} of {catRows.filter((r) => rowMatches(r, needle)).length} — switch to All for every pick
              </span>
            )}
          </div>



          <div className="text-[10.5px] leading-relaxed text-faint">
            {quota && (
              <>
                Odds API quota remaining: <span className="num">{quota}</span> ·{" "}
              </>
            )}
            Sides cache up to 4 min per date, player props {propsQ.data ? cfbCacheLabel(propsQ.data) : `${PROPS_CACHE_H} h`}
            {propsQ.data?.live ? " while a game is in play" : ` pre-kick / ${LIVE_CACHE_MIN} min while a priced game is in play`} — ordinary reads can reuse cached quotes; authenticated Generate Board requests fresh prices. Displayed prices follow your selected sportsbook. Locked paper cards retain their recorded prices. Parlays multiply each leg&apos;s own probability
            (legs on different games are treated as independent). Setups that match criteria, not predictions. Informational only, not
            betting advice.
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- TOP EDGES — the featured strip (INSTRUCTION 40, the Caesars "boost card" grammar) ----------
   One card per ranked +EV pick with a selected-book price: the mark, the pick, the big price, the
   grade + EV, and "$10 wins $X" off Caesars' own decimal. A horizontal snap carousel — the
   strip scrolls, the page never does. Every figure is the row's own; nothing is estimated. */

export function TopEdges({ rows, total, games, propRows }: { rows: CfbPickRow[]; total: number; games: Map<string, CfbGame>; propRows: CfbPropsBoard["rows"] | null }) {
  const L = useLeague();
  const desktop = useIsDesktop();
  const featuredCount = desktop ? 10 : FEATURED_N;
  return (
    <Reveal>
      <section aria-label="Top edges" data-testid="cfb-top-edges">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Top edges <span className={`num ml-1 ${L.id === "nfl" ? "text-nfl" : "text-cfb"}`}>{total}</span> <span className="hidden md:inline text-faint">+EV at the selected book</span>
          </h2>
          <span className="text-[10px] text-muted md:hidden">Top 4 · full list below</span>
          {total > featuredCount && <span className="hidden md:inline num text-[10px] text-faint">top {featuredCount} · full list below</span>}
        </div>
        <div className="top-edge-grid">
          {rows.slice(0,featuredCount).map((r, i) => (
            <FeaturedPick key={r.key} r={r} rank={i + 1} games={games} propRows={propRows} />
          ))}
        </div>
      </section>
    </Reveal>
  );
}

function FeaturedPick({ r, rank, games, propRows }: { r: CfbPickRow; rank: number; games: Map<string, CfbGame>; propRows: CfbPropsBoard["rows"] | null }) {
  const L = useLeague();
  const nfl = L.id === "nfl";
  const cz = r.cz!;
  const teamId = r.kind === "side" ? (baseMarketOf(r.market) === "total" ? null : sideTeamId(r, games)) : propTeamId(r, propRows);
  const s = r.grade === "S";
  const splitsFeed = useSplits(L.id);
  const split = sideSplitOf(r, games, splitsFeed);
  return (
    <article
      className={`press card-lift relative w-[78vw] max-w-[320px] rounded-[14px] border px-3 pb-2 pt-2 md:w-[calc(33.333%-8px)] md:max-w-none ${s ? "shine" : ""} ${(r.evCz ?? 0) > 0 ? "ev-glow" : ""}`}
      style={{
        borderColor: nfl ? "color-mix(in srgb, var(--color-nfl) 26%, rgba(255,255,255,0.08))" : "color-mix(in srgb, var(--color-cfb) 26%, rgba(255,255,255,0.08))",
        background: nfl
          ? "linear-gradient(160deg, color-mix(in srgb, var(--color-nfl) 12%, transparent), transparent 55%, color-mix(in srgb, var(--color-pos) 6%, transparent)), color-mix(in srgb, var(--color-surface) 94%, transparent)"
          : "linear-gradient(160deg, color-mix(in srgb, var(--color-cfb) 12%, transparent), transparent 55%, color-mix(in srgb, var(--color-pos) 6%, transparent)), color-mix(in srgb, var(--color-surface) 94%, transparent)",
      }}
      data-testid="cfb-featured-pick" data-pick-market={r.market}
    >
      {/* COMPACT since 2026-09-18 (Josh: "The boxes for the picks on 'Board' and 'Builder' screens are way too big … shrunk by 50% vertically"): the mark + pick on one row, price/EV/grade/$10-wins on the next, no tear */}
      <header className="flex items-center gap-2">
        <Mark games={games} gameId={r.gameId} teamId={teamId} kind={r.kind} size="md" player={r.player} headshot={r.headshot} pos={r.pos} />
        <div className="min-w-0 flex-1">
          <div className="pick-identity-name text-text">{r.label}</div>
          <div className="truncate text-[10px] leading-tight text-faint">
            {r.kind === "prop" && <PosTag pos={r.pos} className="mr-1" />}
            <span className={`pick-market mr-1 rounded-sm px-1 text-[9px] font-bold uppercase tracking-wide ${nfl ? "bg-nfl/15 text-nfl" : "bg-cfb/15 text-cfb"}`}>{MARKET_WORD[r.market] ?? r.market}</span>
            {r.sub}
            <SplitsChip split={split} className="ml-1.5" compact />
          </div>
        </div>
        <span className="num shrink-0 rounded-full border border-line-2 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-bold text-muted" aria-label={`rank ${rank}`}>
          #{rank}
        </span>
      </header>

      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <div className={nfl ? "pick-price hero-price is-nfl num mt-0.5" : "pick-price hero-price is-cfb num mt-0.5"}>{fmtAmerican(cz.price)}</div>
          <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-faint">{bookName(cz.book)}</div>
          {baseMarketOf(r.market) !== "ml" && cz.line != null && r.line != null && Math.abs(cz.line - r.line) > 1e-9 && (
            <div className={`num text-[9.5px] ${nfl ? "text-nfl" : "text-cfb"}`} title="The selected sportsbook line differs from the consensus line">
              at {baseMarketOf(r.market) === "spread" ? fmtLine(cz.line) : cz.line}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {r.evCz != null && <EvBadge ev={r.evCz} />}
          <GradeChip grade={r.grade} basis="EV @ selected book" />
        </div>
      </div>

      <footer className="mt-1 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-1">
        <span className="num text-[10.5px] text-text">
          <span className="text-[9px] uppercase tracking-wide text-faint">${WIN_STAKE} wins</span> <b className="text-pos">{usd(winsOn(cz.dec))}</b>
          {r.fair != null && (
            <span className="num ml-1.5 text-[9.5px] text-muted" title={r.push > 0 ? `${fmtPct(r.fair)} win · ${fmtPct(r.push)} push` : "model probability the pick hits"}>
              {fmtPct(r.fair, 0)} to hit
            </span>
          )}
        </span>
        {r.kelly != null ? <KellyChip stake={r.kelly} /> : <span className="num text-[10px] text-faint">no ¼-Kelly stake</span>}
      </footer>
    </article>
  );
}

/** the consensus bet%/money% for a SIDE pick — the row's own side off the game's card, or null (2026-09-18) */
function sideSplitOf(r: CfbPickRow, games: Map<string, CfbGame>, feed: SplitsFeed | null): SideSplit | null {
  if (r.kind !== "side" || !feed) return null;
  const g = games.get(r.gameId);
  if (!g) return null;
  const row = g.rows.find((x) => x.key === r.key);
  if (!row) return null;
  // the public splits feed carries full-game sides only — a first-half row has no split
  if (isH1Market(row.market)) return null;
  return sideSplit(findGameSplits(feed, g.away, g.home, g.date), row.market, row.side);
}

function sideTeamId(r: CfbPickRow, games: Map<string, CfbGame>): string | null {
  const g = games.get(r.gameId);
  if (!g) return null;
  const row = g.rows.find((x) => x.key === r.key);
  return row?.teamId ?? null;
}

function propTeamId(r: CfbPickRow, propRows: CfbPropsBoard["rows"] | null): string | null {
  if (r.teamId) return r.teamId; // INSTRUCTION 46: the pick row carries its own team now
  if (!propRows) return null;
  const row = propRows.find((x) => x.key === r.key);
  return row?.teamId ?? null;
}

/* ---------- the generated parlays ---------- */

/* INSTRUCTION 42 (2026-09-05): twelve category sets, each up to CFB_PARLAYS.perCategory (50)
   ranked tickets — one pill per key of CFB_PARLAY_CATEGORIES, in the contract's order. The
   single-market sets + COMBOS draw from pregame AND in-game Caesars lines (INSTRUCTION 44);
   MIXED pairs a live leg with pregame legs on one ticket; LIVE is in-play legs only. */
/** INSTRUCTION 43: a single-market set's leg count is its band's (`setBandOf`), so the blurb can never drift from the builder */
const legsOf = (k: CfbParlayCategory) => {
  const b = setBandOf(k);
  return `${b.legs.min}–${b.legs.max}`;
};
/** the band's price range as the American odds the card prints (anytime TD: dec 4–250 → +300 to +24900) */
const priceRangeOf = (k: CfbParlayCategory) => {
  const b = setBandOf(k);
  return `${fmtAmerican(decimalToAmerican(b.minDec))} to ${fmtAmerican(decimalToAmerican(b.maxDec))}`;
};
const PARLAY_CATS: Record<CfbParlayCategory, { label: string; hint?: string; blurb: string; live: boolean }> = {
  ml: { label: "ML", blurb: `Moneyline-only tickets, ${legsOf("ml")} legs on distinct games, at the selected book' pregame and in-game prices.`, live: false },
  spread: { label: "SPREAD", blurb: `Spread-only tickets, ${legsOf("spread")} legs on distinct games, at the selected book' pregame and in-game lines.`, live: false },
  total: { label: "TOTAL", blurb: `Totals-only tickets, ${legsOf("total")} legs on distinct games, at the selected book' pregame and in-game lines.`, live: false },
  ml_1h: { label: "1H ML", blurb: `First-half moneyline tickets, ${legsOf("ml_1h")} legs on distinct games, at the selected book' first-half prices (2026-09-19).`, live: false },
  spread_1h: { label: "1H SPREAD", blurb: `First-half spread tickets, ${legsOf("spread_1h")} legs on distinct games, at the selected book' first-half lines.`, live: false },
  total_1h: { label: "1H TOTAL", blurb: `First-half totals tickets, ${legsOf("total_1h")} legs on distinct games, at the selected book' first-half lines.`, live: false },
  anytime_td: { label: "ANYTIME TD", blurb: `Anytime-touchdown scorer tickets, ${legsOf("anytime_td")} players from distinct games at the selected book' pregame and in-game lines, priced ${priceRangeOf("anytime_td")}.`, live: false },
  pass_tds: { label: "PASS TDS", blurb: `Passing-touchdown tickets, ${legsOf("pass_tds")} quarterbacks from distinct games, at the selected book' pregame and in-game lines.`, live: false },
  pass_yds: { label: "PASS YDS", blurb: `Passing-yards tickets, ${legsOf("pass_yds")} quarterbacks from distinct games, at the selected book' pregame and in-game lines.`, live: false },
  receptions: { label: "Receptions O/U", blurb: `Receptions tickets, ${legsOf("receptions")} pass-catchers from distinct games, at the selected book' pregame and in-game lines.`, live: false },
  rush_yds: { label: "Rush YDs O/U", blurb: `Rushing-yards tickets, ${legsOf("rush_yds")} rushers from distinct games, at the selected book' pregame and in-game lines.`, live: false },
  rec_yds: { label: "Rec YDs O/U", blurb: `Receiving-yards tickets, ${legsOf("rec_yds")} pass-catchers from distinct games, at the selected book' pregame and in-game lines.`, live: false },
  receptions_alt: { label: "Receptions X+", blurb: "Posted alternate reception thresholds, priced separately at each rung.", live: false },
  pass_tds_alt: { label: "Pass TDs X+", blurb: "Posted alternate passing touchdown thresholds, priced separately at each rung.", live: false },
  rush_yds_alt: { label: "Rush YDs X+", blurb: "Posted alternate rushing yards", live: false },
  rec_yds_alt: { label: "Rec YDs X+", blurb: "Posted alternate receiving yards", live: false },
  first_td: { label: "First TD", blurb: "Pregame first touchdown scorer, using posted prices and market probability estimates.", live: false },
  tds_over: { label: "2+ TDs / TD ladders", blurb: "Two or more scoring touchdowns and higher posted thresholds; passing TDs excluded.", live: false },
  combo: { label: "COMBOS", blurb: "Sides + props on one ticket — at least one side and one player prop, 3–6 legs, at the selected book' pregame and in-game lines.", live: false },
  mixed: { label: "MIXED", hint: "live+pregame", blurb: "Cross-game tickets pairing a game in progress (in-play price) with games still to kick off.", live: true },
  live: { label: "LIVE", blurb: "In-game tickets from games in progress only, at the feed's live selected-book prices.", live: true },
};
const PREGAME_CATS = CFB_PARLAY_CATEGORIES.filter((k) => !PARLAY_CATS[k].live);
const TIERS: [string, string][] = [
  ["all", "ALL"],
  ["SAFER", "SAFER"],
  ["LONGSHOT", "LONGSHOTS"],
  ["MIX", "MIXED"],
];
const TYPES: Record<string, string> = { SIDES: "SIDES ONLY", PROPS: "PROPS ONLY", MIXED: "SIDES + PROPS" };
/** every ticket a category set can hold is shown — CFB_PARLAYS.perCategory (50) per INSTRUCTION 42 */
const SHOW_CAP = 50;
/** phones mount this many tickets first, then PHONE_CHUNK more per "Show more" tap (review fix: 100 eager articles was the hottest surface on the page) */
const PHONE_CHUNK = 12;
/** the S-grade sheen animates on the top ranks only — fifty infinite sweeps on one screen is a compositor tax, not a signal */
const SHINE_TOP = 3;

/** ≥768px (Tailwind `md`), false until the effect runs — phones first, so the carousel is the server-rendered layout */
function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 768px)");
    const sync = () => setDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return desktop;
}

/** a leg priced while its game was in play (MIXED tickets — the rest of the slip is pregame) */
function LiveLegTag() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-live/50 bg-live/10 px-1.5 py-px text-[8px] font-bold uppercase tracking-[0.14em] text-live" data-testid="cfb-live-leg">
      <span className="pulse-dot h-1 w-1 rounded-full bg-live" aria-hidden /> live
    </span>
  );
}

/** INSTRUCTION 44: a single-market / combo ticket carrying `n` legs priced while their game was in play —
    worn in the header chip row (OpenTag's size, the live tone with LiveTag's pulse dot); the whole-ticket LIVE pill stays the LIVE set's */
function InGameTag({ n }: { n: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-live/50 bg-live/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-live"
      title={`${n} of this ticket's legs ${n === 1 ? "is" : "are"} priced in play — graded on EV at the selected book like any leg, no paper stake on a live line`}
      data-testid="cfb-parlay-ingame"
    >
      <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-live" aria-hidden /> {n} in-game
    </span>
  );
}

/** INSTRUCTION 43: a ticket built past the −3 leg gate (some leg sits in (setFloorEvPct, minLegEvPct)) — worn beside the tier chip, never hidden */
function OpenTag() {
  const L = useLeague();
  const { parlays: CFB_PARLAYS } = L;
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full border border-line-2 bg-white/[0.04] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-muted"
      title={`At least one leg sits below the ${CFB_PARLAYS.minLegEvPct}% EV gate (down to ${CFB_PARLAYS.setFloorEvPct}%) — the set could not reach ${CFB_PARLAYS.perCategory} tickets on gated legs alone`}
      data-testid="cfb-parlay-open"
    >
      edge −
    </span>
  );
}

function TierTag({ tier }: { tier: CfbParlay["tier"] }) {
  const L = useLeague();
  const mix = L.id === "nfl" ? "border-nfl/50 bg-nfl/10 text-nfl" : "border-cfb/50 bg-cfb/10 text-cfb";
  const cls = tier === "SAFER" ? "border-pos/50 bg-pos/10 text-pos" : tier === "LONGSHOT" ? "border-gold/50 bg-gold/10 text-gold" : mix;
  return <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] ${cls}`}>{tier}</span>;
}

export function CfbParlaysSection({ picks, games, propsPending, liveGames }: { picks: CfbPicks; games: Map<string, CfbGame>; propsPending: boolean; liveGames: number }) {
  /* the league's parlay table under the pinned CFB name (NFL_PARLAYS under the NFL provider — perCategory 25 there) */
  const L = useLeague();
  const { parlays: CFB_PARLAYS } = L;
  /** the user's tap, else the first non-empty pregame category (falls back to ML) — so the strip never opens on an empty set while another has tickets */
  const [discovery,setDiscovery]=useSessionState<DiscoveryFilter>("cfb/CfbPicksBoard:discovery:2", {timing:["pregame","live"],markets:defaultMarkets(ALL_MARKETS,[L.id]),strategies:STRATEGIES.map(s=>s.key),sports:[L.id],timeWindow:[0,24]});
  const [picked, setPicked] = useSessionState<CfbParlayCategory | null>("cfb/CfbPicksBoard:picked", null);
  const [filter, setFilter] = useSessionState("cfb/CfbPicksBoard:filter", "all");
  /** tickets mounted in the phone carousel (grows by PHONE_CHUNK per tap, resets with the category / filter) */
  const [phoneShown, setPhoneShown] = useSessionState("cfb/CfbPicksBoard:phoneShown", PHONE_CHUNK);
  const desktop = useIsDesktop();
  const sets = picks.sets;
  const cat: CfbParlayCategory = picked ?? PREGAME_CATS.find((k) => (sets[k]?.length ?? 0) > 0) ?? "ml";
  const all: CfbParlay[] = picked ? sets[cat] ?? [] : [...new Map(Object.values(sets).flat().map(t=>[t.id,t])).values()];
  const meta = PARLAY_CATS[cat];

  const filters = useMemo(() => {
    const types = Array.from(new Set(all.map((t) => t.type).filter((t) => t in TYPES)));
    return TIERS.concat(types.map((t) => [t, TYPES[t]] as [string, string]));
  }, [all]);
  const match = (t: CfbParlay, f: string) => (f === "all" ? true : f === "SAFER" || f === "LONGSHOT" || f === "MIX" ? t.tier === f : t.type === f);
  const active = filters.some(([k]) => k === filter) ? filter : "all";
  const legRanks=marketRanksBy(all.flatMap(t=>t.legs),l=>l.market,l=>l.player??l.label,l=>l.prob);
  const shown = all.filter((t) => match(t, active) && ticketMatches(t.legs.map(l=>({chanceRank:legRanks.get(l),market:l.market,prob:l.prob*100,ev:(l.prob*l.dec-1)*100,am:l.cz,start:games.get(l.gameId)?.start,started:l.live,sport:L.id,game:l.gameId})),discovery));
  const playerExposure = new Map<string, { name: string; count: number }>();
  for (const ticket of shown) for (const name of new Set(ticket.legs.map((l) => l.player).filter((p): p is string => !!p))) {
    const key = name.trim().toLowerCase();
    playerExposure.set(key, { name, count: (playerExposure.get(key)?.count ?? 0) + 1 });
  }
  const mostRepeated = [...playerExposure.values()].sort((a, b) => b.count - a.count)[0];
  /** INSTRUCTION 43: tickets in this set built past the −3 leg gate (single-market sets only; the builder ranks them last) */
  const openN = all.filter((t) => !t.gated).length;

  const empty =
    cat === "live"
      ? liveGames === 0
        ? { title: "No games in progress right now", body: "In-game tickets appear once a kickoff goes live and the feed carries in-play selected-book prices." }
        : { title: "No live tickets yet", body: `Two in-play legs on different games each need a selected-book price and grade D or better (EV ≥ ${CFB_PARLAYS.minLegEvPct}%).` }
      : cat === "mixed"
        ? liveGames === 0
          ? { title: "No games in progress right now", body: "Mixed tickets need a live game beside the upcoming ones — they appear the moment a kickoff goes live." }
          : { title: "No mixed tickets yet", body: `A live leg and an upcoming leg each need a selected-book price and grade D or better (EV ≥ ${CFB_PARLAYS.minLegEvPct}%).` }
        : propsPending && !SIDE_CAT.has(cat)
          ? { title: "Building parlays…", body: `${meta.label} tickets fill in as player props finish pricing at the selected book.` }
          : { title: `No ${meta.label} parlays yet`, body: `Not enough qualifying legs — a leg needs a selected-book price (pregame or in play) and grade D or better (EV ≥ ${CFB_PARLAYS.minLegEvPct}%), and no two legs may share a game.${cat === "combo" ? "" : ` When fewer than ${CFB_PARLAYS.perCategory} tickets clear that gate, the set extends to selected-book-priced legs down to EV ≥ ${CFB_PARLAYS.setFloorEvPct}% (tagged EDGE −); none reached even that here.`}` };

  return (
    <Reveal>
      <div className="mt-5" data-testid="cfb-parlays">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          Generated parlays — the desk&apos;s ticket sets at the selected book <span className="num ml-1 text-gold">{CFB_PARLAY_CATEGORIES.reduce((n, k) => n + (sets[k]?.length ?? 0), 0)}</span>
        </h2>

        {/* the picked set survives every Customize change that leaves Markets alone (2026-09-28, review: LIVE, MIXED and COMBOS
            fell back to All sets on an odds tweak) — the other controls spread the value, so the markets array is the same
            one; a Markets or Sports change keeps the set only when the markets are exactly that set's own market */}
        <DiscoveryFilters timeBounds={slateTimeBounds([...games.values()].map(g=>g.start))} extraControls={<><div className="mb-2 max-w-md" data-testid="cfb-parlay-cats">
          <MultiSelect single label="Parlay category" value={[picked??"all"]} options={[{key:"all",label:"All sets"},...CFB_PARLAY_CATEGORIES.map(k=>({key:k,label:`${PARLAY_CATS[k].label} · ${sets[k]?.length??0}`}))]} onChange={v=>{setPicked(v[0]==="all"?null:v[0] as CfbParlayCategory);setDiscovery(d=>({...d,markets:ALL_MARKETS.some(m=>m.key===v[0])?[v[0]]:defaultMarkets(ALL_MARKETS,d.sports)}));setFilter("all");setPhoneShown(PHONE_CHUNK);}}/>
        </div><div className="mb-3 max-w-md">
              <MultiSelect single label="Ticket tier" value={[active]} options={filters.map(([k,label])=>({key:k,label:`${label} · ${all.filter(t=>match(t,k)).length}`}))} onChange={v=>{setFilter(v[0]);setPhoneShown(PHONE_CHUNK);}}/>
            </div></>} parlayTypes value={discovery} onChange={v=>{setDiscovery(v);if(v.markets!==discovery.markets&&!(picked&&v.markets.length===1&&v.markets[0]===picked))setPicked(null);setFilter("all");setPhoneShown(PHONE_CHUNK);}} markets={ALL_MARKETS}/>
        {discovery.sports.some(s=>s!==L.id)&&<CrossBoardResults date={[...games.values()][0]?.date??""} filter={discovery}/>}
        {all.length === 0 ? (
          <Panel>
            <EmptyState title={empty.title} body={empty.body} />
          </Panel>
        ) : (
          <>


            {/* phones: one snap carousel of compact tickets (the Caesars "boost" strip); ≥768px: the full slips in a grid.
                Only the active layout mounts (review fix) — the display classes stay for the first paint before the effect runs. */}
            {!desktop && (
              <div className="grid gap-2 md:hidden" data-testid="cfb-parlay-carousel">
                {shown.slice(0, Math.min(phoneShown, SHOW_CAP)).map((t, i) => (
                  <CfbParlayCard key={t.id} t={t} games={games} rank={i + 1} />
                ))}
                {phoneShown < Math.min(shown.length, SHOW_CAP) && (
                  <button
                    type="button"
                    className="press flex min-h-[40px] w-[52vw] max-w-[220px] shrink-0 items-center justify-center rounded-[18px] border border-line-2 bg-white/[0.04] px-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted"
                    onClick={() => setPhoneShown((n) => Math.min(SHOW_CAP, n + PHONE_CHUNK))}
                    data-testid="cfb-parlay-more"
                  >
                    Show {Math.min(PHONE_CHUNK, Math.min(shown.length, SHOW_CAP) - phoneShown)} more
                  </button>
                )}
              </div>
            )}
            {desktop && (
              <div className="hidden gap-2 md:grid md:grid-cols-2 xl:grid-cols-3">
                {shown.slice(0, SHOW_CAP).map((t, i) => (
                  <CfbParlayCard key={t.id} t={t} games={games} rank={i + 1} />
                ))}
              </div>
            )}
            <div className="mt-2 text-[11px] text-faint num">
              {shown.length} {meta.label} ticket{shown.length === 1 ? "" : "s"}
              {active !== "all" ? ` · ${filters.find(([k]) => k === active)?.[1] ?? active}` : ""}
              {shown.length > SHOW_CAP ? ` · showing the first ${SHOW_CAP} — narrow with the filters above` : ""}
            </div>
            {shown.length === 0 && (
              <Panel>
                <EmptyState title="No parlays match this filter" />
              </Panel>
            )}
          </>
        )}
      </div>
    </Reveal>
  );
}

/** A reference stake for the payout line — the desk's fun-money unit, not a stake this page places. */
const REF_STAKE = 25;

/**
 * The phone ticket (INSTRUCTION 40): the tier badge, the leg count, the +price as the hero,
 * "$25 pays $Y", % to hit, EV and grade — a compact snap card in the parlay carousel. Legs
 * are listed underneath so a tap never has to leave the strip to see what is in it.
 */
export function CfbParlayFeature({ t, rank, live }: { t: CfbParlay; rank: number; live: boolean }) {
  const nfl = useLeague().id === "nfl";
  const grade = gradeFromEv(t.ev);
  const pct = t.prob * 100;
  const oneIn = pct > 0 ? Math.round(100 / pct) : null;
  const pays = payout(REF_STAKE, t.dec);
  return (
    <article
      className={`press relative w-[82vw] max-w-[340px] rounded-[18px] border px-4 pb-3.5 pt-3.5 ${grade === "S" && rank <= SHINE_TOP ? "shine" : ""} ${t.ev > 0 ? "ev-glow" : ""}`}
      style={{
        borderColor: "color-mix(in srgb, var(--color-gold) 30%, rgba(255,255,255,0.08))",
        background: nfl
          ? "linear-gradient(160deg, color-mix(in srgb, var(--color-gold) 12%, transparent), color-mix(in srgb, var(--color-nfl) 6%, transparent) 60%, transparent), color-mix(in srgb, var(--color-surface) 94%, transparent)"
          : "linear-gradient(160deg, color-mix(in srgb, var(--color-gold) 12%, transparent), color-mix(in srgb, var(--color-cfb) 6%, transparent) 60%, transparent), color-mix(in srgb, var(--color-surface) 94%, transparent)",
      }}
      data-testid="cfb-parlay-feature" data-pick-market={t.legs[0]?.market}
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <TierTag tier={t.tier} />
          <span className="rounded-full border border-line-2 bg-white/[0.04] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-muted">{TYPES[t.type] ?? t.type}</span>
          {!t.gated && <OpenTag />}
          {t.liveLegs > 0 && !live && t.category !== "mixed" && <InGameTag n={t.liveLegs} />}
          {live && (
            <span className="inline-flex items-center gap-1 rounded-full border border-live/50 bg-live/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-live">
              <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-live" aria-hidden /> live
            </span>
          )}
        </div>
        <span className="num shrink-0 text-[9px] font-bold text-faint">#{rank}</span>
      </header>

      <div className="mt-2.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-bold text-text">{t.name}</div>
          <div className="num mt-0.5 text-[10.5px] text-faint">
            {t.legs.length} legs · {t.dec.toFixed(2)}× at the selected book
          </div>
          <div className="hero-price is-gold num mt-2">{fmtAmerican(t.am)}</div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5">
            <EvBadge ev={t.ev} />
            <GradeChip grade={grade} basis="EV at the selected book" />
          </div>
          <span className="num text-[10.5px] text-muted" title={oneIn ? `≈ 1 in ${oneIn}` : undefined}>
            {pct.toFixed(1)}% to hit
          </span>
          <span className="num text-[11px] text-text">
            <span className="text-[9.5px] uppercase tracking-wide text-faint">${REF_STAKE} pays</span> <b className="text-gold">{usd(pays)}</b>
          </span>
        </div>
      </div>

      <div className="ticket-tear my-3" aria-hidden />

      <ul className="space-y-1">
        {t.legs.map((leg: CfbParlayLeg) => (
          <li key={leg.rowKey} className="flex items-center gap-2 text-[11px]">
            <span className="pick-identity-copy min-w-0 flex-1 text-text"><LabelWithPos label={leg.label} player={leg.player} pos={leg.pos} /></span>
            {leg.live && !live && <LiveLegTag />}
            <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-faint">{MARKET_WORD[leg.market] ?? leg.market}</span>
            <span className="num shrink-0 font-semibold text-gold">{fmtAmerican(leg.cz)}</span>
          </li>
        ))}
      </ul>
      {t.note && <div className="mt-2 text-[10.5px] leading-relaxed text-faint">{t.note}</div>}
    </article>
  );
}

/**
 * The parlay slip — CfbTicketCard's layout (tier / type chips, name, one line per leg with the
 * mark · label · market · selected-book price, the tear line, then the money) on a SELF-TINTED
 * surface: no blur filter per card (the iOS freeze rule), the glow on a wrapper.
 */
export function CfbParlayCard({ t, games, rank }: { t: CfbParlay; games: Map<string, CfbGame>; rank?: number }) {
  const nfl = useLeague().id === "nfl";
  const grade = gradeFromEv(t.ev);
  const pct = t.prob * 100;
  const oneIn = pct > 0 ? Math.round(100 / pct) : null;
  const pays = payout(REF_STAKE, t.dec);
  return (
    <div className={`rounded-[16px] ${t.ev > 0 ? "ev-glow" : ""}`} data-testid="cfb-parlay" data-pick-market={t.legs[0]?.market}>
      <article
        className={`relative rounded-[16px] border px-4 pb-3 pt-3 ${grade === "S" && (rank ?? 1) <= SHINE_TOP ? "shine" : ""}`}
        style={{
          borderColor: nfl ? "color-mix(in srgb, var(--color-nfl) 22%, rgba(255,255,255,0.07))" : "color-mix(in srgb, var(--color-cfb) 22%, rgba(255,255,255,0.07))",
          background: nfl
            ? "linear-gradient(160deg, color-mix(in srgb, var(--color-nfl) 10%, transparent), color-mix(in srgb, var(--color-acc-green) 5%, transparent) 60%, color-mix(in srgb, var(--color-nfl) 7%, transparent)), color-mix(in srgb, var(--color-surface) 92%, transparent)"
            : "linear-gradient(160deg, color-mix(in srgb, var(--color-cfb) 10%, transparent), color-mix(in srgb, var(--color-acc-green) 5%, transparent) 60%, color-mix(in srgb, var(--color-cfb) 7%, transparent)), color-mix(in srgb, var(--color-surface) 92%, transparent)",
        }}
      >
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <TierTag tier={t.tier} />
              <span className="rounded-full border border-line-2 bg-white/[0.04] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-muted">{TYPES[t.type] ?? t.type}</span>
              {!t.gated && <OpenTag />}
              {t.liveLegs > 0 && t.category !== "live" && t.category !== "mixed" && <InGameTag n={t.liveLegs} />}
            </div>
            <div className="mt-1.5 truncate text-[13px] font-bold text-text">{t.name}</div>
            <div className="num mt-0.5 text-[10.5px] text-faint">
              {t.dec.toFixed(2)}× · {t.legs.length} legs at the selected book
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="num rounded-full border border-gold/50 bg-gold/10 px-2.5 py-0.5 text-[12px] font-bold text-gold">{fmtAmerican(t.am)}</span>
            {rank != null && (
              <span className="num text-[9px] font-bold text-faint" aria-label={`rank ${rank}`}>
                #{rank}
              </span>
            )}
          </div>
        </header>

        <ul className="mt-3 space-y-1.5">
          {t.legs.map((leg: CfbParlayLeg) => (
            <li key={leg.rowKey}><div className="flex items-center gap-2 text-[11.5px]">
              <Mark games={games} gameId={leg.gameId} teamId={leg.kind === "side" && baseMarketOf(leg.market) === "total" ? null : leg.teamId} kind={leg.kind} size="xs" player={leg.player} headshot={leg.headshot} pos={leg.pos} />
              <span className="pick-identity-copy min-w-0 flex-1 text-text"><LabelWithPos label={leg.label} player={leg.player} pos={leg.pos} /></span>
              {leg.live && t.category !== "live" && <LiveLegTag />}
              <span className="shrink-0 text-[9.5px] font-semibold uppercase tracking-wide text-faint">{MARKET_WORD[leg.market] ?? leg.market}</span>
              <span className="num shrink-0 text-[10px] text-muted">{fmtPct(leg.prob, 0)}</span>
              <span className="num shrink-0 font-semibold text-gold">{fmtAmerican(leg.cz)}</span>
            </div>{games.get(leg.gameId)&&<div className="ml-7 text-[9px] text-muted">{games.get(leg.gameId)!.away.abbr} @ {games.get(leg.gameId)!.home.abbr} · {gameTimeLabel(games.get(leg.gameId)!.start)}<PickContext pick={{sport:nfl?"nfl":"cfb",game:leg.gameId,player:leg.player??undefined,market:leg.market,line:/^[0-9]+(?:\.[0-9]+)?$/.test(leg.rowKey.split("|").at(-1)??"")?Number(leg.rowKey.split("|").at(-1)):null,side:leg.rowKey.includes("|under|")?"u":"o",start:games.get(leg.gameId)!.start}}/></div>}</li>
          ))}
        </ul>

        <div className="ticket-tear my-3" aria-hidden />

        <footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <span className="num text-[10.5px] text-muted">
            <span className="uppercase tracking-wide text-faint">${REF_STAKE} pays</span> {usd(pays)}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <span className="num text-[10.5px] text-muted" title={oneIn ? `≈ 1 in ${oneIn}` : undefined}>
              {pct.toFixed(1)}% to hit
            </span>
            <EvBadge ev={t.ev} />
            <GradeChip grade={grade} basis="EV at the selected book" />
          </div>
        </footer>
        {t.note && <div className="mt-2 text-[10.5px] leading-relaxed text-faint">{t.note}</div>}
      </article>
    </div>
  );
}
