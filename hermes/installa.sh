#!/usr/bin/env bash
# Ares su Hermes Agent: installazione su un server Ubuntu (Oracle Cloud Free o simile).
# Uso (sul server):
#   bash <(curl -fsSL https://raw.githubusercontent.com/Leoragno/delta/main/hermes/installa.sh)
# Si può rilanciare quando vuoi: aggiorna personalità, abilità e script senza toccare chiavi e memoria.
set -euo pipefail

KIT_REPO="${ARES_KIT_REPO:-https://github.com/Leoragno/delta.git}"
VAULT_REPO="Leoragno/second-brain"
VAULT="$HOME/second-brain"
KIT="$HOME/.ares-kit"
HH="${HERMES_HOME:-$HOME/.hermes}"

say()  { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
ok()   { printf '\033[32m✓\033[0m %s\n' "$*"; }
ask()  { local v; read -r -p "$1" v </dev/tty; printf '%s' "$v"; }
asks() { local v; read -r -s -p "$1" v </dev/tty; echo >&2; printf '%s' "$v"; }
envset() { # envset NOME valore → scrive in ~/.hermes/.env senza duplicati
  local f="$HH/.env"; touch "$f"; chmod 600 "$f"
  grep -v "^$1=" "$f" > "$f.tmp" || true; printf '%s=%s\n' "$1" "$2" >> "$f.tmp"; mv "$f.tmp" "$f"; chmod 600 "$f"
}
envhas() { [ -f "$HH/.env" ] && grep -q "^$1=." "$HH/.env"; }

say "1/8 Sistema"
sudo apt-get update -qq && sudo apt-get install -y -qq git curl ca-certificates >/dev/null
sudo timedatectl set-timezone Europe/Rome 2>/dev/null || true
mem=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
if [ "$mem" -lt 3000 ] && ! swapon --show | grep -q .; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap -q /swapfile && sudo swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  ok "aggiunti 2 GB di swap (RAM: ${mem} MB)"
fi
ok "fuso orario: $(timedatectl show -p Timezone --value 2>/dev/null || echo Europe/Rome)"

say "2/8 Hermes Agent"
export PATH="$HOME/.local/bin:$PATH"
if ! command -v hermes >/dev/null; then
  curl -fsSL https://hermesagent.com/install.sh | bash -s -- --skip-setup
  export PATH="$HOME/.local/bin:$PATH"
fi
command -v hermes >/dev/null || { echo "Hermes non si è installato: guarda i messaggi sopra."; exit 1; }
hermes plugins install google >/dev/null 2>&1 || true
ok "$(hermes --version 2>/dev/null | head -1)"

say "3/8 Kit di Ares"
if [ -d "$KIT/.git" ]; then git -C "$KIT" pull -q --ff-only; else git clone -q --depth 1 "$KIT_REPO" "$KIT"; fi
mkdir -p "$HH/skills/ares" "$HH/scripts"
cp "$KIT/hermes/SOUL.md" "$HH/SOUL.md"
cp -r "$KIT/hermes/skills/." "$HH/skills/ares/"
cp "$KIT/hermes/scripts/vault-sync.sh" "$HH/scripts/vault-sync.sh"; chmod +x "$HH/scripts/vault-sync.sh"
ok "personalità, abilità (ares-vault, ares-procedure, ares-bozze) e script copiati"

say "4/8 Second brain (accesso al repository privato)"
if [ ! -d "$VAULT/.git" ]; then
  KEY="$HOME/.ssh/ares_vault"
  mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
  [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "ares-server" -f "$KEY"
  grep -q "Host github-vault" "$HOME/.ssh/config" 2>/dev/null || cat >> "$HOME/.ssh/config" <<EOF
Host github-vault
  HostName github.com
  User git
  IdentityFile $KEY
  IdentitiesOnly yes
EOF
  ssh-keyscan -q github.com >> "$HOME/.ssh/known_hosts" 2>/dev/null
  echo
  echo "Apri dal telefono questo indirizzo:"
  echo "  https://github.com/$VAULT_REPO/settings/keys/new"
  echo "Titolo: Ares server. Incolla nel campo Key questa riga:"
  echo
  cat "$KEY.pub"
  echo
  echo "Spunta «Allow write access» e premi «Add key»."
  until git ls-remote "git@github-vault:$VAULT_REPO.git" >/dev/null 2>&1; do
    ask "Fatto? Premi Invio per controllare… "; echo
  done
  git clone -q "git@github-vault:$VAULT_REPO.git" "$VAULT"
fi
git -C "$VAULT" config user.name "Ares (server)"
git -C "$VAULT" config user.email "ares@localhost"
git -C "$VAULT" config pull.rebase true
if [ ! -f "$VAULT/.hermes.md" ]; then cp "$KIT/hermes/vault-hermes.md" "$VAULT/.hermes.md"; "$HH/scripts/vault-sync.sh" "ares: istruzioni per Hermes" || true; fi
ok "vault in $VAULT"

say "5/8 Chiavi (restano solo su questo server, in $HH/.env)"
if ! envhas GEMINI_API_KEY; then
  echo "Chiave Gemini gratis: https://aistudio.google.com/apikey (la stessa che usi in Delta va bene)."
  k=$(asks "Incolla la chiave Gemini: "); [ -n "$k" ] && envset GEMINI_API_KEY "$k"
fi
if ! envhas OPENROUTER_API_KEY; then
  echo "Riserva gratuita OpenRouter (facoltativa): https://openrouter.ai/settings/keys, limite di credito 0."
  k=$(asks "Incolla la chiave OpenRouter (Invio per saltare): "); [ -n "$k" ] && envset OPENROUTER_API_KEY "$k"
fi
if ! envhas TELEGRAM_BOT_TOKEN; then
  echo "Telegram: scrivi a @BotFather → /newbot → copia il token. Il tuo numero utente te lo dà @userinfobot."
  k=$(asks "Incolla il token del bot (Invio per saltare): ")
  if [ -n "$k" ]; then
    envset TELEGRAM_BOT_TOKEN "$k"
    id=$(ask "Il tuo numero utente Telegram: ")
    envset TELEGRAM_ALLOWED_USERS "$id"; envset TELEGRAM_HOME_CHANNEL "$id"
  fi
fi
envset OBSIDIAN_VAULT_PATH "$VAULT"
ok "chiavi salvate"

say "6/8 Modelli: Gemini gratis, poi le riserve"
hermes config set model.provider gemini >/dev/null
hermes config set model.default gemini-flash-latest >/dev/null
hermes config set timezone Europe/Rome >/dev/null
hermes config set terminal.cwd "$VAULT" >/dev/null
FB='[{"provider":"gemini","model":"gemini-flash-lite-latest"}'
if envhas OPENROUTER_API_KEY; then
  FB="$FB"',{"provider":"openrouter","model":"~z-ai/glm-latest:free"},{"provider":"openrouter","model":"openrouter/free"}'
fi
hermes config set fallback_providers "$FB]" >/dev/null
ok "principale gemini-flash-latest; riserve: $(hermes fallback list 2>/dev/null | grep -cE "^ *[0-9]+\\. ") modelli"

say "7/8 Lavori programmati"
F="--timezone Europe/Rome --workdir $VAULT --skill ares-procedure --skill ares-vault"
DEST=local; envhas TELEGRAM_BOT_TOKEN && DEST=telegram
WHY="in pausa finché i brief di Claude sono attivi: hermes cron resume <id> per accenderlo"
JOBS=$(hermes cron list 2>/dev/null || true)
have() { printf '%s\n' "$JOBS" | grep -qE "Name: +$1 *\$"; }
have "Vault sync"   || hermes cron create "every 15m" --name "Vault sync" --script vault-sync.sh --no-agent --deliver "$DEST" >/dev/null
have "Ares mattino" || hermes cron create "0 7 * * *"  "Brief del mattino: esegui la procedura «mattino»." --name "Ares mattino" $F --deliver "$DEST" --paused --paused-reason "$WHY" >/dev/null
have "Ares sera"    || hermes cron create "0 21 * * *" "Brief della sera: esegui la procedura «sera»."     --name "Ares sera"    $F --deliver "$DEST" --paused --paused-reason "$WHY" >/dev/null
have "Ares notte"   || hermes cron create "17 3 * * *" "Revisione notturna: esegui la procedura «notte»." --name "Ares notte"   $F --deliver local   --paused --paused-reason "$WHY" >/dev/null
ok "sincronizzazione del vault ogni 15 minuti; brief 7:00, 21:00 e notte creati in pausa"

say "8/8 Servizio sempre acceso"
sudo loginctl enable-linger "${USER:-$(id -un)}" 2>/dev/null || true
hermes gateway install >/dev/null 2>&1 || true
hermes gateway restart --detach >/dev/null 2>&1 || hermes gateway start >/dev/null 2>&1 || true
sleep 3
hermes gateway status 2>/dev/null | head -5 || true

say "Fatto"
echo "Prova:  hermes chat -q \"Ciao Ares, cosa c'è nel mio diario di oggi?\" --oneshot"
envhas TELEGRAM_BOT_TOKEN && echo "Oppure scrivi al tuo bot su Telegram."
echo "Controllo completo:  hermes doctor"
