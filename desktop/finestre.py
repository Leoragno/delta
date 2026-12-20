"""Pezzi presi e adattati da Open Ultron (github.com/codeWithNitish01/OpenUltron, licenza Apache 2.0,
Copyright 2026 Nitish; a sua volta derivato da OpenJarvis, Stanford). Modificati per Ares Desktop:
- elementi(): legge i pulsanti e i campi della finestra per nome (UI Automation, come un lettore di schermo),
  così Ares clicca «Invia» per nome invece di indovinare le coordinate da una foto;
- nascondi(): toglie chiavi, password, codici e numeri di carta da tutto quello che va a Gemini;
- istantaneo(): comandi semplici (ora, volume, musica, apri, blocca) eseguiti subito, senza AI.
"""
import ctypes
import re
import subprocess
import sys
import time
from datetime import datetime

WIN = sys.platform == "win32"

# ---------------------------------------------------------------- dati sensibili
HIDDEN = "[nascosto]"
_PATTERNS = [
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|$)", re.S),
    re.compile(r"\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}"),
    re.compile(r"\bnvapi-[A-Za-z0-9_-]{20,}"),
    re.compile(r"\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b"),
    re.compile(r"\bxox[abpr]-[A-Za-z0-9-]{10,}"),
    re.compile(r"\b\d{8,10}:AA[A-Za-z0-9_-]{30,}"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),
    re.compile(r"\bIT\d{2}[A-Z]\d{10}[0-9A-Z]{12}\b"),  # IBAN italiano
]
_LABELLED = re.compile(
    r"(?i)\b(password|passcode|passwd|pwd|pin|cvv|cvc|secret|api[ _-]?key|access[ _-]?token|auth[ _-]?token|parola d'ordine|chiave)"
    r"(\s*(?:is|è|:|=|-)\s*)(\S+)")
_OTP = re.compile(
    r"(?i)\b(otp|one[- ]time|verification|verifica|security|sicurezza|login|accesso|sign[- ]?in|auth\w*|confirmation|conferma|codice)\b"
    r"([^.\n\d]{0,40}?)\b(\d{4,8})\b")
_CARD = re.compile(r"\b(?:\d[ -]?){12,18}\d\b")


def _luhn(digits):
    total, alt = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if alt:
            d = d * 2 - 9 if d > 4 else d * 2
        total, alt = total + d, not alt
    return total % 10 == 0


def nascondi(text, extra=()):
    """Toglie i segreti dal testo prima che vada a un modello nel cloud."""
    if not text:
        return text
    for v in sorted((x for x in extra if x and len(x) >= 8), key=len, reverse=True):
        text = text.replace(v, HIDDEN)
    for p in _PATTERNS:
        text = p.sub(HIDDEN, text)
    text = _LABELLED.sub(lambda m: f"{m.group(1)}{m.group(2)}{HIDDEN}", text)
    text = _OTP.sub(lambda m: f"{m.group(1)}{m.group(2)}{HIDDEN}", text)

    def card(m):
        d = re.sub(r"\D", "", m.group(0))
        return HIDDEN if 13 <= len(d) <= 19 and _luhn(d) else m.group(0)
    return _CARD.sub(card, text)


def sembra_segreto(text):
    return nascondi(text) != text


# ---------------------------------------------------------------- finestre e pulsanti (UI Automation)
_CLICKABLE = {"ButtonControl", "HyperlinkControl", "MenuItemControl", "TabItemControl", "ListItemControl",
              "CheckBoxControl", "RadioButtonControl", "ComboBoxControl", "EditControl", "SplitButtonControl",
              "TreeItemControl", "DataItemControl", "DocumentControl"}
_PROPS = (30005, 30003, 30001, 30022, 30019, 30004)  # nome, tipo, riquadro, fuori schermo, password, tipo locale
NOMI_TIPO = {"Button": "pulsante", "Hyperlink": "link", "MenuItem": "menu", "TabItem": "scheda", "ListItem": "voce",
             "CheckBox": "casella", "RadioButton": "opzione", "ComboBox": "menu a tendina", "Edit": "campo",
             "SplitButton": "pulsante", "TreeItem": "voce", "DataItem": "cella", "Heading": "titolo", "Text": "testo"}


def finestra_attiva(skip_hwnd=0):
    """La finestra su cui lavorare: quella in primo piano, ma mai la finestra di Ares."""
    if not WIN:
        return 0
    u = ctypes.windll.user32
    h = u.GetForegroundWindow()
    return 0 if h == skip_hwnd else h


def titolo(hwnd):
    if not WIN or not hwnd:
        return ""
    buf = ctypes.create_unicode_buffer(300)
    ctypes.windll.user32.GetWindowTextW(hwnd, buf, 300)
    return buf.value


def porta_avanti(hwnd):
    """Rimette in primo piano la finestra su cui Ares lavora (prima di scrivere o premere tasti)."""
    if not WIN or not hwnd:
        return
    u = ctypes.windll.user32
    if u.GetForegroundWindow() == hwnd:
        return
    if u.IsIconic(hwnd):
        u.ShowWindow(hwnd, 9)
    # trucco noto: un Alt «finto» permette a SetForegroundWindow di funzionare da un'altra app
    u.keybd_event(0x12, 0, 0, 0)
    u.keybd_event(0x12, 0, 2, 0)
    u.SetForegroundWindow(hwnd)
    time.sleep(0.15)


