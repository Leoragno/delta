/* Delta: motore autonomo. Sostituisce i servizi di Claude con servizi gratuiti:
   - AI: Google Gemini (piano gratuito, chiave di Google AI Studio)
   - second brain: API di GitHub con un token personale
   - chat salvate: IndexedDB sul dispositivo
   - voce: sintesi e riconoscimento vocale del browser
   - Gmail e Calendar (facoltativi): Google OAuth
   Le chiavi restano solo su questo dispositivo (localStorage). */
(() => {
'use strict';
const VERSION = '2027.01.02-0442';
window.DELTA_VERSION = VERSION;
const CFG = 'delta-cfg';
const cfg = (() => { try { return JSON.parse(localStorage.getItem(CFG)) || {}; } catch { return {}; } })();
const saveCfg = () => localStorage.setItem(CFG, JSON.stringify(cfg));
const repo = () => { try { return JSON.parse(localStorage.getItem('ares-repo')) || ''; } catch { return ''; } };
const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const err = (msg, code, extra) => Object.assign(new Error(msg), {code}, extra || {});

/* ---------- utilità ---------- */
const blobB64 = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = ko; r.readAsDataURL(b); });
const utf8B64 = s => { const by = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < by.length; i += 0x8000) bin += String.fromCharCode.apply(null, by.subarray(i, i + 0x8000)); return btoa(bin); };
const b64url = s => utf8B64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function toWav(blob) {
  /* Gemini capisce WAV con certezza: converto il vocale (webm/mp4) in WAV mono 16 kHz */
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return blob;
  const ac = new AC();
  try {
    const buf = await new Promise((ok, ko) => { blob.arrayBuffer().then(ab => { const p = ac.decodeAudioData(ab, ok, ko); if (p?.then) p.then(ok, ko); }, ko); });
    const rate = 16000, n = Math.ceil(buf.duration * rate);
    const oc = new OfflineAudioContext(1, Math.max(n, 1), rate);
    const src = oc.createBufferSource(); src.buffer = buf; src.connect(oc.destination); src.start();
    const pcm = (await oc.startRendering()).getChannelData(0);
    const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, rate, true);
    out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new Blob([out], {type:'audio/wav'});
  } catch { return blob; } finally { ac.close?.(); }
}

