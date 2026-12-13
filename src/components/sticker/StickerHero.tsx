import type { ReactNode } from "react";

/**
 * STICKER HERO (2026-12-12) — the top of a page in the sticker look: a tilted black eyebrow, one stroked
 * headline that states the page's own numbers, up to three tiles, and an optional marquee strip.
 *
 * Every word and number is passed in by the page from data it already holds; nothing here is invented and
 * nothing is formatted here. The whole block is `sk-only`: it does not exist in the classic look, where the
 * page's own PageHeader title shows instead (in the sticker look that title is hidden while a hero is up).
 */
export type HeroTile = { value: ReactNode; label: ReactNode };

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
/** "Six" for 6, "13" for 13 — a headline reads better with small counts spelled out */
export function countWord(n: number): string {
  return Number.isInteger(n) && n >= 0 && n < WORDS.length ? WORDS[n] : String(n);
}
/** "game" / "games" */
export function plural(n: number, one: string, many: string = `${one}s`): string {
  return n === 1 ? one : many;
}

export function StickerHero({
  eyebrow,
  headline,
  tiles,
  marquee,
  className = "",
}: {
  eyebrow?: ReactNode;
  headline: ReactNode;
  tiles?: readonly HeroTile[];
  /** phrases for the sliding strip; rendered twice so the loop is seamless */
  marquee?: readonly string[];
  className?: string;
}) {
  const strip = marquee?.filter(Boolean) ?? [];
  return (
    <div className={`sk-only sk-hero ${className}`} data-sticker-hero>
      {eyebrow != null && <p className="sk-eyebrow">{eyebrow}</p>}
      <p className="sk-headline">{headline}</p>
      {tiles && tiles.length > 0 && (
        <div className="sk-tiles" style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}>
          {tiles.map((t, i) => (
            <div key={i}>
              <b>{t.value}</b>
              <span>{t.label}</span>
            </div>
          ))}
        </div>
      )}
      {strip.length > 0 && <StickerMarquee items={strip} />}
    </div>
  );
}

export function StickerMarquee({ items }: { items: readonly string[] }) {
  const run = items.map((s) => `${s} · `).join("");
  return (
    <div className="sk-only sk-marquee" aria-hidden="true">
      <div>
        <span>{run}</span>
        <span>{run}</span>
        <span>{run}</span>
        <span>{run}</span>
      </div>
    </div>
  );
}
