# Restore the classic Parlay Lab look — full instructions

Written 2026-12-12. This file stands on its own: a person or an AI model with no other context, on any
computer or account, can use it to put Parlay Lab's screens back **exactly** as they were before the
"sticker" redesign, whether the app has been edited since or is being rebuilt from nothing.

Plain-language summary: the new colourful look is a **layer on top of** the old look. The old look was never
deleted. There are three ways back, from a ten-second switch to a full removal. Use the smallest one that
does the job.

| | What it does | Who it affects | Time |
|---|---|---|---|
| **Level 1** | Flip the switch in the app | one phone or browser | 10 seconds |
| **Level 2** | Change one word in one file | everybody | 2 minutes + a deploy |
| **Level 3** | Remove the redesign's code completely | everybody | 15 minutes + a deploy |
| **Level 4** | Rebuild from nothing (repo lost or unusable) | everybody | uses the copies in this folder |

Nothing here touches picks, ledgers, prices, the engine, schedules, or any stored data. It is display only.

---

## Facts you need

- Repository: `https://github.com/JBravvvv/parlay-lab.git`
- Production branch: `frontend-rebuild` (Vercel builds it; live at `https://parlay-lab-six.vercel.app`)
- **Restore point (the classic look, exactly):** git tag `ui-classic-2026-12-12` → commit `c3e658671c7ca561c361a37346bda39818a56f66`
- The classic look is: cerulean `#3ab0e8` on graphite, "PARLAY // LAB" wordmark, glass panels, llama video
  backdrop, Geist + JetBrains Mono type. Its whole theme is `app/globals.css`, which the redesign did **not**
  change (the copy in this folder is there only for Level 4).
- The sticker look is: one flat colour per tab with diagonal stripes, cream `#EFE6CF` cards with thick black
  outlines and hard shadows, Bowlby One + Bricolage Grotesque type, a football-in-sunglasses mascot.

### How the layer works (so you know what you are switching off)

- `app/skin-sticker.css` holds every sticker rule. **Every rule in it starts with `html.sk`**, so it does
  nothing unless the `<html>` tag has the class `sk`. (One exception: `.sk-only { display: none }`, which
  keeps sticker-only pieces hidden in the classic look.)
- `src/lib/skin.ts` decides whether `sk` is on. `DEFAULT_SKIN` is what everyone gets. A device can override
  it; the choice is saved in that browser under the key `pl_skin` (`"classic"` or `"sticker"`).
- `app/layout.tsx` puts the class on `<html>` and runs a tiny script before the page paints so a device that
  chose the other look never flashes the wrong one.
- A few components gained sticker-only pieces (the big headline block, the mascot). They carry the class
  `sk-only` and are invisible in the classic look. The classic wordmark carries `sk-hide` and is invisible
  only in the sticker look.

---

## Level 1 — one device (no code)

In the app: **Settings (gear icon) → Display → Look → Classic.**

That device now shows the classic look on every page and keeps it after closing the app. Tap **Sticker** to
go back. Other phones and browsers are not affected.

If the Settings page cannot be reached, open the browser console on the site and run:

```js
localStorage.setItem("pl_skin", "classic"); location.reload();
```

To undo: `localStorage.removeItem("pl_skin"); location.reload();`

---

## Level 2 — everybody, one word

1. Open `src/lib/skin.ts`.
2. Change this line

   ```ts
   export const DEFAULT_SKIN: Skin = "sticker";
   ```

   to

   ```ts
   export const DEFAULT_SKIN: Skin = "classic";
   ```

3. Commit and push to `frontend-rebuild`:

   ```bash
   git add src/lib/skin.ts
   git commit -m "Look: classic is the default again"
   git push origin HEAD:frontend-rebuild
   ```

4. Wait about a minute for the deploy, then check `https://parlay-lab-six.vercel.app/api/version` shows the
   new commit.

Every device now opens in the classic look. Anyone who prefers the sticker look can still choose it in
Settings. All sticker code stays in place but switched off.

---

## Level 3 — remove the redesign completely

Use this only if you want the sticker code gone. It restores each changed file to its exact content at the
restore point and deletes the files the redesign added.

