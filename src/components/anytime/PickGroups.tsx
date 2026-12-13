import type { ReactNode } from "react";
import { groupPicks, type CardPick } from "@/lib/anytime/card";

/**
 * The Ledger's fold (see groupPicks): a team with one pick that day is drawn exactly as before; a team with two or
 * more is one closed row (logo, team, how many, dollars staked) that opens to every pick. Native <details>, so it
 * works without script and every pick is still in the page.
 */
export function PickGroups({ picks, className, renderPick, renderMark }: { picks: readonly CardPick[]; className: string; renderPick: (p: CardPick) => ReactNode; renderMark: (p: CardPick) => ReactNode }) {
  return (
    <ul className={className}>
      {groupPicks(picks).map((g) =>
        g.picks.length === 1 ? (
          renderPick(g.picks[0])
        ) : (
          <li key={g.key} data-engine-group={g.picks.length} className="rounded-[14px] border border-white/[0.09] bg-surface-2">
            <details className="group">
              <summary className="flex min-h-[68px] cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
                <span className="flex w-[52px] shrink-0 justify-center">{renderMark(g.picks[0])}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-bold leading-tight text-text">{g.name}</span>
                  <span className="mt-1 block text-[11.5px] font-semibold leading-snug text-muted">{g.event}</span>
                  <span className="block text-[11.5px] leading-snug text-faint tabular-nums">{g.kickoff} PT</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[15px] font-black leading-none text-text tabular-nums" data-engine-group-count>{g.picks.length} bets</span>
                  <span className="mt-1 block text-[11px] font-semibold text-muted tabular-nums">{g.staked} staked</span>
                </span>
                <svg aria-hidden viewBox="0 0 16 16" width="16" height="16" className="shrink-0 text-muted transition-transform group-open:rotate-180" data-engine-group-arrow>
                  <path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </summary>
              <ul className="grid gap-2 px-2 pb-2">{g.picks.map((p) => renderPick(p))}</ul>
            </details>
          </li>
        ),
      )}
    </ul>
  );
}
