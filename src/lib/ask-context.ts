import { useEffect, useRef } from "react";

/**
 * WHAT IS ON THE PAGE, FOR ASK CLAUDE (2026-12-13, Josh: "This chat has to be able to know exactly what is on the
 * page at all times when a question is asked"). Two sources, both read at the moment of the question:
 *   - pageText: every word in the page, including folded sections that are in the page but closed;
 *   - page data a component registers here (the Builder's full list of picks that fit), which may not be drawn at all.
 * Device only; nothing here fetches.
 */
const sources = new Map<string, () => string>();

export function useAskContext(key: string, read: () => string): void {
  const now = useRef(read);
  now.current = read;
  useEffect(() => {
    sources.set(key, () => now.current());
    return () => { sources.delete(key); };
  }, [key]);
}

export function askContextText(): string {
  const out: string[] = [];
  for (const [key, read] of sources) {
    try {
      const t = read().trim();
      if (t) out.push(`## ${key}\n${t}`);
    } catch { /* a source that throws adds nothing */ }
  }
  return out.join("\n\n");
}

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "svg", "TEMPLATE"]);
const INLINE = new Set(["SPAN", "B", "I", "EM", "STRONG", "A", "SMALL", "SUB", "SUP", "ABBR", "CODE", "LABEL"]);

/** every word under root, one line per block, closed folds included; the chat box itself and decorative marks left out */
export function pageText(root: Element | null): string {
  if (!root) return "";
  const lines: string[] = [];
  let cur = "";
  const flush = () => { const t = cur.replace(/\s+/g, " ").trim(); if (t) lines.push(t); cur = ""; };
  const walk = (n: Node) => {
    if (n.nodeType === 3) { cur += n.nodeValue ?? ""; return; }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    if (SKIP.has(el.tagName) || el.getAttribute("aria-hidden") === "true" || el.hasAttribute("data-ask-chat-layer") || el.hasAttribute("data-ask-chat-button")) return;
    const block = !INLINE.has(el.tagName);
    if (block) flush(); else cur += " ";
    if (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") {
      const v = el.tagName === "SELECT" ? (el as HTMLSelectElement).selectedOptions[0]?.text : (el as HTMLInputElement).value;
      const name = el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? "";
      if (v && (el as HTMLInputElement).type !== "password") cur += `${name ? name + ": " : ""}${v}`;
      flush();
      return;
    }
    for (const c of Array.from(el.childNodes)) walk(c);
    if (block) flush(); else cur += " ";
  };
  walk(root);
  flush();
  return lines.join("\n");
}
