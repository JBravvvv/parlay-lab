#!/bin/sh
# ASK CLAUDE, the answering side (2026-12-13). Run by the Claude Code chat that built Parlay Lab, on Josh's Mac,
# as a background command: it waits for one question from the app's Ask Claude box, prints it and exits, which
# wakes that chat. The chat answers with tools/ask-answer.sh and starts this again.
#
#   tools/ask-listen.sh <file holding the pairing code> [fast]
#
# The pairing code is read from a file OUTSIDE the repo and sent only in the x-pl-ask header; it is never printed.
# One look every 3 seconds (Josh, 2026-12-13: "It needs to work significantly quicker"): 28,800 small store reads a
# day while it runs. "slow" as the second argument looks every 15 seconds instead. Spends no Odds API credit.
set -u
CODE_FILE="${1:?usage: ask-listen.sh <code file> [fast]}"
FAST="${2:-}"
URL="${ASK_SITE:-https://parlay-lab-six.vercel.app}/api/ask/answerer"
[ -r "$CODE_FILE" ] || { echo "ASK-LISTEN: cannot read the code file"; exit 2; }
CODE=$(tr -d ' \n\r\t' < "$CODE_FILE")
case "$CODE" in *[!a-f0-9]*|"") echo "ASK-LISTEN: the code file does not hold a pairing code"; exit 2;; esac
n=0; fails=0
while :; do
  r=$(curl -sS -m 20 -H "x-pl-ask: $CODE" "$URL" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then
    fails=$((fails+1))
    if [ "$fails" -ge 20 ]; then echo "ASK-LISTEN NETWORK FAILURE (20 in a row): $r"; exit 3; fi
  else
    fails=0
    case "$r" in
      '{"q":null}'|'') ;;
      *'"error":"pair"'*) echo "ASK-LISTEN: the app refused the pairing code"; exit 4;;
      *'"q":{'*) printf '%s\n' "$r"; exit 0;;
      *) : ;;
    esac
  fi
  n=$((n+1))
  if [ "$FAST" = "slow" ]; then sleep 15; else sleep 3; fi
done
