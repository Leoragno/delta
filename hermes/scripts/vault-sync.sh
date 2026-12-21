#!/usr/bin/env bash
# Sincronizza il second brain con GitHub. Silenzioso se va tutto bene:
# stampa qualcosa solo in caso di errore (così il lavoro programmato avvisa solo allora).
# Uso: vault-sync.sh [messaggio di commit]
set -u
VAULT="${ARES_VAULT:-$HOME/second-brain}"
MSG="${1:-ares: aggiornamento $(TZ=Europe/Rome date +%Y-%m-%d\ %H:%M)}"
cd "$VAULT" 2>/dev/null || { echo "vault-sync: cartella $VAULT non trovata"; exit 1; }
out=$(
  {
    git add -A &&
    { git diff --cached --quiet || git commit -q -m "$MSG"; } &&
    git pull -q --rebase --autostash &&
    { [ -z "$(git log -1 --format=%H @{u}..HEAD 2>/dev/null)" ] || git push -q; }
  } 2>&1
) || { echo "vault-sync: errore"; echo "$out" | tail -5; git rebase --abort >/dev/null 2>&1; exit 1; }
exit 0
