# Ares Desktop (Windows)

Ares che vede lo schermo, ti ascolta, ti risponde a voce e usa mouse e tastiera al posto tuo. Usa Gemini (gratis) e il second brain di Delta.

## Installazione
1. Scarica `AresDesktop.exe` da https://github.com/Leoragno/delta/releases/download/ares-desktop/AresDesktop.exe
2. Aprilo. Windows può avvisare che il programma non è firmato: «Ulteriori informazioni» → «Esegui comunque».
3. In Delta: Impostazioni → Connessioni → «Crea il link di collegamento»; incolla il link in Ares Desktop.

## Uso
- **Pulsanti per nome**: Ares legge i pulsanti e i campi della finestra come un lettore di schermo e li clicca per nome; le coordinate le usa solo per le icone senza nome.
- **Comandi istantanei** (scritti, senza AI e senza consumare quota): «che ore sono», «alza/abbassa il volume», «muto», «pausa», «prossima», «apri la calcolatrice», «blocca il pc».
- **Segreti**: chiavi, password, codici di verifica, IBAN e numeri di carta vengono nascosti prima di arrivare a Gemini; Ares non scrive mai nei campi password.
- In passo passo guarda al massimo 8 schermate per richiesta, poi chiede se continuare; in diretta si chiude da solo dopo 5 minuti senza richieste.
- **Avvia** (o Ctrl+Alt+A): Ares vede lo schermo e ti ascolta. Parla o scrivi.
- Prima di inviare, pagare, pubblicare o cancellare chiede conferma.
- **Fermarlo**: muovi il mouse mentre agisce (si mette in pausa), Esc due volte, Stop o Ctrl+Alt+A.
- «Guidami» / «fammi vedere»: Ares non tocca niente, disegna riquadri sullo schermo e spiega.
- Senza cuffie il microfono tace mentre Ares parla; con le cuffie spunta «Ho le cuffie» e puoi interromperlo.
- A fine sessione salva un riassunto in `00-Inbox/desktop/` del second brain.

## Modalità
- **Riserva OpenRouter** (facoltativa): se nel link di Delta c'è la chiave di OpenRouter, quando Gemini finisce il limite Ares Desktop passa ai modelli gratuiti di OpenRouter in modalità passo passo.
- **In diretta** (Gemini Live): schermo in streaming e voce. Serve un modello Live disponibile per la tua chiave.
- **Passo passo**: se la diretta non c'è, Ares lavora a schermate e solo a testo.

La chiave resta sul PC in `%APPDATA%\AresDesktop\config.json`.

## Sviluppo
`pip install -r requirements.txt && python ares_desktop.py`. L'eseguibile lo crea GitHub Actions (`.github/workflows/ares-desktop.yml`) a ogni modifica di questa cartella.

## Crediti
Idee e codice adattati da [Open Ultron](https://github.com/codeWithNitish01/OpenUltron) (Apache 2.0): vedi `NOTICE-OpenUltron.txt` e `LICENSE-OpenUltron.txt`.