**Never "reset the repository" to the tag.** The repo keeps receiving engine, data and bot commits after the
tag; rolling the whole repo back would undo those. Restore only the files listed here.

### Step 1 — check whether any of these files were edited for other reasons since

```bash
git fetch origin --tags
git log --oneline ui-classic-2026-12-12..HEAD -- \
  app/layout.tsx \
  app/settings/page.tsx \
  src/components/anytime/EnginePicks.tsx \
  src/components/cfb/CfbGames.tsx \
  src/components/cfb/CfbLedger.tsx \
  src/components/cfb/CfbPicksBoard.tsx \
  src/components/props/GenSheet.tsx \
  src/components/shell/AppShell.tsx \
  src/components/ui/EvBadge.tsx \
  src/components/ui/GradeChip.tsx \
  src/components/ui/KellyChip.tsx \
  src/components/ui/Pill.tsx
```

Every commit this lists that is **not** part of the sticker redesign made a change you would lose. If there
are any, do not copy the whole file back: instead open the file and remove only the sticker pieces (search
for `StickerHero`, `sk-only`, `sk-hide`, `pl-pill`, `pl-chip`, `pl-grade`, `pl-ev`, `pl-kelly`, `skin`), using
the `.txt` copy as the reference for what the classic code looked like.

**Known non-look changes made after the redesign (keep these when restoring):**

- 2026-12-13, `src/components/anytime/EnginePicks.tsx`: the Ledger folds a day's picks on one team into one closed
  row (`grouped` prop, `PickGroups` import, `const grouped = isCardPath(path)`, so the Ledger and The Card). This is a feature, not part
  of the look, and works in both looks. Its other files (`src/components/anytime/PickGroups.tsx`, `groupPicks` in
  `src/lib/anytime/card.ts`, `tests/ledger-team-groups.test.tsx`) are not in the restore list; leave them alone. If
  you copy the classic `EnginePicks.tsx` back whole, the Ledger goes back to one card per pick: re-add those three
  pieces, or strip only the sticker pieces (`StickerHero`, `hero`) from the current file instead.

### Step 2 — restore the changed files

With git (preferred — pulls the exact bytes from the tag):

```bash
git checkout ui-classic-2026-12-12 -- \
  app/layout.tsx \
  app/settings/page.tsx \
  src/components/anytime/EnginePicks.tsx \
  src/components/cfb/CfbGames.tsx \
  src/components/cfb/CfbLedger.tsx \
  src/components/cfb/CfbPicksBoard.tsx \
  src/components/props/GenSheet.tsx \
  src/components/shell/AppShell.tsx \
  src/components/ui/EvBadge.tsx \
  src/components/ui/GradeChip.tsx \
  src/components/ui/KellyChip.tsx \
  src/components/ui/Pill.tsx
```

Without the tag (uses the copies stored in this folder — same bytes):

```bash
cp "docs/ui/classic-2026-12-12/app/layout.tsx.txt" "app/layout.tsx"
cp "docs/ui/classic-2026-12-12/app/settings/page.tsx.txt" "app/settings/page.tsx"
cp "docs/ui/classic-2026-12-12/src/components/anytime/EnginePicks.tsx.txt" "src/components/anytime/EnginePicks.tsx"
cp "docs/ui/classic-2026-12-12/src/components/cfb/CfbGames.tsx.txt" "src/components/cfb/CfbGames.tsx"
cp "docs/ui/classic-2026-12-12/src/components/cfb/CfbLedger.tsx.txt" "src/components/cfb/CfbLedger.tsx"
cp "docs/ui/classic-2026-12-12/src/components/cfb/CfbPicksBoard.tsx.txt" "src/components/cfb/CfbPicksBoard.tsx"
cp "docs/ui/classic-2026-12-12/src/components/props/GenSheet.tsx.txt" "src/components/props/GenSheet.tsx"
cp "docs/ui/classic-2026-12-12/src/components/shell/AppShell.tsx.txt" "src/components/shell/AppShell.tsx"
cp "docs/ui/classic-2026-12-12/src/components/ui/EvBadge.tsx.txt" "src/components/ui/EvBadge.tsx"
cp "docs/ui/classic-2026-12-12/src/components/ui/GradeChip.tsx.txt" "src/components/ui/GradeChip.tsx"
cp "docs/ui/classic-2026-12-12/src/components/ui/KellyChip.tsx.txt" "src/components/ui/KellyChip.tsx"
cp "docs/ui/classic-2026-12-12/src/components/ui/Pill.tsx.txt" "src/components/ui/Pill.tsx"
```

