#!/bin/sh
# ASK CLAUDE, posting one answer (see tools/ask-listen.sh).
#
#   tools/ask-answer.sh <file holding the pairing code> <file holding the answer as JSON>
#
# The answer file is {"id":"<the question's id>","legIds":[...],"summary":"<short>","text":"<the whole answer, chat questions only>"}.
# Kept in a file so no answer text is ever part of a shell command.
set -u
CODE_FILE="${1:?usage: ask-answer.sh <code file> <answer.json>}"
ANSWER="${2:?usage: ask-answer.sh <code file> <answer.json>}"
URL="${ASK_SITE:-https://parlay-lab-six.vercel.app}/api/ask/answerer"
CODE=$(tr -d ' \n\r\t' < "$CODE_FILE")
curl -sS -m 20 -w ' HTTP %{http_code}\n' -X POST -H "x-pl-ask: $CODE" -H "content-type: application/json" --data-binary "@$ANSWER" "$URL"
