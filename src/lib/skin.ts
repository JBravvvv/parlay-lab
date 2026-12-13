/**
 * THE LOOK SWITCH (2026-12-12).
 *
 * "sticker" = the Swing Lab look (app/skin-sticker.css): a colour field per page, cream cards, ink outlines.
 * "classic" = the cerulean-on-graphite desk exactly as it shipped before 2026-12-12 (app/globals.css alone).
 *
 * DEFAULT_SKIN is what every device gets. One device can override it from Settings → Look; that choice lives in
 * localStorage under SKIN_KEY and is applied before first paint by the inline script in app/layout.tsx.
 * To put the whole app back on the old look for everyone, change DEFAULT_SKIN to "classic" — nothing else.
 * Full instructions: docs/ui/RESTORE-CLASSIC-UI.md
 */
export type Skin = "sticker" | "classic";
export const DEFAULT_SKIN: Skin = "sticker";
export const SKIN_KEY = "pl_skin";
/** the class on <html> that turns the sticker stylesheet on */
export const SKIN_CLASS = "sk";

export function readSkin(): Skin {
  if (typeof window === "undefined") return DEFAULT_SKIN;
  try {
    const v = window.localStorage.getItem(SKIN_KEY);
    return v === "classic" || v === "sticker" ? v : DEFAULT_SKIN;
  } catch {
    return DEFAULT_SKIN;
  }
}

export function applySkin(skin: Skin): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle(SKIN_CLASS, skin === "sticker");
}

export function setSkin(skin: Skin): void {
  try {
    window.localStorage.setItem(SKIN_KEY, skin);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  applySkin(skin);
}

/** runs in <head> before paint so a device that chose the other look never flashes the default */
export const SKIN_BOOT = `(function(){try{var v=localStorage.getItem(${JSON.stringify(SKIN_KEY)});var d=document.documentElement;if(v==="classic")d.classList.remove(${JSON.stringify(SKIN_CLASS)});else if(v==="sticker")d.classList.add(${JSON.stringify(SKIN_CLASS)});}catch(e){}})();`;