Or run the script that does exactly that: `sh docs/ui/restore-classic.sh`

### Step 3 — delete the files the redesign added

```bash
rm -f "app/skin-sticker.css"
rm -f "src/components/sticker/StickerHero.tsx"
rm -f "src/lib/skin.ts"
```

(`docs/ui/` can stay; it is documentation only.)

### Step 4 — confirm

```bash
npx tsc --noEmit -p .
npx vitest run tests/theme-cerulean.test.ts tests/nav-flat.test.ts tests/mobile-density.test.ts tests/desktop-density.test.ts
git diff --stat ui-classic-2026-12-12 -- app src
```

The last command must print **nothing** for the files above (no difference from the restore point). Then
commit, push to `frontend-rebuild`, and look at the live site: dark graphite background, "PARLAY // LAB"
wordmark top left, llama backdrop, no mascot, no coloured page backgrounds.

---

## Level 4 — rebuild from nothing

If the git tag is gone, or the app is being rebuilt somewhere else, this folder holds a byte-for-byte copy
of every file the redesign touched, as it was at the restore point, plus the complete classic theme file.
Remove the `.txt` ending and put each one at the path shown.

| Goes to | Stored copy | SHA-256 of the original | Bytes |
|---|---|---|---|
| `app/layout.tsx` | `docs/ui/classic-2026-12-12/app/layout.tsx.txt` | `f81a0ef66a69d8f0588bf889fbbddc8ffe6081480a8ed677709acb28f6a6e2bf` | 1,727 |
| `app/settings/page.tsx` | `docs/ui/classic-2026-12-12/app/settings/page.tsx.txt` | `8f42d9a064b111ced65fa72ac16ce01007eabe2e029c3ee81e08ff2fae4fbebc` | 24,551 |
| `src/components/anytime/EnginePicks.tsx` | `docs/ui/classic-2026-12-12/src/components/anytime/EnginePicks.tsx.txt` | `79807ceceefed331faf27b8e71f772dbe1176d6a45e2d926e12cb4c6930a2578` | 13,163 |
| `src/components/cfb/CfbGames.tsx` | `docs/ui/classic-2026-12-12/src/components/cfb/CfbGames.tsx.txt` | `13743adf6ab13783d9cb60c41efd624d4ad7e50be22a6693e2db9a51f6253397` | 12,306 |
| `src/components/cfb/CfbLedger.tsx` | `docs/ui/classic-2026-12-12/src/components/cfb/CfbLedger.tsx.txt` | `b31da645e5817ee72b1644156722a59f9652d8e757df4319ff36e6a1cf241bbc` | 55,836 |
| `src/components/cfb/CfbPicksBoard.tsx` | `docs/ui/classic-2026-12-12/src/components/cfb/CfbPicksBoard.tsx.txt` | `04a08be20ab7916bd5c62e40e15ede4c73e5fa3ed1e84f7c9f2a997665b2e425` | 83,473 |
| `src/components/props/GenSheet.tsx` | `docs/ui/classic-2026-12-12/src/components/props/GenSheet.tsx.txt` | `d5f6fef97701e30c27f9052513c40a033cbfb35962d1853c05d9de8e759db412` | 80,671 |
| `src/components/shell/AppShell.tsx` | `docs/ui/classic-2026-12-12/src/components/shell/AppShell.tsx.txt` | `33c9018f677ffdca67324fd52a5a744a873b94851a658723a118c0c847d1573d` | 17,601 |
| `src/components/ui/EvBadge.tsx` | `docs/ui/classic-2026-12-12/src/components/ui/EvBadge.tsx.txt` | `4eee2bb28e33e909d48f510efaec8dba0c39d6f4782641a56e788942b0e27419` | 578 |
| `src/components/ui/GradeChip.tsx` | `docs/ui/classic-2026-12-12/src/components/ui/GradeChip.tsx.txt` | `d340c0083346b3eace161a01310ce6ee77952530b44a8cb432fbb9c9e2606dd6` | 1,309 |
| `src/components/ui/KellyChip.tsx` | `docs/ui/classic-2026-12-12/src/components/ui/KellyChip.tsx.txt` | `7d606df11ebc3273da5e6e3f171ecc3508f4597de71794bcfb0341e7d6088c48` | 572 |
| `src/components/ui/Pill.tsx` | `docs/ui/classic-2026-12-12/src/components/ui/Pill.tsx.txt` | `9cb5b530e2d96b32a45a7bd51394fcac2363019e6908ccfa8f172aebb38eb2e6` | 1,917 |
| `app/globals.css` | `docs/ui/classic-2026-12-12/app/globals.css.txt` | `dbbb750212ef047b318d97419ecfa3fc8cf8b2a44d9294c5284fd3444d8cf22b` | 82,937 |