/* ---------- AI: Google Gemini ---------- */
const GEM = 'https://generativelanguage.googleapis.com/v1beta';
/* registro degli ultimi errori di Gemini (si vede in «Prova l'AI») */
function logErr(path, what) {
  try {
    const l = JSON.parse(localStorage.getItem('delta-log') || '[]');
    l.unshift({t:Date.now(), m:(path.match(/models\/([^:?]+)/) || [])[1] || path.split('?')[0], e:what});
    localStorage.setItem('delta-log', JSON.stringify(l.slice(0, 15)));
  } catch {}
}
function lastErrs(n = 5) {
  try { return JSON.parse(localStorage.getItem('delta-log') || '[]').slice(0, n).map(x => `${new Date(x.t).toLocaleString('it-IT', {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'})} ${x.m}: ${x.e}`); } catch { return []; }
}
async function gem(path, body, signal) {
  let r, j;
  /* ogni richiesta ha un tempo massimo: se Gemini non risponde, si passa al modello dopo invece di restare appesi */
  const tc = new AbortController(), onAb = () => tc.abort(); signal?.addEventListener('abort', onAb);
  const timer = setTimeout(() => tc.abort(), body ? 75000 : 20000);
  try {
    r = await fetch(`${GEM}/${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(cfg.gemini || '')}`,
      {method:body ? 'POST' : 'GET', headers:body ? {'Content-Type':'application/json'} : {}, body:body ? JSON.stringify(body) : undefined, signal:tc.signal});
    j = await r.json().catch(() => ({}));
  } catch (e) {
    if (signal?.aborted) throw e;
    if (tc.signal.aborted) { logErr(path, 'tempo scaduto'); throw err(`Gemini non ha risposto entro ${body ? 75 : 20} secondi`, 'timeout', {status:504}); }
    logErr(path, 'rete: ' + (e?.message || e)); throw err('non riesco a raggiungere Gemini: controlla la connessione', 'offline');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAb); }
  if (!r.ok) gemFail(path, r, j);
  return j;
}
function gemFail(path, r, j) {
  {
    const m = j?.error?.message || '';
    logErr(path, r.status + ' ' + m.slice(0, 160));
    const det = j?.error?.details || [];
    const wait = parseFloat(det.find(d => d.retryDelay)?.retryDelay) || 0;
    const daily = det.some(d => (d.violations || []).some(v => /PerDay/i.test(v.quotaId || ''))) || /per day|PerDay/i.test(m);
    if (r.status === 429) throw err(/limit: 0/.test(m) ? 'questo modello di Gemini non è gratuito con la tua chiave' : daily ? 'limite gratuito di Gemini finito per oggi' : 'limite gratuito di Gemini raggiunto per questo minuto', 'rate_limited', {status:429, wait, daily, raw:m});
    if (/API key|API_KEY/i.test(m) && (r.status === 400 || r.status === 403)) throw err('la chiave di Gemini non è valida: controllala in Impostazioni → Connessioni', 'bad_key', {status:r.status, raw:m});
    throw err(`Gemini ha risposto con un errore (${r.status}${m ? ': ' + m.slice(0, 200) : ''})`, 'http', {status:r.status, raw:m});
  }
}
/* streaming: il testo compare mentre Gemini lo scrive; il tempo massimo vale tra un pezzo e l'altro */
async function gemStream(model, body, signal, onText) {
  const path = `models/${model}:streamGenerateContent`;
  const tc = new AbortController(), onAb = () => tc.abort(); signal?.addEventListener('abort', onAb);
  let timer; const arm = ms => { clearTimeout(timer); timer = setTimeout(() => tc.abort(), ms); };
  arm(75000);
  const parts = []; let text = '', last = null;
  try {
    let r;
    {
      r = await fetch(`${GEM}/${path}?alt=sse&key=${encodeURIComponent(cfg.gemini || '')}`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal:tc.signal});
    }
    if (!r.ok) gemFail(path, r, await r.json().catch(() => ({})));
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) {
      const {value, done} = await rd.read();
      if (done) break;
      arm(45000);
      buf += dec.decode(value, {stream:true});
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0 || (i = buf.indexOf('\r\n\r\n')) >= 0) {
        const ev = buf.slice(0, i); buf = buf.slice(i).replace(/^(\r?\n)+/, '');
        const data = ev.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
        if (!data) continue;
        let j; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) gemFail(path, {status:j.error.code || 500}, j);
        last = j;
        for (const p of j?.candidates?.[0]?.content?.parts || []) {
          const prev = parts[parts.length - 1];
          if (p.text != null && !p.thought && !p.functionCall && prev && prev.text != null && !prev.thought && !prev.functionCall) {
            prev.text += p.text; if (p.thoughtSignature) prev.thoughtSignature = p.thoughtSignature;
          } else parts.push({...p});
          if (p.text && !p.thought) { text += p.text; try { onText?.({text}); } catch {} }
        }
      }
    }
  } catch (e) {
    if (typeof e.code === 'string') throw e; /* errori già spiegati (limite, chiave…); quelli del browser hanno un codice numerico */
    if (signal?.aborted) throw e;
    if (tc.signal.aborted) { logErr(path, 'tempo scaduto'); throw err('Gemini non ha risposto in tempo', 'timeout', {status:504}); }
    logErr(path, 'rete: ' + (e?.message || e)); throw err('non riesco a raggiungere Gemini: controlla la connessione', 'offline');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAb); }
  const cand = last?.candidates?.[0] || {};
  return {...(last || {}), candidates:[{...cand, content:{role:'model', parts}}]};
}
let MODELS = null;
async function models() {
  if (MODELS) return MODELS;
  try { const c = JSON.parse(localStorage.getItem('delta-models')); if (c && Date.now() - c.at < 3 * 864e5 && c.key === (cfg.gemini || '').slice(-6)) return MODELS = c; } catch {}
  let names = [];
  try { names = ((await gem('models?pageSize=1000')).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, '')); } catch {}
  const bad = /preview|exp|tts|image|live|audio|thinking|embed|learnlm|gemma|vision|computer/;
  const best = re => names.filter(n => re.test(n) && !bad.test(n)).sort((a, b) => parseFloat(b.match(/\d+(\.\d+)?/)?.[0] || 0) - parseFloat(a.match(/\d+(\.\d+)?/)?.[0] || 0))[0];
  const flash = (names.includes('gemini-flash-latest') && 'gemini-flash-latest') || best(/^gemini-[\d.]+-flash$/) || 'gemini-2.5-flash';
  const lite = (names.includes('gemini-flash-lite-latest') && 'gemini-flash-lite-latest') || best(/^gemini-[\d.]+-flash-lite$/) || flash;
  MODELS = {flash, lite, at:Date.now(), key:(cfg.gemini || '').slice(-6)};
  if (names.length) localStorage.setItem('delta-models', JSON.stringify(MODELS));
  return MODELS;
}
const TYPES = {string:'STRING', number:'NUMBER', integer:'INTEGER', boolean:'BOOLEAN', array:'ARRAY', object:'OBJECT'};
function schema(s) {
  if (!s || typeof s !== 'object') return undefined;
  const o = {};
  if (s.type) o.type = TYPES[s.type] || String(s.type).toUpperCase();
  if (s.description) o.description = s.description;
  if (Array.isArray(s.enum)) o.enum = s.enum.map(String);
  if (s.items) o.items = schema(s.items);
  if (s.properties) { o.properties = {}; for (const [k, v] of Object.entries(s.properties)) o.properties[k] = schema(v); }
  if (Array.isArray(s.required) && s.required.length) o.required = s.required;
  return o;
}
const shrinkRes = v => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? null); return s.length > 30000 ? s.slice(0, 30000) + '… (troncato)' : s; };
const NOTHINK = {}; /* modelli che non accettano il ragionamento ridotto */
async function gen(model, contents, extra, signal, onText, tier) {
  let body = {contents, ...extra};
  /* i modelli recenti «ragionano» a lungo prima di rispondere: per le risposte normali basta poco */
  if (tier !== 'complex' && /flash/.test(model) && !NOTHINK[model])
    body = {...body, generationConfig:{...(body.generationConfig || {}), thinkingConfig:{thinkingBudget:0}}};
  try { return onText ? await gemStream(model, body, signal, onText) : await gem(`models/${model}:generateContent`, body, signal); }
  catch (e) {
    if (e.status === 400 && /thinking/i.test(e.raw || '') && !NOTHINK[model]) { NOTHINK[model] = true; return gen(model, contents, extra, signal, onText, tier); }
    throw e;
  }
}
const GOOD = {}, SLEEP = ms => new Promise(ok => setTimeout(ok, ms));
async function call(tier, contents, extra, signal, onText) {
  if (FORCE_OR || !cfg.gemini || (cfg.openrouter && Date.now() < GEM_PAUSE)) return orCall(contents, extra, signal, onText);
  try { return await geminiCall(tier, contents, extra, signal, onText); }
  catch (e) {
    /* Gemini finito o occupato: per un po' vado dritto sulla riserva invece di riprovare tutti i modelli a ogni passo */
    if (cfg.openrouter && e.status === 429) GEM_PAUSE = Date.now() + (/oggi/.test(e.message) ? 3600e3 : 60e3);
    /* Gemini occupato, finito o lento: se c'è la chiave di OpenRouter, provo la riserva gratuita */
    if (!cfg.openrouter || signal?.aborted || e.code === 'bad_key' || !(e.status === 429 || e.status >= 500 || e.code === 'timeout' || e.code === 'offline')) throw e;
    try { return await orCall(contents, extra, signal, onText); }
    catch (x) { if (x.code === 'no_audio') throw e; x.message = `${e.message}; e anche la riserva: ${x.message}`; throw x; }
  }
}
async function geminiCall(tier, contents, extra, signal, onText) {
  /* prova i modelli gratuiti uno dopo l'altro: se uno è occupato, finito o non esiste, passa al successivo */
  const m = await models(), q = tier === 'quick';
  const chain = [...new Set([GOOD[q], ...(q ? [m.lite, m.flash] : [m.flash, m.lite]), 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].filter(Boolean))];
  let last, gone, wait = 0, daily = true;
  for (let round = 0; round < 2; round++) {
    for (const model of chain) {
      try { const j = await gen(model, contents, extra, signal, onText, tier); GOOD[q] = model; window.DELTA_MODEL = model; return j; }
      catch (e) {
        if (signal?.aborted || e.code === 'bad_key' || (e.code === 'offline' && (navigator.onLine === false || document.hidden))) throw e;
        if (e.code === 'offline') { last = e; continue; } /* rete caduta un attimo: provo subito il modello dopo */
        if (!(e.status === 429 || e.status >= 500 || e.status === 404 || (e.status === 400 && /model|not supported|not found/i.test(e.raw || '')))) throw e;
        /* modello spento da Google: lo salto, senza coprire l'errore vero degli altri (limite finito, occupato) */
        if (e.status === 404 || e.status === 400) { if (!last) gone = e; if (GOOD[q] === model) delete GOOD[q]; continue; }
        last = e; if (e.wait) wait = Math.max(wait, e.wait); if (e.status === 429) { if (!e.daily) daily = false; } else daily = false; if (GOOD[q] === model) delete GOOD[q];
      }
    }
    /* tutti occupati: aspetto quanto chiede Google (max 20 s) e riprovo una volta */
    if (round === 0 && last?.status === 429 && !last.daily && !cfg.openrouter) await SLEEP(Math.min(Math.max(wait, 4), 20) * 1000); else break;
  }
  last = last || gone;
  if (last && last.status === 429 && daily) last.message = 'limite gratuito di Gemini finito per oggi su tutti i modelli: riparte domani (alle 9 circa, ora italiana)';
  throw last;
}
/* ---------- riserva gratuita: OpenRouter (solo modelli gratuiti «:free») ---------- */
const OR = 'https://openrouter.ai/api/v1';
let FORCE_OR = false, ORM = null, GEM_PAUSE = 0;
const OR_FALLBACK = ['~z-ai/glm-latest:free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free'];
async function orModels() {
  if (ORM) return ORM;
  try { const c = JSON.parse(localStorage.getItem('delta-ormodels')); if (c && Date.now() - c.at < 864e5) return ORM = c; } catch {}
  let list = [];
  try {
    const r = await fetch(OR + '/models', {signal:AbortSignal.timeout?.(15000)});
    const d = (await r.json()).data || [];
    /* i migliori per primi; esclusi i modelli minuscoli o fatti solo per chiamare strumenti */
    const W = [[/glm/i, 50], [/nemotron-3-ultra|ultra/i, 45], [/gemma-4-31b|gemma-[5-9]/i, 40], [/super-vl|super/i, 38], [/deepseek|qwen|kimi|llama-4|gpt-oss|mistral-(medium|large)/i, 35], [/intellect/i, 25], [/lightning|gemma/i, 20]];
    const tiny = /\b(?:0?\.\d|[1-7](?:\.\d)?)b\b|nano|toolcall|lfm/i;
    list = d.filter(m => /:free$/.test(m.id) && !tiny.test(m.id) && (m.supported_parameters || []).includes('tools') && (m.context_length || 0) >= 32000)
      .map(m => ({id:m.id, img:(m.architecture?.input_modalities || []).includes('image'), s:(W.find(([re]) => re.test(m.id))?.[1] || 0) * 1e7 + Math.min(m.context_length || 0, 2e5) - (/^~/.test(m.id) ? 1 : 0)}))
      .sort((a, b) => b.s - a.s).slice(0, 5).map(({id, img}) => ({id, img}));
  } catch {}
  ORM = {list:list.length ? list : OR_FALLBACK.map(id => ({id, img:false})), at:Date.now()};
  if (list.length) localStorage.setItem('delta-ormodels', JSON.stringify(ORM));
  return ORM;
}
const lowSchema = s => !s || typeof s !== 'object' ? s : Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'type' ? String(v).toLowerCase() : k === 'properties' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, lowSchema(b)])) : k === 'items' ? lowSchema(v) : v]));
function toOpenAI(contents, extra, img) {
  const msgs = [], ids = [];
  contents.forEach((c, i) => {
    const ps = c.parts || [];
    if (c.role === 'model') {
      const calls = ps.filter(p => p.functionCall).map((p, k) => ({id:p.functionCall.id || `c${i}_${k}`, type:'function', function:{name:p.functionCall.name, arguments:JSON.stringify(p.functionCall.args || {})}}));
      ids.length = 0; ids.push(...calls);
      msgs.push({role:'assistant', content:ps.filter(p => p.text && !p.thought).map(p => p.text).join('') || null, ...(calls.length ? {tool_calls:calls} : {})});
      return;
    }
    const resp = ps.filter(p => p.functionResponse);
    resp.forEach((p, k) => {
      const hit = ids.find(x => x.function.name === p.functionResponse.name && !x.used) || ids[k] || {id:'c' + k};
      hit.used = true;
      msgs.push({role:'tool', tool_call_id:hit.id, content:JSON.stringify(p.functionResponse.response ?? null)});
    });
    const rest = ps.filter(p => !p.functionResponse);
    if (!rest.length) return;
    if (rest.some(p => p.inlineData && /^audio/.test(p.inlineData.mimeType))) throw err('la riserva non sente i vocali', 'no_audio');
    const content = [];
    for (const p of rest) {
      if (p.text) content.push({type:'text', text:p.text});
      else if (p.inlineData) content.push(img ? {type:'image_url', image_url:{url:`data:${p.inlineData.mimeType};base64,${p.inlineData.data}`}} : {type:'text', text:'[foto allegata: il modello di riserva non vede le immagini]'});
    }
    msgs.push({role:'user', content:content.every(x => x.type === 'text') ? content.map(x => x.text).join('\n') : content});
  });
  const body = {messages:msgs, temperature:extra?.generationConfig?.temperature ?? 0.7};
  const decl = extra?.tools?.[0]?.functionDeclarations || [];
  if (decl.length) body.tools = decl.map(d => ({type:'function', function:{name:d.name, description:d.description || '', parameters:lowSchema(d.parameters) || {type:'object', properties:{}}}}));
  return body;
}
function fromOpenAI(j) {
  const m = j?.choices?.[0]?.message || {};
  const parts = [];
  if (m.content) parts.push({text:typeof m.content === 'string' ? m.content : m.content.map(x => x.text || '').join('')});
  for (const t of m.tool_calls || []) { let args = {}; try { args = JSON.parse(t.function?.arguments || '{}'); } catch {} parts.push({functionCall:{name:t.function?.name, args, id:t.id}}); }
  return {candidates:[{content:{role:'model', parts}, finishReason:j?.choices?.[0]?.finish_reason}]};
}
async function orCall(contents, extra, signal, onText) {
  if (!cfg.openrouter) throw err('manca la chiave di OpenRouter', 'bad_key');
  const {list} = await orModels();
  const needImg = contents.some(c => (c.parts || []).some(p => p.inlineData && /^image/.test(p.inlineData.mimeType)));
  const chain = [...list.filter(m => !needImg || m.img), ...list.filter(m => needImg && !m.img)];
  let last;
  for (const m of chain) {
    const body = {...toOpenAI(contents, extra, m.img), model:m.id};
    const tc = new AbortController(), onAb = () => tc.abort(); signal?.addEventListener('abort', onAb);
    const timer = setTimeout(() => tc.abort(), 90000);
    try {
      const r = await fetch(OR + '/chat/completions', {method:'POST', signal:tc.signal, headers:{'Content-Type':'application/json', Authorization:'Bearer ' + cfg.openrouter, 'HTTP-Referer':location.origin, 'X-Title':'Delta'}, body:JSON.stringify(body)});
      const j = await r.json().catch(() => ({}));
      const msg = j?.error?.message || '';
      if (!r.ok || j.error) {
        logErr('openrouter/' + m.id, (r.status || j.error?.code) + ' ' + msg.slice(0, 160));
        if (r.status === 401) throw err('la chiave di OpenRouter non è valida: controllala in Impostazioni → Connessioni', 'bad_key', {status:401});
        last = err(r.status === 429 ? 'limite gratuito di OpenRouter raggiunto (50 richieste al giorno senza credito)' : `OpenRouter: ${msg || r.status}`, r.status === 429 ? 'rate_limited' : 'http', {status:r.status || 500});
        continue;
      }
      const out = fromOpenAI(j);
      const t = textOf(out.candidates[0]); if (t) try { onText?.({text:t}); } catch {}
      window.DELTA_MODEL = 'OpenRouter ' + m.id;
      return out;
    } catch (e) {
      if (e.code === 'bad_key' || signal?.aborted) throw e;
      logErr('openrouter/' + m.id, tc.signal.aborted ? 'tempo scaduto' : 'rete: ' + (e?.message || e));
      last = err(tc.signal.aborted ? 'OpenRouter non ha risposto in tempo' : 'non riesco a raggiungere OpenRouter', tc.signal.aborted ? 'timeout' : 'offline', {status:504});
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAb); }
  }
  throw last || err('nessun modello gratuito disponibile su OpenRouter', 'http');
}
const textOf = c => (c?.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('');
function blocked(j) {
  const why = j?.promptFeedback?.blockReason || j?.candidates?.[0]?.finishReason;
  return err(why === 'SAFETY' || why ? `Gemini non ha risposto (${why})` : 'Gemini non ha dato una risposta', 'empty');
}
async function sample(prompt, opts = {}) {
  const parts = [{text:String(prompt)}];
  for (const b of opts.images || []) parts.push({inlineData:{mimeType:b.type || 'image/jpeg', data:await blobB64(b)}});
  for (const b of opts.audio || []) { const w = await toWav(b); parts.push({inlineData:{mimeType:w.type || 'audio/wav', data:await blobB64(w)}}); }
  const contents = [{role:'user', parts}];
  const tools = opts.tools || [], byName = Object.fromEntries(tools.map(t => [t.name, t]));
  const extra = {generationConfig:{temperature:opts.modelTier === 'complex' ? 0.6 : 0.8, ...(opts.json ? {responseMimeType:'application/json'} : {})}};
  if (tools.length) extra.tools = [{functionDeclarations:tools.map(t => {
    const p = schema(t.inputSchema); const d = {name:t.name, description:t.description || ''};
    if (p && p.properties && Object.keys(p.properties).length) d.parameters = p;
    return d;
  })}];
  for (let step = 0; step < 10; step++) {
    let j;
    try { j = await call(opts.modelTier, contents, extra, opts.signal, opts.onText); }
    catch (e) {
      if (step === 0 && extra.tools && e.status === 400) { console.warn('Gemini rifiuta gli strumenti:', e.raw); delete extra.tools; j = await call(opts.modelTier, contents, extra, opts.signal, opts.onText); }
      else throw e;
    }
    const cand = j?.candidates?.[0];
    if (!cand?.content?.parts) throw blocked(j);
    const calls = cand.content.parts.filter(p => p.functionCall);
    if (!calls.length) { const text = textOf(cand); if (!text.trim() && step === 0 && !tools.length) throw blocked(j); return {text}; }
    contents.push(cand.content);
    const out = [];
    for (const p of calls) {
      const f = p.functionCall, t = byName[f.name];
      let res;
      try { res = t ? await t.execute(f.args || {}) : 'strumento sconosciuto'; } catch (e) { res = {errore:String(e?.message || e)}; }
      if (opts.signal?.aborted) throw err('fermato', 'aborted');
      out.push({functionResponse:{name:f.name, ...(f.id ? {id:f.id} : {}), response:{risultato:shrinkRes(res)}}});
    }
    contents.push({role:'user', parts:out});
  }
  const last = await call(opts.modelTier, [...contents, {role:'user', parts:[{text:'Basta strumenti: rispondi ora con quello che hai, senza chiamarne altri.'}]}], extra, opts.signal);
  if (!textOf(last?.candidates?.[0]).trim()) return {text:'Ho fatto troppe ricerche senza arrivare a una risposta: riformula la domanda in modo più preciso.'};
  return {text:textOf(last?.candidates?.[0])};
}
sample.json = async (prompt, opts = {}) => {
  const r = await sample(prompt, {...opts, tools:undefined, json:true});
  const t = (r.text || '').replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  try { return JSON.parse(t); } catch { const m = t.match(/\{[\s\S]*\}/); if (m) return JSON.parse(m[0]); throw err('risposta non in JSON', 'bad_json'); }
};
sample.limits = async () => ({images:true, audio:true});
sample.transcribe = async blob => {
  const r = await sample('Trascrivi parola per parola questo messaggio vocale, nella sua lingua (di solito italiano). Scrivi solo il testo detto, senza commenti. Se non si sente nessuna parola, rispondi con una riga vuota.', {audio:[blob], modelTier:'quick'});
  return (r.text || '').trim();
};

/* ---------- second brain: API di GitHub ---------- */
const enc = p => String(p || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
async function gh(path, opt = {}) {
  let r;
  try {
    r = await fetch('https://api.github.com' + path, {...opt, cache:'no-store', headers:{Accept:'application/vnd.github+json', Authorization:'Bearer ' + cfg.gh, 'X-GitHub-Api-Version':'2022-11-28', ...(opt.body ? {'Content-Type':'application/json'} : {})}});
  } catch { throw err('non riesco a raggiungere GitHub: controlla la connessione', 'offline'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401) throw err('il token di GitHub non è valido o è scaduto: rinnovalo in Impostazioni → Connessioni', 'bad_token', {status:401});
    if (r.status === 403) throw err('il token di GitHub non ha il permesso per questa operazione (serve Contents: lettura e scrittura)', 'forbidden', {status:403});
    if (r.status === 404) throw err('non trovato (404)', 'not_found', {status:404});
    throw err(`GitHub: ${j.message || r.status}`, 'http', {status:r.status});
  }
  return j;
}
async function ghRead({owner, repo, path}) {
  const j = await gh(`/repos/${owner}/${repo}/contents/${enc(path)}`);
  return {content:j};
}
async function ghWrite({owner, repo, path, content, message}) {
  const url = `/repos/${owner}/${repo}/contents/${enc(path)}`;
  for (let i = 0; i < 3; i++) {
    let sha;
    try { sha = (await gh(url)).sha; } catch (e) { if (e.status !== 404) throw e; }
    try { return await gh(url, {method:'PUT', body:JSON.stringify({message:message || `delta: aggiorna ${path}`, content:utf8B64(String(content)), ...(sha ? {sha} : {})})}); }
    catch (e) { if (e.status !== 409 && e.status !== 422 || i === 2) throw e; }
  }
}

/* ---------- Gmail e Calendar (facoltativi) ---------- */
const GSCOPE = 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/calendar.readonly';
const gTok = () => { try { const t = JSON.parse(localStorage.getItem('delta-gtok')); return t && t.exp > Date.now() + 60000 ? t.tok : null; } catch { return null; } };
function gsi() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => ko(err('non riesco a caricare l\'accesso Google')); document.head.appendChild(s); });
}
async function googleLogin() {
  if (!cfg.gclient) throw err('manca il Client ID di Google');
  await gsi();
  return new Promise((ok, ko) => {
    const c = google.accounts.oauth2.initTokenClient({client_id:cfg.gclient, scope:GSCOPE, callback:r => {
      if (r.error || !r.access_token) return ko(err('accesso a Google non riuscito: ' + (r.error_description || r.error || '')));
      localStorage.setItem('delta-gtok', JSON.stringify({tok:r.access_token, exp:Date.now() + (r.expires_in || 3600) * 1000})); ok();
    }, error_callback:e => ko(err('accesso a Google annullato (' + (e?.type || 'errore') + ')'))});
    c.requestAccessToken({prompt:''});
  });
}
async function gapi(url, opt = {}) {
  const t = gTok();
  if (!t) throw err(cfg.gclient ? 'l\'accesso a Google è scaduto: apri Impostazioni → Connessioni e tocca «Collega Google» (dura un\'ora)' : 'Gmail e Calendar non sono collegati in Delta: si collegano da Impostazioni → Connessioni', 'google_off');
  const r = await fetch(url, {...opt, headers:{Authorization:'Bearer ' + t, ...(opt.body ? {'Content-Type':'application/json'} : {})}});
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { localStorage.removeItem('delta-gtok'); throw err('l\'accesso a Google è scaduto: ricollegalo da Impostazioni → Connessioni', 'google_off'); }
  if (!r.ok) throw err('Google: ' + (j?.error?.message || r.status));
  return j;
}
const GM = 'https://gmail.googleapis.com/gmail/v1/users/me';
async function gmailFetch({query, max_results}) {
  const l = await gapi(`${GM}/messages?maxResults=${max_results || 15}&q=${encodeURIComponent(query || 'in:inbox')}`);
  const messages = await Promise.all((l.messages || []).map(async ({id}) => {
    const m = await gapi(`${GM}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
    const h = n => (m.payload?.headers || []).find(x => x.name.toLowerCase() === n)?.value || '';
    return {sender:h('from'), subject:h('subject'), messageTimestamp:new Date(+m.internalDate).toISOString(), preview:{body:m.snippet || ''}, labelIds:m.labelIds, display_url:`https://mail.google.com/mail/u/0/#all/${id}`};
  }));
  return {messages};
}
async function gmailDraft({recipient_email, subject, body}) {
  const enc8 = s => `=?UTF-8?B?${utf8B64(s)}?=`;
  const raw = [`To: ${recipient_email}`, `Subject: ${enc8(subject || '')}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', utf8B64(body || '')].join('\r\n');
  return gapi(`${GM}/drafts`, {method:'POST', body:JSON.stringify({message:{raw:b64url(raw)}})}).then(() => ({ok:true}));
}
async function calList(a) {
  const q = new URLSearchParams({timeMin:a.timeMin, timeMax:a.timeMax, singleEvents:'true', orderBy:'startTime', timeZone:a.timeZone || 'Europe/Rome', maxResults:'100'});
  return gapi(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(a.calendarId || 'primary')}/events?${q}`);
}

/* ---------- connettori: stessa forma delle risposte di Composio ---------- */
const TOOLS = {
  GITHUB_GET_REPOSITORY_CONTENT:ghRead,
  GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS:ghWrite,
  GMAIL_FETCH_EMAILS:gmailFetch,
  GMAIL_CREATE_EMAIL_DRAFT:gmailDraft,
  GOOGLECALENDAR_EVENTS_LIST:calList,
  GOOGLECALENDAR_LIST_CALENDARS:() => gapi('https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader'),
};
const mcp = {async callTool(server, tool, args) {
  const t = args?.tools?.[0], f = TOOLS[t?.tool_slug];
  let response;
  if (!f) response = {successful:false, error:'strumento non disponibile in Delta: ' + t?.tool_slug};
  else try { response = {successful:true, data:await f(t.arguments || {})}; } catch (e) { response = {successful:false, error:String(e?.message || e)}; }
  return {payload:{data:{results:[{response}]}}};
}};

/* ---------- chat salvate: IndexedDB sul dispositivo ---------- */
let dbp = null;
const idb = () => dbp || (dbp = new Promise((ok, ko) => {
  const r = indexedDB.open('delta', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('docs');
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
}));
const tx = async (mode, fn) => { const d = await idb(); return new Promise((ok, ko) => { const t = d.transaction('docs', mode); const s = t.objectStore('docs'); let out; Promise.resolve(fn(s)).then(v => out = v); t.oncomplete = () => ok(out); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error || err('spazio esaurito', 'quota_exceeded')); }); };
const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const listeners = new Map();
const K = (col, id) => col + '\u0001' + id;
async function emit(col) {
  for (const l of listeners.get(col) || []) l();
}
function collection(col) {
  const docRef = id => ({
    id,
    async set(data) { await tx('readwrite', s => s.put(data, K(col, id))); emit(col); },
    async update(p) { await tx('readwrite', async s => { const v = await req(s.get(K(col, id))); if (v) s.put({...v, ...p}, K(col, id)); }); emit(col); },
    async delete() { await tx('readwrite', s => s.delete(K(col, id))); emit(col); },
    async get() { const v = await tx('readonly', s => req(s.get(K(col, id)))); return {id, exists:!!v, data:() => v}; },
  });
  const query = (field, dir, n) => ({
    orderBy:(f, d) => query(f, d || 'asc', n), limit:x => query(field, dir, x),
    onSnapshot(cb, onErr) {
      let alive = true;
      const run = async () => {
        try {
          const all = await tx('readonly', s => Promise.all([req(s.getAll(IDBKeyRange.bound(col + '\u0001', col + '\u0001￿'))), req(s.getAllKeys(IDBKeyRange.bound(col + '\u0001', col + '\u0001￿')))]));
          let rows = all[1].map((k, i) => ({id:String(k).split('\u0001')[1], v:all[0][i]}));
          if (field) rows.sort((a, b) => ((a.v[field] > b.v[field]) - (a.v[field] < b.v[field])) * (dir === 'desc' ? -1 : 1));
          if (n) rows = rows.slice(0, n);
          if (alive) cb({docs:rows.map(r => ({id:r.id, data:() => r.v})), metadata:{fromCache:false}});
        } catch (e) { onErr?.(e); }
      };
      if (!listeners.has(col)) listeners.set(col, new Set());
      listeners.get(col).add(run); run();
      return () => { alive = false; listeners.get(col)?.delete(run); };
    },
  });
  return {
    async add(data) { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); await docRef(id).set(data); return {id}; },
    doc:docRef, ...query(null, 'asc', 0),
  };
}
const db = {doc:path => ({collection:name => collection(path + '/' + name)}), collection};
navigator.storage?.persist?.().catch(() => {});

