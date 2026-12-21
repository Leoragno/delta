# Ares su Hermes Agent

Ares gira su [Hermes Agent](https://github.com/NousResearch/hermes-agent) (Nous Research, licenza MIT), un assistente open source che resta sempre acceso su un server, ricorda le preferenze e crea da solo nuove abilità. Questa cartella contiene solo quello che lo rende **Ares**:

| File | Cosa fa |
|---|---|
| `SOUL.md` | Personalità e limiti di Ares (italiano, diretto, solo bozze). |
| `vault-hermes.md` | Istruzioni del vault; l'installazione lo copia come `.hermes.md` nella radice del second brain. |
| `skills/ares-vault` | Leggere e salvare il second brain con la sincronizzazione git. |
| `skills/ares-procedure` | Brief del mattino e della sera e revisione notturna, secondo `_Agente/procedure.md`. |
| `skills/ares-bozze` | Bozze di risposta che non partono mai senza il tuo ok. |
| `scripts/vault-sync.sh` | Commit, pull e push del vault. Non dice niente se va tutto bene. |
| `installa.sh` | Installa e configura tutto su un server Ubuntu. Si può rilanciare per aggiornare. |

Modelli: **Gemini gratis** (`gemini-flash-latest`). Se finisce la quota, Hermes passa da solo a `gemini-flash-lite-latest`, poi a GLM gratis su OpenRouter, poi a qualunque modello gratis di OpenRouter.

## Installazione (circa 30 minuti, una volta sola)

### 1. Il server gratis (Oracle Cloud Free)
1. Registrati su **cloud.oracle.com** con il piano *Free Tier*. Chiede una carta solo per verificare chi sei: le risorse «Always Free» non costano nulla. Come regione scegli **Italy Northwest (Milan)** oppure **Germany Central (Frankfurt)**.
2. Menu → **Compute → Instances → Create instance**:
   - **Image**: Canonical Ubuntu 24.04.
   - **Shape**: *Ampere A1* con 2 OCPU e 12 GB (gratis). Se dice «out of capacity», usa *VM.Standard.E2.1.Micro* (gratis anche questa: lo script aggiunge da solo la memoria di scambio).
   - **SSH keys**: *Generate a key pair for me* → **Save private key** (salvala sul PC, per esempio in `Documenti\ares.key`).
3. Premi **Create** e copia il **Public IP address**.

### 2. Il bot Telegram (il tuo canale con Ares dal telefono)
1. Su Telegram scrivi a **@BotFather** → `/newbot` → scegli un nome (es. «Ares») e un username che finisce con `bot`. Copia il **token**.
2. Scrivi a **@userinfobot**: ti risponde con il tuo **Id** (un numero). Solo quel numero potrà parlare con Ares.

### 3. Installa Ares
Dal PC Windows apri **PowerShell** e collegati al server:
```powershell
ssh -i $HOME\Documents\ares.key ubuntu@IL_TUO_IP
```
(alla prima connessione scrivi `yes`). Poi sul server incolla:
```bash
bash <(curl -fsSL https://raw.githubusercontent.com/Leoragno/delta/main/hermes/installa.sh)
```
Lo script ti chiede:
- di aggiungere una **chiave di accesso** al repository `second-brain`: ti dà il link e la riga da incollare (spunta *Allow write access*);
- la **chiave Gemini** (la stessa di Delta va bene);
- la **chiave OpenRouter** (facoltativa, con limite di credito 0);
- il **token del bot** e il tuo **Id** Telegram.

Alla fine scrivi al tuo bot su Telegram: «Ciao Ares, cosa c'è nel diario di oggi?».

## Dopo l'installazione
- **I brief** delle 7:00 e delle 21:00 e la revisione notturna sono creati **in pausa**, perché per ora li fanno ancora i lavori programmati di Claude (due brief in contemporanea scriverebbero due volte nel diario). Quando decidi di passare a Hermes:
  ```bash
  hermes cron list            # copia gli id di «Ares mattino», «Ares sera» e «Ares notte»
  hermes cron resume <id>     # per ognuno
  ```
  e chiedi a Claude di spegnere i suoi tre brief.
- **Gmail e Calendar**: scrivi ad Ares su Telegram «collega Gmail e Calendar». Userà l'abilità ufficiale *google-workspace* di Hermes e ti guiderà passo passo.
- **Aggiornare Hermes**: `hermes update`. **Aggiornare Ares** (personalità, abilità): rilancia il comando di installazione.
- **Controllare che vada tutto bene**: `hermes doctor`, `hermes gateway status`, `hermes cron list`.
- **Fermare tutto in emergenza**: `hermes pause` (e `hermes resume` per ripartire).

## Sicurezza
- Le chiavi restano solo sul server, in `~/.hermes/.env` (permessi 600). Non finiscono mai in questo repository, che è pubblico.
- Il server ha accesso **solo** al repository `second-brain`, con una chiave dedicata che puoi togliere quando vuoi da GitHub → second-brain → Settings → Deploy keys.
- Con Telegram, Ares risponde solo al tuo Id.
- Non aprire porte del server verso internet: Telegram non ne ha bisogno.