def elementi(hwnd, limite=120):
    """Pulsanti, link e campi visibili nella finestra, in una sola lettura (veloce anche su pagine grandi)."""
    if not WIN or not hwnd:
        return []
    import uiautomation as auto
    from uiautomation import uiautomation as U
    out = []
    with auto.UIAutomationInitializerInThread():
        win = auto.ControlFromHandle(hwnd)
        if not win:
            return []
        iu = U._AutomationClient.instance().IUIAutomation
        req = iu.CreateCacheRequest()
        for p in _PROPS:
            req.AddProperty(p)
        req.TreeScope = 7
        req.TreeFilter = iu.CreateAndCondition(iu.RawViewCondition, iu.CreatePropertyCondition(30022, False))
        box = win.BoundingRectangle
        browser = win.ClassName == "Chrome_WidgetWin_1"
        web, rest = [], []
        try:
            stack = [(win.Element.BuildUpdatedCache(req), False)]
            while stack and len(web) + len(rest) < 400:
                e, in_page = stack.pop()
                kind = U.ControlTypeNames.get(e.CachedControlType, "")
                r = e.CachedBoundingRectangle
                cx, cy = (r.left + r.right) // 2, (r.top + r.bottom) // 2
                on = r.right > r.left and r.bottom > r.top and box.left <= cx <= box.right and box.top <= cy <= box.bottom
                in_page = in_page or (kind == "DocumentControl" and on)
                name, local = (e.CachedName or "").strip(), e.CachedLocalizedControlType or ""
                heading = kind == "TextControl" and local == "heading"
                if name and on and (kind in _CLICKABLE or heading) and not (browser and kind == "DocumentControl"):
                    t = "Heading" if heading else kind.removesuffix("Control")
                    into = web if in_page else rest
                    if not (into and into[-1]["nome"] == name):
                        into.append({"nome": name[:80], "tipo": t, "x": cx, "y": cy,
                                     "password": kind == "EditControl" and bool(e.CachedIsPassword)})
                kids = e.GetCachedChildren()
                if kids:
                    stack += [(kids.GetElement(i), in_page) for i in range(kids.Length - 1, -1, -1)]
        except Exception:
            pass  # una finestra che si chiude a metà lettura: tengo quello che ho letto
        out = (web + rest)[:limite]
    return out


def testi(hwnd, limite=15):
    """Testi brevi della finestra (il display della calcolatrice, il messaggio di una finestra di dialogo)."""
    if not WIN or not hwnd:
        return []
    import uiautomation as auto
    out = []
    with auto.UIAutomationInitializerInThread():
        win = auto.ControlFromHandle(hwnd)
        if not win or win.ClassName == "Chrome_WidgetWin_1":
            return []
        for n, (c, _d) in enumerate(auto.WalkControl(win, maxDepth=15)):
            if n > 400 or len(out) >= limite:
                break
            name = (c.Name or "").strip()
            if c.ControlTypeName == "TextControl" and len(name) <= 120 and any(ch.isalnum() for ch in name) and name not in out:
                out.append(name)
    return out


def elenco_testuale(els, txt=()):
    righe = [f"#{i} {NOMI_TIPO.get(e['tipo'], e['tipo'].lower())} «{e['nome']}»" + (" (password: non scriverci)" if e["password"] else "")
             for i, e in enumerate(els, 1)]
    if txt:
        righe.append("Testi visibili: " + " | ".join(txt))
    return "\n".join(righe) if righe else "(nessun elemento con un nome: usa la schermata)"


# ---------------------------------------------------------------- comandi istantanei (senza AI)
def _ora():
    n = datetime.now()
    giorni = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"]
    return f"Sono le {n:%H:%M} di {giorni[n.weekday()]} {n.day}/{n.month}."


def _media(key, volte=1):
    from pynput import keyboard
    k = keyboard.Controller()
    for _ in range(volte):
        k.press(key)
        k.release(key)
        time.sleep(0.03)


def _blocca():
    if WIN:
        ctypes.windll.user32.LockWorkStation()
    return "PC bloccato."


def istantaneo(testo, apri=None):
    """Se il testo è un comando semplice lo esegue subito e restituisce la risposta, altrimenti None."""
    from pynput.keyboard import Key
    t = testo.strip().lower().rstrip(".!?")
    t = re.sub(r"^(ares[, ]+)", "", t)
    if re.fullmatch(r"(che ore sono|che ora è|ora|che giorno è( oggi)?)", t):
        return _ora()
    if re.fullmatch(r"(alza|aumenta) (il )?volume|volume (su|più alto)", t):
        _media(Key.media_volume_up, 5)
        return "Volume alzato."
    if re.fullmatch(r"(abbassa|diminuisci) (il )?volume|volume (giù|giu|più basso)", t):
        _media(Key.media_volume_down, 5)
        return "Volume abbassato."
    if re.fullmatch(r"(togli (l')?audio|muto|silenzio|metti (in )?muto|riattiva (l')?audio)", t):
        _media(Key.media_volume_mute)
        return "Fatto."
    if re.fullmatch(r"(pausa|play|riprendi|metti in pausa)( (la )?(musica|video|canzone))?", t):
        _media(Key.media_play_pause)
        return "Fatto."
    if re.fullmatch(r"(prossima|avanti|canzone successiva|salta)( canzone)?", t):
        _media(Key.media_next)
        return "Fatto."
    if re.fullmatch(r"(precedente|indietro|canzone precedente)( canzone)?", t):
        _media(Key.media_previous)
        return "Fatto."
    if re.fullmatch(r"blocca (il )?(pc|computer|schermo)", t):
        return _blocca()
    m = re.fullmatch(r"apri (?:il |lo |la |l')?(?:programma |app )?([\w .'-]{2,40})", t)
    if m and apri and not re.search(r"\b(e|poi|dopo|quindi)\b", m.group(1)):
        apri(m.group(1).strip())
        return f"Apro {m.group(1).strip()}."
    return None