/* ---------- voce del browser ---------- */
const tts = window.speechSynthesis ? (() => {
  let token = 0;
  const pick = () => { const v = speechSynthesis.getVoices().filter(x => /^it/i.test(x.lang)); return v.find(x => /google|natural|neural|premium|enhanced|alice|federica|elsa|isabella/i.test(x.name)) || v[0] || null; };
  speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => {};
  return {
    speak(text, o = {}) {
      speechSynthesis.cancel(); const my = ++token;
      const parts = String(text).match(/[^.!?…\n]+[.!?…]*|\n+/g)?.map(s => s.trim()).filter(Boolean) || [String(text)];
      const chunks = []; for (const p of parts) { if (chunks.length && (chunks[chunks.length - 1] + ' ' + p).length < 220) chunks[chunks.length - 1] += ' ' + p; else chunks.push(p); }
      return chunks.reduce((pr, c) => pr.then(() => my !== token ? null : new Promise((ok, ko) => {
        const u = new SpeechSynthesisUtterance(c); u.lang = 'it-IT'; const v = pick(); if (v) u.voice = v; u.rate = o.rate || 1;
        u.onend = () => ok(); u.onerror = e => (e.error === 'interrupted' || e.error === 'canceled') ? ok() : ko(err('voce non disponibile', e.error));
        speechSynthesis.speak(u);
      })), Promise.resolve());
    },
    stop() { token++; speechSynthesis.cancel(); },
  };
})() : null;

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const dictation = SR ? (() => {
  const fin = [], par = [], st = []; let r = null, stopWait = null;
  return {
    /* sul telefono il microfono non si può usare insieme alla registrazione: lì trascrive Gemini */
    solo:mobile,
    onFinal:f => fin.push(f), onPartial:f => par.push(f), onState:f => st.push(f),
    start() {
      return new Promise((ok, ko) => {
        try { r?.abort(); } catch {}
        const me = r = new SR(); let started = false;
        me.lang = 'it-IT'; me.continuous = !mobile; me.interimResults = true;
        me.onstart = () => { started = true; st.forEach(f => f({state:'listening'})); ok(); };
        me.onresult = e => { let a = '', b = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) a += x[0].transcript; else b += x[0].transcript; } if (a.trim()) fin.forEach(f => f({text:a.trim()})); par.forEach(f => f({text:b})); };
        me.onerror = e => { if (!started) ko(err('microfono non disponibile', e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'not_granted' : e.error)); };
        me.onend = () => { if (r === me) r = null; st.forEach(f => f({state:'idle'})); stopWait?.(); stopWait = null; if (!started) ko(err('microfono non disponibile', 'ended')); };
        try { me.start(); } catch (e) { ko(err('microfono non disponibile', 'busy')); }
      });
    },
    stop() { return new Promise(ok => { if (!r) return ok(); stopWait = ok; try { r.stop(); } catch { ok(); } setTimeout(ok, 2500); }); },
  };
})() : null;

