#!/bin/sh
# Puts every file the sticker redesign changed back to its exact content at ui-classic-2026-12-12 (c3e6586)
# and deletes the files the redesign added. Display code only; no data is touched.
# Read docs/ui/RESTORE-CLASSIC-UI.md first (Level 3, Step 1) — files edited since for other reasons would lose those edits.
# Run from the repository root:  sh docs/ui/restore-classic.sh
set -e
test -f docs/ui/RESTORE-CLASSIC-UI.md || { echo "run this from the repository root"; exit 1; }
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
rm -f "app/skin-sticker.css"
rm -f "src/components/sticker/StickerHero.tsx"
rm -f "src/lib/skin.ts"
echo "Classic look restored. Now: npx tsc --noEmit -p . && npx vitest run tests/theme-cerulean.test.ts"
