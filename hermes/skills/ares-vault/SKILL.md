---
name: ares-vault
description: Leggere e salvare il second brain di Leonardo (vault Obsidian su GitHub) in modo sicuro, con sincronizzazione git.
version: 1.0.0
author: Ares (Delta)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [Obsidian, Vault, Memoria, Git]
    related_skills: [obsidian, ares-procedure]
---

# Second brain di Leonardo

Il vault è in `~/second-brain` (percorso assoluto: espandi `~` prima di usare gli strumenti dei file). È anche la cartella di lavoro di Ares, e il suo file `.hermes.md` spiega dove va ogni cosa.

## Prima di leggere
Esegui `~/.hermes/scripts/vault-sync.sh` per avere le note aggiornate (Leonardo scrive anche dal telefono con Obsidian e dall'app Delta). Se stampa un errore, dillo a Leonardo e lavora sulla copia locale.

## Scrivere
1. Leggi la nota con `read_file` prima di cambiarla. Se non esiste, usa il template giusto in `_Template/`.
2. Scrivi con `write_file` o `patch`, in italiano, nel formato delle note vicine.
3. Alla fine esegui `~/.hermes/scripts/vault-sync.sh "ares: <cosa hai fatto>"`. Nessun output vuol dire che è andato bene.
4. Dì a Leonardo in una riga cosa hai salvato e dove.

## Memoria interna o vault?
- Preferenze su come rispondergli, comandi e percorsi: memoria interna di Hermes (`USER.md`, `MEMORY.md`).
- Fatti sulla sua vita, persone, scadenze, decisioni, progetti: **vault** (`_Agente/memoria.md`, `10-Persone/`, `20-Progetti/scadenze.md`). Il vault lo leggono anche l'app Delta e gli altri agenti: se lo salvi solo in memoria interna, per loro non esiste.

## Mai
- `git push --force`, `git reset --hard` sul vault, cancellare note o export WhatsApp.
- Password, codici o dati bancari nelle note.
