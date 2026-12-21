---
name: ares-procedure
description: Eseguire i lavori programmati di Ares (brief del mattino, brief della sera, inbox, riepilogo della domenica, revisione notturna) seguendo _Agente/procedure.md del vault.
version: 1.0.0
author: Ares (Delta)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [Brief, Diario, Automazione]
    related_skills: [ares-vault, ares-bozze]
---

# Lavori programmati di Ares

La fonte di verità è `~/second-brain/_Agente/procedure.md`. Questa abilità dice solo come eseguirla.

## Passi
1. Esegui `~/.hermes/scripts/vault-sync.sh` (note aggiornate).
2. Leggi `_Agente/regole.md`, `_Agente/memoria.md`, `_Agente/lezioni.md` e `_Agente/procedure.md`.
3. Esegui la procedura richiesta dal lavoro:
   - **mattino** → A (e B prima del punto 3);
   - **sera** → B, poi A2; la domenica anche D;
   - **notte** → E (revisione notturna, solo proposte su regole e app).
4. Date e orari nel fuso Europe/Rome.
5. Se Gmail o Calendar non sono collegati, scrivi nel diario «Gmail/Calendar non collegati» al posto di quella sezione e vai avanti: non inventare email né eventi.
6. Salva con `~/.hermes/scripts/vault-sync.sh "ares: brief AAAA-MM-GG mattino|sera|notte"`.
7. La tua risposta finale è il messaggio che arriva a Leonardo su Telegram: il brief in breve (si legge in un minuto), con le domande di «Compiti bloccati» alla fine così può rispondere subito. Per la notte: una riga sola con quante proposte hai scritto.
