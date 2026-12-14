# Delta

App di chat con **Ares** e i suoi agenti, collegata al second brain (vault Obsidian su GitHub).

- **Installabile** su telefono e PC (PWA): si apre come un'app e **si aggiorna da sola**.
- **AI gratuita**: Google Gemini (chiave di Google AI Studio, piano gratuito).
- **Second brain**: letto e scritto tramite l'API di GitHub con un token personale.
- **Chat salvate sul dispositivo** (IndexedDB). Le chiavi restano solo sul dispositivo.
- Gmail e Calendar facoltativi (Google OAuth).

## Struttura
- `src/` sorgenti: `index.html` (interfaccia), `shim.js` (motore: Gemini, GitHub, voce, archivio), `sw.js` (aggiornamenti), manifest.
- `./build.sh` copia `src/` nella radice con un nuovo numero di versione: pubblicare la radice fa aggiornare tutti i dispositivi.
