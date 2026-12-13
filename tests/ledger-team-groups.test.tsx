import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { groupPicks, type CardPick } from "@/lib/anytime/card";
import { PickGroups } from "@/components/anytime/PickGroups";

(globalThis as { React?: typeof React }).React = React;

/* 2026-12-13, Josh: nine Dolphins bets tomorrow sit under one Dolphins dropdown that starts closed */
const pick = (id: string, o: Partial<CardPick>): CardPick => ({
  id, ts: "2026-12-12T10:00:00Z", status: "open", selection: "Dolphins -3", event: "Dolphins @ Jets", gameDate: "2026-12-14", kickoff: "10:00 AM", commence: "2026-12-14T18:00:00Z",
  side: "away", market: "spread", gameId: "g1", home: "New York Jets", away: "Miami Dolphins", bookName: "DraftKings", price: "-110", stakeDollars: 100, bet: "$100", toWin: "$90.91", result: null, resultDollars: null,
  ...o,
} as CardPick);

describe("Ledger: one row per team per day", () => {
  const nine = Array.from({ length: 9 }, (_, k) => pick(`d${k}`, { stakeDollars: 100 + k }));
  const day = [nine[0], pick("b1", { gameId: "g2", event: "Broncos @ Chiefs", side: "home", home: "Kansas City Chiefs", away: "Denver Broncos" }), ...nine.slice(1), pick("t1", { side: "over", market: "total" }), pick("t2", { side: "under", market: "total" }), pick("j1", { side: "home" })];

  it("folds a team's picks into one group and keeps the day's order", () => {
    const g = groupPicks(day);
    expect(g.map((x) => [x.name, x.picks.length])).toEqual([["Miami Dolphins", 9], ["Kansas City Chiefs", 1], ["Dolphins @ Jets total", 2], ["New York Jets", 1]]);
    expect(g[0].stakeDollars).toBe(nine.reduce((t, p) => t + p.stakeDollars, 0));
    expect(g[0].staked).toBe("$936");
    expect(g.flatMap((x) => x.picks)).toHaveLength(day.length);
  });

  it("never joins the same team across two game days or two games", () => {
    const g = groupPicks([nine[0], pick("x", { gameDate: "2026-12-21", gameId: "g9" }), pick("y", { gameId: null, event: "Dolphins @ Bills" })]);
    expect(g).toHaveLength(3);
  });

  it("draws a closed dropdown for a group and a plain card for a single pick, losing no pick", () => {
    const out = renderToStaticMarkup(React.createElement(PickGroups, { picks: day, className: "x", renderPick: (p: CardPick) => React.createElement("li", { key: p.id, "data-p": p.id }), renderMark: (p: CardPick) => React.createElement("i", { "data-m": p.id }) }));
    expect((out.match(/data-engine-group="/g) ?? []).length).toBe(2);
    expect(out).toContain('data-engine-group="9"');
    expect(out).not.toContain("<details open");
    expect((out.match(/data-p="/g) ?? []).length).toBe(day.length);
    expect(out).toContain("9 bets");
    expect(out).toContain("$936 staked");
    expect(out).toContain('data-m="d0"');
  });
});