/* ---------- impostazioni: connessioni ---------- */
(() => {
  const m = location.hash.match(/^#collega=([A-Za-z0-9_-]+)$/);
  if (!m) return;
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
    const cur = repo();
    const ask = `Collegare Delta con le chiavi di questo link?\n\nSecond brain: ${d.repo}${cur && cur !== d.repo ? `\n(ATTENZIONE: ora sei collegato a ${cur}. Se il link non l'hai creato tu, premi Annulla.)` : ''}`;
    if (d.gemini && d.gh && /^[\w.-]+\/[\w.-]+$/.test(d.repo || '') && confirm(ask)) {
      Object.assign(cfg, {gemini:d.gemini, gh:d.gh, gclient:d.gclient || '', openrouter:d.openrouter || cfg.openrouter || ''}); saveCfg();
      localStorage.setItem('ares-repo', JSON.stringify(d.repo)); localStorage.removeItem('ares-brain');
    }
  } catch {}
  history.replaceState(null, '', location.pathname + location.search);
})();
const ready = () => !!((cfg.gemini || cfg.openrouter) && cfg.gh && repo());
const css = `#dset{position:fixed;inset:0;z-index:999;display:grid;place-items:center;background:var(--bg,#000);color:var(--ink,#fff);overflow:auto;padding:max(20px,env(safe-area-inset-top)) 16px max(20px,env(safe-area-inset-bottom));font:16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
#dset form{width:min(480px,100%);display:flex;flex-direction:column;gap:14px}
#dset h2{margin:0;font-size:26px;letter-spacing:-.02em}#dset p{margin:0;color:var(--ink2,#999);font-size:14.5px}
#dset fieldset{border:0;margin:0;padding:14px;border-radius:16px;background:var(--panel,#1c1c1e);display:flex;flex-direction:column;gap:8px}
#dset legend{float:left;font-weight:600;padding:0;margin-bottom:4px}#dset legend+*{clear:both}
#dset input{font:inherit;width:100%;padding:12px;border-radius:11px;border:1px solid var(--line,#333);background:var(--bg,#000);color:inherit}
#dset a{color:var(--acc,#ff8a1f)}#dset ol{margin:0;padding-left:20px;color:var(--ink2,#999);font-size:13.5px}#dset ol li{margin:2px 0}
#dset .go{font:inherit;font-weight:600;padding:14px;border:0;border-radius:14px;background:var(--acc-ink,#b9530c);color:#fff;cursor:pointer}
#dset .sec{font:inherit;padding:11px;border-radius:12px;border:1px solid var(--line,#333);background:transparent;color:inherit;cursor:pointer}
#dset .msg{min-height:1.4em;font-size:14px;white-space:pre-line;overflow-wrap:anywhere}#dset .msg.bad{color:#ff6b5e}#dset .msg.ok{color:#34c759}
#dset .x{align-self:flex-end;background:none;border:0;color:inherit;font-size:15px;cursor:pointer;padding:6px}
#dset details summary{cursor:pointer;font-weight:600}`;
function setup(first) {
  if (document.getElementById('dset')) return;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'dset';
  const v = k => (cfg[k] || '').replace(/"/g, '&quot;');
  const origin = location.origin;
  el.innerHTML = `<form autocomplete="off">
  ${first ? '' : '<button type="button" class="x" data-x>Chiudi</button>'}
  <h2>${first ? 'Benvenuto in Delta' : 'Connessioni'}</h2>
  <p>Delta usa servizi gratuiti. Le chiavi restano solo su questo dispositivo.</p>
  <fieldset><legend>1 · AI gratuita (Google Gemini)</legend>
   <ol><li>Apri <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> e accedi con Google</li><li>Tocca <b>Create API key</b> e copiala qui</li></ol>
   <input name="gemini" placeholder="Chiave Gemini (inizia con AIza…)" value="${v('gemini')}" spellcheck="false">
   <details ${cfg.openrouter ? 'open' : ''} style="margin-top:10px"><summary style="font-size:14.5px">Riserva gratuita: OpenRouter (consigliata)</summary>
   <p style="margin-top:6px">Quando Gemini è lento o finisce il limite, Delta passa da sola ai modelli gratuiti di OpenRouter (circa 50 richieste al giorno, senza carta).</p>
   <ol><li>Apri <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener">openrouter.ai/settings/keys</a> e accedi (anche con Google)</li><li>Tocca <b>Create API key</b>, nome «Delta», limite di credito <b>0</b>, e copia la chiave (inizia con <b>sk-or-</b>)</li></ol>
   <input name="openrouter" placeholder="Chiave OpenRouter (sk-or-…), facoltativa" value="${v('openrouter')}" spellcheck="false"></details></fieldset>
  <fieldset><legend>2 · Second brain (GitHub)</legend>
   <input name="repo" placeholder="proprietario/second-brain" value="${repo().replace(/"/g, '&quot;')}" spellcheck="false">
   <p><b>Dal telefono (facile):</b> apri <a href="https://github.com/settings/tokens/new?scopes=repo&description=Delta" target="_blank" rel="noopener">questo link</a>: è già tutto compilato. In <b>Expiration</b> scegli <b>No expiration</b> (così non scade mai), scorri in fondo, tocca <b>Generate token</b> e copia il codice che inizia con <b>ghp_</b>.</p>
   <details><summary style="font-weight:400;font-size:13.5px">Metodo più restrittivo (dal PC)</summary><ol><li>Apri <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a></li><li>Nome «Delta», scadenza 1 anno, <b>Only select repositories</b> → il tuo second brain</li><li><b>Permissions → Contents: Read and write</b>, poi Generate token</li></ol></details>
   <input name="gh" placeholder="Token GitHub (ghp_… o github_pat_…)" value="${v('gh')}" spellcheck="false"></fieldset>
  <details ${cfg.gclient ? 'open' : ''}><summary>3 · Gmail e Calendar (facoltativo)</summary><fieldset style="margin-top:8px">
   <p>Serve un Client ID OAuth di Google Cloud (tipo «Applicazione web», origine JavaScript <b>${origin}</b>). L'accesso dura un'ora, poi si ricollega con un tocco.</p>
   <input name="gclient" placeholder="Client ID (…apps.googleusercontent.com)" value="${v('gclient')}" spellcheck="false">
   ${cfg.gclient ? `<button type="button" class="sec" data-g>${gTok() ? 'Google collegato ✓ (ricollega)' : 'Collega Google'}</button>` : ''}
  </fieldset></details>
  ${first || !(cfg.gemini || cfg.openrouter) ? '' : '<fieldset><legend>Controllo dell\'AI</legend><p>Se gli agenti vanno in errore, tocca qui: provo Gemini e ti dico cosa non va.</p><button type="button" class="sec" data-test>Prova l\'AI</button></fieldset>'}
  ${first ? '' : '<fieldset><legend>Ares sul PC (Windows)</legend><p>Ares Desktop vede lo schermo, ti ascolta e usa mouse e tastiera per te. Scaricalo sul PC, aprilo e incolla il link di collegamento qui sotto.</p><a class="sec" style="display:block;text-align:center;text-decoration:none" href="https://github.com/Leoragno/delta/releases/download/ares-desktop/AresDesktop.exe" target="_blank" rel="noopener">Scarica Ares Desktop</a></fieldset>'}
  ${first || !cfg.gh ? '' : '<fieldset><legend>Collega un altro dispositivo</legend><p>Crea un link che collega il PC (o un altro telefono) senza riscrivere niente. Contiene le tue chiavi: mandalo solo a te stesso e non condividerlo.</p><button type="button" class="sec" data-share>Crea il link di collegamento</button></fieldset>'}
  <div class="msg" role="status"></div>
  <button class="go" type="submit">Prova e salva</button>
  <p style="text-align:center;font-size:12.5px">Delta ${VERSION} · si aggiorna da sola</p>
  </form>`;
  document.body.appendChild(el);
  const f = el.querySelector('form'), msg = (t, c = '') => { const m = el.querySelector('.msg'); m.textContent = t; m.className = 'msg ' + c; };
  el.querySelector('[data-x]')?.addEventListener('click', () => el.remove());
  el.querySelector('[data-test]')?.addEventListener('click', async e => {
    const b = e.target; b.disabled = true; const out = [];
    try {
      msg('Provo una risposta semplice…'); MODELS = null; localStorage.removeItem('delta-models');
      const r1 = await sample('Rispondi solo con la parola: ok', {modelTier:'default'}); out.push(`Risposta: ✓ (${window.DELTA_MODEL})`);
      msg('Provo gli strumenti…');
      let used = false;
      const r2 = await sample('Usa lo strumento ora e poi rispondi con una parola.', {tools:[{name:'ora_attuale', description:'Restituisce l\'ora attuale', inputSchema:{type:'object', properties:{fuso:{type:'string', description:'Fuso orario'}}}, execute:async () => { used = true; return new Date().toISOString(); }}]});
      out.push(used ? 'Strumenti: ✓' : 'Strumenti: il modello non li ha usati (' + (r2.text || '').slice(0, 40) + ')');
      if (cfg.openrouter) {
        msg(out.join(' · ') + ' · provo la riserva OpenRouter…');
        FORCE_OR = true; ORM = null; localStorage.removeItem('delta-ormodels');
        try { await sample('Rispondi solo con la parola: ok', {modelTier:'default'}); out.push(`Riserva: ✓ (${window.DELTA_MODEL})`); }
        catch (y) { out.push('Riserva: ' + y.message); }
        finally { FORCE_OR = false; }
      }
      const le = lastErrs(3); msg(out.join(' · ') + '. L\'AI funziona.' + (le.length ? '\n\nErrori recenti:\n' + le.join('\n') : ''), 'ok');
    } catch (x) { out.push('Errore: ' + (x.message || x) + (x.raw && !String(x.message).includes(x.raw.slice(0, 40)) ? ' — ' + x.raw.slice(0, 200) : '')); const le = lastErrs(); msg(out.join(' · ') + (le.length ? '\n\nUltimi errori:\n' + le.join('\n') : ''), 'bad'); }
    finally { b.disabled = false; }
  });
  el.querySelector('[data-share]')?.addEventListener('click', async () => {
    const link = location.origin + location.pathname + '#collega=' + b64url(JSON.stringify({gemini:cfg.gemini, gh:cfg.gh, repo:repo(), gclient:cfg.gclient || '', openrouter:cfg.openrouter || ''}));
    try { if (navigator.share) { await navigator.share({title:'Collega Delta', url:link}); return msg('Aprilo sull\'altro dispositivo: si collega da solo.', 'ok'); } } catch (x) { if (x?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(link); msg('Link copiato: aprilo sull\'altro dispositivo e si collega da solo.', 'ok'); } catch { prompt('Copia questo link e aprilo sull\'altro dispositivo:', link); }
  });
  el.querySelector('[data-g]')?.addEventListener('click', async e => { try { await googleLogin(); e.target.textContent = 'Google collegato ✓'; msg('Google collegato per un\'ora.', 'ok'); } catch (x) { msg(x.message, 'bad'); } });
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f)); for (const k in d) d[k] = String(d[k]).trim();
    if (!d.gemini && !d.openrouter) return msg('Manca la chiave di Gemini.', 'bad');
    if (d.openrouter && !/^sk-or-/.test(d.openrouter)) return msg('La chiave di OpenRouter inizia con sk-or-: ricopiala per intero.', 'bad');
    d.repo = d.repo.replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/, '').replace(/\/+$/, '').split('/').slice(0, 2).join('/');
    d.gh = d.gh.replace(/\s+/g, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(d.repo)) return msg('Scrivi il repository come proprietario/nome.', 'bad');
    if (!d.gh) return msg('Manca il token di GitHub.', 'bad');
    const old = {...cfg}; Object.assign(cfg, {gemini:d.gemini, gh:d.gh, gclient:d.gclient || '', openrouter:d.openrouter || ''});
    try {
      if (d.gemini) { msg('Provo Gemini…'); MODELS = null; localStorage.removeItem('delta-models'); await gem('models?pageSize=5'); }
      if (d.openrouter) {
        msg('Provo OpenRouter…');
        let r; try { r = await fetch(OR + '/key', {headers:{Authorization:'Bearer ' + d.openrouter}}); } catch { throw err('Non riesco a raggiungere OpenRouter: controlla la connessione.'); }
        if (r.status === 401) throw err('La chiave di OpenRouter non è valida: ricopiala per intero (inizia con sk-or-).');
      }
      msg('Provo GitHub…'); const [o, r] = d.repo.split('/');
      let me;
      try { me = await gh('/user'); } catch (x) { throw x.status === 401 ? err('Il token di GitHub non è valido: ricopialo per intero (inizia con ghp_ o github_pat_).') : x; }
      try { await gh(`/repos/${o}/${r}`); }
      catch (x) { if (x.status !== 404) throw x; throw err(`Il token (account ${me.login}) non vede il repository ${o}/${r}. Controlla il nome; poi su GitHub apri il token → Edit → Repository access: scegli «Only select repositories» e seleziona ${r} (con «Public repositories» i repository privati non si vedono).`); }
      try { await gh(`/repos/${o}/${r}/contents/_Agente`); }
      catch (x) { if (x.status === 403) throw err('Il token vede il repository ma non può leggerne i file: nel token, Permissions → Repository permissions → Contents: «Read and write».'); if (x.status === 404) throw err(`Il token vede ${o}/${r} ma non può leggerne i file, oppure manca la cartella _Agente. Nel token metti Permissions → Contents: «Read and write».`); throw x; }
    } catch (x) { Object.assign(cfg, old); return msg(x.message, 'bad'); }
    saveCfg(); localStorage.setItem('ares-repo', JSON.stringify(d.repo));
    if (repo() !== d.repo) localStorage.removeItem('ares-brain');
    msg('Tutto a posto, apro Delta…', 'ok'); setTimeout(() => location.reload(), 500);
  });
}
window.deltaSetup = () => setup(false);
window.deltaGoogle = googleLogin;

/* ---------- l'interfaccia che l'app si aspetta ---------- */
const svc = {sample:() => (cfg.gemini || cfg.openrouter) ? sample : null, mcp:() => cfg.gh ? mcp : null, db:() => db, user:() => ({id:async () => 'local'}), tts:() => tts, dictation:() => dictation};
if (ready()) window.claude = {use:async name => svc[name]?.() || null};
else addEventListener('DOMContentLoaded', () => setup(true));

/* ---------- aggiornamento automatico ---------- */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const check = () => reg.update().catch(() => {});
    setInterval(check, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had || reloading) return;
    /* nuova versione pronta: ricarico solo se non stai scrivendo o registrando, e nessun agente sta rispondendo */
    const go = () => { reloading = true; sessionStorage.setItem('delta-updated', '1'); location.reload(); };
    const busy = () => window.deltaOccupata?.() || (document.getElementById('inp')?.value || '').trim() || !document.getElementById('rec')?.hidden || !document.getElementById('call')?.hidden;
    if (!busy()) go(); else { const t = setInterval(() => { if (!busy()) { clearInterval(t); go(); } }, 3000); }
  });
}
})();