Check a copy is intact: `shasum -a 256 <stored copy>` must print the SHA-256 in the table.

`app/globals.css` is the classic look's entire colour, type, spacing, glass and motion system. The redesign
did not modify it; if it has been changed since, this copy is the classic original.

Things the classic look also depends on, all untouched by the redesign and still in the repo at the tag:
`public/` (llama backdrop video, icons, manifest), `src/components/shell/VideoBackdrop.tsx`,
`src/components/cfb/TeamMark.tsx` (team logos), `src/components/ui/*`. Get them with
`git checkout ui-classic-2026-12-12 -- <path>` or from any clone of the repository.

---

## Files the redesign added (delete these for Level 3)

- `app/skin-sticker.css`
- `src/components/sticker/StickerHero.tsx`
- `src/lib/skin.ts`

## Files the redesign changed (restore these for Level 3)

- `app/layout.tsx`
- `app/settings/page.tsx`
- `src/components/anytime/EnginePicks.tsx`
- `src/components/cfb/CfbGames.tsx`
- `src/components/cfb/CfbLedger.tsx`
- `src/components/cfb/CfbPicksBoard.tsx`
- `src/components/props/GenSheet.tsx`
- `src/components/shell/AppShell.tsx`
- `src/components/ui/EvBadge.tsx`
- `src/components/ui/GradeChip.tsx`
- `src/components/ui/KellyChip.tsx`
- `src/components/ui/Pill.tsx`

## What was NOT changed

`app/globals.css`, every file under `src/lib` except the new `skin.ts`, every API route, every test, the
navigation table, `vercel.json`, the service worker, the manifest and `themeColor`. Tab names, the data on
each page, team logos and player headshots are the same in both looks.

---

## Going the other way: rebuilding the sticker look

- Approved mock-up: `docs/ui/sticker-mockup/mockup.html.txt` (rename to `.html` and open in a browser; its
  numbers are samples) — also at `https://claude.ai/artifact/3z16UrcLt1psf5wZbRaJe5`.
- The implementation is `app/skin-sticker.css` + `src/lib/skin.ts` + `src/components/sticker/StickerHero.tsx`.
- Tokens: ink `#15120F`, card cream `#EFE6CF`, sun `#FFD02E`, coral `#FF5A36`, sky `#A6DCFF`.
  Page colours: Games cerulean `#3AB0E8`, Board cobalt `#2C4BFF` (white text on the field), Parlay Builder
  coral `#FF5A36`, The Card sun `#FFD02E`, Stats violet `#A98BFF`, Ledger tangerine `#FF9A3D`.
  Never green, never pink. Outline 2.5px ink; card radius 22px; card shadow `5px 5px 0` ink.
  Type: Bowlby One (headlines, stroked in ink), Bricolage Grotesque (everything else), Permanent Marker (notes).
- Rules that came with the design: never remove team logos or player headshots; never rename tabs or drop
  data; every number in a headline is computed from the page's live data, never typed in.
