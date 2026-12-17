// JUZ — Mus'hafi i Diyanetit me përkthimin shqip.
// Një xhuz në javë, Kehfi të premteve. Progresi ruhet VETËM kur shënon një ajet.
// JavaScript i thjeshtë, pa framework dhe pa hap ndërtimi.
import { SCHEMA, SYNCED_SETTINGS, mergeDoc, sameDoc } from './merge.js';
import { WAQF_DEFS, WAQF_ORDER, PRON_ORDER, SAJDA_LIST, SAJDA_VERSES, SAJDA_INFO, TAJWEED_RULES, TAJWEED_BY_ID, detectWaqf, detectPron, renderArWords } from './waqf.js';

// ================================================================ konstante
const STATE_VERSION = 6;
const LS = { state: 'juz.state', ver: 'juz.v', code: 'juz.code', etag: 'juz.etag', settings: 'juz.settings', dev: 'juz.dev', rot: 'juz.rot', wkbase: 'juz.wkbase' };
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /^[A-Z2-9]{10}$/;
const PUSH_DEBOUNCE = 900;
const POLL_MS = 20000;
const BACKOFF_MS = 15000;
const OFF_BACKOFF_MS = 2 * 60000;
const FETCH_TIMEOUT = 12000;
const DEVICE_TOUCH_MS = 6 * 3600 * 1000;
const KAHF = 18;
const BASMALA = { d: 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحٖیمِ', h: 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّح۪يمِ' };
const AR_FONT = { hamdullah: "'Hamdullah'", scheherazade: "'Scheherazade New'", naskh: "'Noto Naskh Arabic'", harmattan: "'Harmattan'", sans: "'Noto Sans Arabic'", kufi: "'Noto Kufi Arabic'", qcf: "'Scheherazade New'" };
// Fontet kanë madhësi të ndryshme për të njëjtin numër: kjo i barazon me Scheherazade.
const AR_SCALE = { hamdullah: 1, scheherazade: 1, naskh: 1, harmattan: 1.12, sans: 0.95, kufi: 0.88, qcf: 1.12 };
const LATIN = { literata: "'Literata'", lora: "'Lora'", inter: "'Inter'" };
const THEME_COLOR = { paper: '#ece2cb', night: '#0e1c17' };
// 7.8: temat e sfondit (ditën); nata është gjithmonë e gjelbër e thellë
const THEMES = [['parchment', 'Pergamenë'], ['geometry', 'Gjeometri'], ['linen', 'Li i butë'], ['sage', 'Sherebelë'], ['ivory', 'Fildish']];
const THEME_TONES = { parchment: '#ece2cb', geometry: '#efe6d2', linen: '#ebe5d8', sage: '#e2e8d9', ivory: '#f6f2e8' };
const DEFAULTS = { bg: 'paper', font: 'hamdullah', weight: 400, tajweed: true, trans: true, latin: 'literata', size: 30, trSize: 17, home: 'juz', paper: 'classic', arTrans: 0, trTrans: 0, hold: true, shadow: 0, dimDay: 0, dimNight: 0, autoBg: true, fs: false, pager: 'scroll', theme: 'parchment' };
const SYNC_URL = '/api/sync';
const CH = SCHEMA.sync;
const DAYS = ['e diel', 'e hënë', 'e martë', 'e mërkurë', 'e enjte', 'e premte', 'e shtunë'];
const MONTHS = ['Janar', 'Shkurt', 'Mars', 'Prill', 'Maj', 'Qershor', 'Korrik', 'Gusht', 'Shtator', 'Tetor', 'Nëntor', 'Dhjetor'];
const WD_SHORT = ['Hën', 'Mar', 'Mër', 'Enj', 'Pre', 'Sht', 'Die'];
const ORD = ['', 'parë', 'dytë', 'tretë', 'katërt', 'pestë', 'gjashtë', 'shtatë', 'tetë', 'nëntë', 'dhjetë'];
const IDLE_MS = 6 * 60000; // pa asnjë prekje/lëvizje për 6 min: koha e leximit ndalet

// ================================================================ ndihmës
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const arNum = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
const fmtCode = (c) => (c ? `${c.slice(0, 5)}-${c.slice(5)}` : '');
const val = (e) => (Array.isArray(e) ? e[1] : null);
const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const plain = (t) => t.replace(/\s?\[\d+\]/g, ''); // shenjat e fusnotave nuk shfaqen
// Një gabim në një pjesë të ndërfaqes nuk duhet ta rrëzojë aplikacionin.
const safe = (fn) => (...a) => { try { return fn(...a); } catch (e) { console.error(e); } };

export function extractCode(input) {
  const s = String(input || '').trim();
  const m = s.match(/[?&]k=([A-Za-z0-9-]+)/);
  return (m ? m[1] : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function randomString(alphabet, n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return [...b].map((x) => alphabet[x % alphabet.length]).join('');
}
const newCode = () => randomString(ALPHABET, 10);

export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
const weekKey = () => isoWeek();
const weeksAgo = (k) => isoWeek(new Date(Date.now() - k * 7 * 86400000));
// E hëna e javës ISO "VVVV-Wjj" (ora lokale).
function weekMonday(key) {
  const [y, w] = key.split('-W').map(Number);
  const jan4 = new Date(y, 0, 4);
  return new Date(y, 0, 4 - ((jan4.getDay() + 6) % 7) + (w - 1) * 7);
}
// 1 = kjo javë, 2 = java e dytë që nga fillimi, …
const weekNo = (key) => Math.round((weekMonday(weekKey()) - weekMonday(key)) / (7 * 86400000)) + 1;
const ordinal = (n) => ORD[n] || `${n}-të`;
const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
function fmtDur(s, short = false) {
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  if (short) return `${h}h ${pad2(r)}`;
  return `${h} orë${r ? ` ${r} min` : ''}`;
}
const daysLeftInWeek = () => 7 - ((new Date().getDay() + 6) % 7); // përfshin sot; java mbaron të dielën
// Kehfi: nga e enjtja në mbrëmje (pas akshamit, afërsisht ora 17) deri në fund të së premtes.
function isKahfTime(d = new Date()) {
  return d.getDay() === 5 || (d.getDay() === 4 && d.getHours() >= 17);
}

function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'tani';
  const m = Math.round(s / 60);
  if (m < 60) return `para ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? 'para 1 ore' : `para ${h} orësh`;
  const d = Math.round(h / 24);
  return d === 1 ? 'dje' : `para ${d} ditësh`;
}

let toastTimer;
function toast(msg, ms = 2800, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) $('button', t).onclick = action.fn;
  t.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// ================================================================ motivimi
function motivate(pct) {
  if (pct <= 0) return 'Bismilah — fillo me faqen e parë.';
  if (pct < 15) return 'Fillim i bekuar! Vazhdo kështu.';
  if (pct < 35) return 'Po ecën bukur — çdo faqe ka vlerë.';
  if (pct < 48) return 'Edhe pak dhe arrin gjysmën!';
  if (pct < 60) return 'Gjysma e rrugës — Mashallah!';
  if (pct < 85) return 'Shumë mirë! Pjesa më e madhe u bë.';
  if (pct < 100) return 'Edhe pak — fundi është afër!';
  return 'Elhamdulilah, e përfundove! Allahu ta pranoftë.';
}

// ================================================================ pajisja
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
function deviceName() {
  const ua = navigator.userAgent;
  let os = 'Pajisje';
  if (/iPhone|iPod/.test(ua)) os = 'iPhone';
  else if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) os = 'iPad';
  else if (/Android/.test(ua)) os = /Mobile/.test(ua) ? 'Android' : 'Tablet Android';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/CrOS/.test(ua)) os = 'Chromebook';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'Mac';
  else if (/Linux/.test(ua)) os = 'Linux';
  let br = 'Shfletues';
  if (/EdgA?\//.test(ua)) br = 'Edge';
  else if (/SamsungBrowser/.test(ua)) br = 'Samsung Internet';
  else if (/OPR\//.test(ua)) br = 'Opera';
  else if (/Firefox|FxiOS/.test(ua)) br = 'Firefox';
  else if (/CriOS|Chrome\//.test(ua)) br = 'Chrome';
  else if (/Safari/.test(ua)) br = 'Safari';
  return `${os} · ${isStandalone() ? 'Aplikacioni JUZ' : br}`;
}
let DEV_ID = lsGet(LS.dev);
if (!/^[a-z0-9]{8}$/.test(DEV_ID || '')) { DEV_ID = randomString('abcdefghijkmnpqrstuvwxyz23456789', 8); lsSet(LS.dev, DEV_ID); }

// ================================================================ gjendja
let S = loadState();
function loadState() {
  let s = {};
  try { s = JSON.parse(lsGet(LS.state, '{}')) || {}; } catch {}
  const ver = +lsGet(LS.ver, 0);
  const o = {};
  for (const [k, kind] of Object.entries(CH)) o[k] = kind === 'm' ? (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k]) ? s[k] : {}) : s[k];
  if (ver < STATE_VERSION) {
    // Migrimi: progresi i vjetër (i ruajtur automatikisht) hidhet; mbeten shënjuesit e ajeteve dhe xhuzet e përfunduara.
    o.pg = {}; o.sp = {}; o.wk = {};
    for (const f of ['bj', 'bs']) { const b = val(o[f]); if (!b || !b.a || !b.s) o[f] = undefined; }
    if (val(o.bj)) o.pg[val(o.bj).j] = [o.bj[0], { w: weekKey(), c: val(o.bj).p }];
    if (val(o.bs)) o.sp[val(o.bs).s] = [o.bs[0], val(o.bs).p];
  }
  if (ver < 6) {
    // v6: progres vetëm te shënjuesi aktual — progresi i mbetur në xhuze/sure të tjera fshihet (me shenjë fshirjeje që sinkronizohet).
    const t = Date.now();
    const pick = (m, cur) => { for (const k of Object.keys(m)) if (+k !== cur && m[k] && m[k][1] != null) m[k] = [Math.max(t, m[k][0] + 1), null]; };
    pick(o.pg, val(o.bj)?.j ?? latestKey(o.pg));
    pick(o.sp, val(o.bs)?.s ?? latestKey(o.sp));
  }
  if (ver < STATE_VERSION) {
    lsSet(LS.ver, String(STATE_VERSION));
    lsSet(LS.state, JSON.stringify(o));
  }
  return o;
}
const saveState = () => lsSet(LS.state, JSON.stringify(S));
const stamp = (prev) => Math.max(Date.now(), (Array.isArray(prev) ? prev[0] : 0) + 1);

// ---- historiku: një fotografi e gjendjes para çdo ndryshimi, për t'u kthyer pas
const HIST_KEY = 'juz.hist';
let HIST = []; try { HIST = JSON.parse(lsGet(HIST_KEY, '[]')) || []; } catch {}
let histT = 0, histOff = false;
const QUIET = new Set(['dv', 'dl', 'wk', 'st']); // pajisjet, ditari, seritë: rrjedhin vetë
const NOTE = { bj: 'Shënjuesi i xhuzit', bs: 'Shënjuesi i sures', bk: 'Shënjuesi i hatmes', wj: 'Xhuzi i javës', done: 'Xhuz i përfunduar', kf: 'Kehfi', bf: 'Shënjuesi i Kehfit', kt: 'Hatmja', pg: 'Shënjuesi i xhuzit', sp: 'Shënjuesi i sures' };
function remember(note) {
  if (histOff) return;
  const now = Date.now();
  if (now - histT < 2500 && HIST[0]) { histT = now; return; } // një varg ndryshimesh të shpejta = një hap
  histT = now;
  const snap = Object.fromEntries(Object.keys(CH).filter((k) => k !== 'dv').map((k) => [k, S[k]]));
  HIST.unshift({ t: now, note: note || 'Ndryshim', s: JSON.stringify(snap), set: JSON.stringify(settings) });
  HIST = HIST.slice(0, 40);
  lsSet(HIST_KEY, JSON.stringify(HIST));
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function restoreSnap(i) {
  const h = HIST[i];
  if (!h) return;
  histT = 0;
  remember('Kthim pas'); // edhe kthimi mund të zhbëhet
  const snap = JSON.parse(h.s);
  histOff = true;
  try {
    for (const k of Object.keys(CH)) {
      if (k === 'dv' || !(k in snap)) continue;
      if (CH[k] === 'v') { if (!same(val(snap[k]), val(S[k]))) setVal(k, val(snap[k]) ?? null); continue; }
      const keys = new Set([...Object.keys(S[k] || {}), ...Object.keys(snap[k] || {})]);
      for (const key of keys) if (!same(val(snap[k]?.[key]), val(S[k]?.[key]))) setKey(k, key, val(snap[k]?.[key]) ?? null);
    }
    const prevKey = textKey();
    settings = { ...DEFAULTS, ...JSON.parse(h.set) };
    normalizeSettings(); saveSettings(); applySettings();
    setVal('st', syncedSnapshot());
    if (route.name === 'reader') { if (prevKey !== textKey()) rebuildReader(); else { decorateBm(); updatePill(); renderEnd(); } }
  } finally { histOff = false; }
  if (route.name === 'home') renderHome();
  if (!$('#sheet-history').hidden) renderHistory();
  haptic(14);
  toast(`↺ U kthye si ishte ${ago(h.t)}`);
}
const undoAction = () => { const h = HIST[0]; return h && { label: 'Zhbëj', fn: () => { $('#toast').hidden = true; restoreSnap(HIST.indexOf(h)); } }; };
function snapSummary(snap) {
  const p = [];
  const bj = val(snap.bj), bs = val(snap.bs), bk = val(snap.bk);
  if (bj) p.push(`Xhuzi ${bj.j}: ${surah(bj.s).sq} ${bj.s}:${bj.a}`);
  if (bs) p.push(`Sure: ${surah(bs.s).sq} ${bs.s}:${bs.a}`);
  if (bk) p.push(`Hatme: ${surah(bk.s).sq} ${bk.s}:${bk.a}`);
  return p.join(' · ') || 'Pa shënjues';
}
function renderHistory() {
  $('#histList').innerHTML = HIST.length
    ? HIST.map((h, i) => `<li><div><b>Para: ${esc(h.note)}</b><small>${esc(ago(h.t))} · ${new Date(h.t).toLocaleTimeString('sq', { hour: '2-digit', minute: '2-digit' })} · ${esc(snapSummary(JSON.parse(h.s)))}</small></div><button class="btn" data-restore="${i}">Kthehu</button></li>`).join('')
    : '<li><div><small>Ende asnjë ndryshim. Sapo të lëvizësh një shënjues ose cilësim, del këtu.</small></div></li>';
}
const haptic = (ms = 8) => { try { if (window.JuzAndroid?.vibrateMs) window.JuzAndroid.vibrateMs(ms); else navigator.vibrate?.(ms); } catch {} };

function setVal(field, value) {
  if (S[field] && JSON.stringify(val(S[field])) === JSON.stringify(value)) return;
  if (!S[field] && value === null) return;
  if (!QUIET.has(field)) remember(NOTE[field]);
  S[field] = [stamp(S[field]), value];
  changed();
}
function setKey(field, key, value) {
  const m = S[field];
  const k = String(key);
  if (m[k] && JSON.stringify(m[k][1]) === JSON.stringify(value)) return;
  if (!m[k] && value === null) return;
  if (!QUIET.has(field)) remember(NOTE[field]);
  m[k] = [stamp(m[k]), value];
  changed();
}
function changed() {
  saveState();
  sync.dirty = true;
  schedulePush();
}
const doc = () => Object.fromEntries(Object.keys(CH).map((k) => [k, S[k]]));
function applyRemote(d) {
  const before = mergeDoc(doc(), {}, CH);
  const merged = mergeDoc(before, d, CH);
  if (sameDoc(merged, before)) return false;
  const oldSt = JSON.stringify(val(S.st));
  for (const [k, kind] of Object.entries(CH)) S[k] = merged[k] ?? (kind === 'm' ? {} : undefined);
  saveState();
  if (JSON.stringify(val(S.st)) !== oldSt) applySyncedSettings();
  return true;
}

// ================================================================ cilësimet
let settings = { ...DEFAULTS };
try { settings = { ...DEFAULTS, ...JSON.parse(lsGet(LS.settings, '{}')) }; } catch {}
settings.fs = false; // 7.7: full screen removed (it stuttered)
function normalizeSettings() {
  settings.weight = +settings.weight || 400;
  for (const [k, allowed] of Object.entries(SYNCED_SETTINGS)) if (!allowed.includes(settings[k])) settings[k] = DEFAULTS[k];
  settings.size = clamp(+settings.size || DEFAULTS.size, 22, 50);
  settings.trSize = clamp(+settings.trSize || DEFAULTS.trSize, 14, 26);
  settings.arTrans = clamp(Math.round(+settings.arTrans || 0), 0, 60);
  settings.trTrans = clamp(Math.round(+settings.trTrans || 0), 0, 60);
  if (!['juz', 'surah', 'khatmah'].includes(settings.home)) settings.home = 'juz';
  settings.hold = settings.hold !== false;
  settings.shadow = clamp(Math.round(+settings.shadow || 0), 0, 100);
  settings.dimDay = clamp(Math.round(+settings.dimDay || 0), 0, 70);
  settings.dimNight = clamp(Math.round(+settings.dimNight || 0), 0, 70);
  if (!['scroll', 'rtl', 'ltr'].includes(settings.pager)) settings.pager = 'scroll';
  settings.autoBg = settings.autoBg !== false;
  settings.fs = !!settings.fs;
}
normalizeSettings();
const saveSettings = () => lsSet(LS.settings, JSON.stringify(settings));
const syncedSnapshot = () => Object.fromEntries(Object.keys(SYNCED_SETTINGS).map((k) => [k, settings[k]]));

// Fonti i Diyanetit vjen nga /api/font; nëse nuk ngarkohet, përdoret Scheherazade dhe teksti Unicode.
const fontState = { hamdullah: 'unknown' }; // unknown | ok | failed
const arFont = () => (settings.font === 'hamdullah' && fontState.hamdullah !== 'ok' ? 'scheherazade' : settings.font);
const textKey = () => (settings.font === 'qcf' ? 'q' : arFont() === 'hamdullah' ? 'h' : 'd');
const basmala = () => BASMALA[textKey() === 'h' ? 'h' : 'd'];
async function checkHamdullah() {
  if (fontState.hamdullah !== 'unknown' || !document.fonts) return;
  try {
    const timeout = new Promise((r) => setTimeout(() => r([]), 8000));
    const loaded = await Promise.race([document.fonts.load('24px "Hamdullah"', 'بسم'), timeout]);
    fontState.hamdullah = loaded && loaded.length && document.fonts.check('24px "Hamdullah"', 'بسم') ? 'ok' : 'failed';
  } catch { fontState.hamdullah = 'failed'; }
  applySettings();
  if (route.name === 'reader' && settings.font === 'hamdullah') rebuildReader();
}

function applySyncedSettings() {
  const st = val(S.st);
  if (!st) return;
  const prevKey = textKey();
  Object.assign(settings, st);
  normalizeSettings();
  saveSettings();
  applySettings();
  if (settings.font === 'hamdullah') checkHamdullah();
  if (route.name === 'reader' && prevKey !== textKey()) rebuildReader();
}

function applySettings() {
  const root = document.documentElement;
  { const d = $('#fszDown'), u = $('#fszUp'); if (d) d.disabled = settings.size <= 22 && settings.trSize <= 14; if (u) u.disabled = settings.size >= 50 && settings.trSize >= 26; }
  const f = arFont();
  root.dataset.bg = settings.bg;
  root.dataset.theme = settings.theme;
  window.JUZPaper?.apply(settings.paper, settings.bg === 'night');
  root.style.setProperty('--ar-size', `${settings.size}px`);
  document.body.classList.toggle('ar-large', settings.size >= 34);
  root.style.setProperty('--ar-scale', AR_SCALE[f] || 1);
  root.style.setProperty('--tr-size', `${settings.trSize}px`);
  root.style.setProperty('--ar-font', AR_FONT[f]);
  root.style.setProperty('--latin', LATIN[settings.latin]);
  root.style.setProperty('--ar-alpha', (100 - settings.arTrans) / 100);
  root.style.setProperty('--tr-alpha', (100 - settings.trTrans) / 100);
  // Hamdullah ka vetëm një trashësi: trashësia jepet me vijë konture.
  const w = settings.weight;
  root.style.setProperty('--ar-weight', f === 'hamdullah' || f === 'qcf' ? 400 : w);
  root.style.setProperty('--ar-stroke', f === 'hamdullah' ? `${((w - 400) / 300) * 0.035}em` : '0px');
  document.body.classList.toggle('no-trans', !settings.trans);
  document.body.classList.toggle('qcf', f === 'qcf');
  document.body.classList.toggle('hold', settings.hold);
  $('#holdToggle').checked = settings.hold;
  const tone = settings.bg === 'paper' && (window.JUZPaper?.TONES[settings.paper] || THEME_TONES[settings.theme]);
  for (const b of $$('#themeGrid button')) { const on = b.dataset.th === settings.theme && (settings.paper === 'classic' || settings.paper === 'none'); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
  const bgHex = tone || THEME_COLOR[settings.bg];
  const isDark = settings.bg === 'night';
  $('meta[name="theme-color"]').content = bgHex;
  $('meta[name="color-scheme"]')?.setAttribute('content', isDark ? 'dark' : 'light');
  try { window.JuzAndroid?.setTheme?.(isDark, bgHex, bgHex); } catch {}
  for (const b of $$('#paperGrid button')) { const on = b.dataset.paper === settings.paper; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
  $('#arTransRange').value = settings.arTrans;
  $('#arTransOut').textContent = `${settings.arTrans}%`;
  $('#trTransRange').value = settings.trTrans;
  $('#trTransOut').textContent = `${settings.trTrans}%`;
  for (const u of $$('.night-ic')) u.setAttribute('href', settings.bg === 'night' ? '#i-sun' : '#i-moon');
  for (const b of $$('[data-night]')) b.setAttribute('aria-label', settings.bg === 'night' ? 'Modaliteti i ditës' : 'Modaliteti i natës');
  for (const seg of $$('[data-setting]')) for (const b of $$('button', seg)) b.setAttribute('aria-pressed', String(String(settings[seg.dataset.setting]) === b.dataset.v));
  $('#trFields').hidden = !settings.trans;
  $('#tajweedToggle').checked = !!settings.tajweed;
  const tjLeg = $('#tjLegend');
  if (tjLeg) tjLeg.hidden = !settings.tajweed;
  $('#transToggle').checked = settings.trans;
  $('#sizeRange').value = settings.size;
  $('#sizeOut').textContent = settings.size;
  $('#trSizeRange').value = settings.trSize;
  $('#trSizeOut').textContent = settings.trSize;
  const p = $('#previewAr');
  const prevSample = textKey() === 'h'
    ? 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّح۪يمِ · اِنَّ اللّٰهَ بِكُلِّ شَيْءٍ قَد۪يرٌ'
    : 'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحٖیمِ · اِنَّ اللّٰهَ بِكُلِّ شَیْءٍ قَدٖیرٌ';
  p.innerHTML = renderArWords(prevSample, textKey() === 'h' ? 'h' : 'd', !!settings.tajweed);
  p.className = 'ar ar-txt';
  const hint = $('#fontHint');
  hint.hidden = !(settings.font === 'hamdullah' && fontState.hamdullah === 'failed');
  hint.textContent = 'Fonti i Diyanetit nuk u ngarkua (nevojitet internet herën e parë). Po përdoret Scheherazade.';
  const night = settings.bg === 'night';
  root.style.setProperty('--txt-sh', settings.shadow / 100);
  root.style.setProperty('--dim', (night ? settings.dimNight : settings.dimDay) / 100);
  const dimEl = $('#dimRange'); if (dimEl) { dimEl.value = night ? settings.dimNight : settings.dimDay; const df = $('#dimFor'); if (df) df.textContent = night ? 'për natën' : 'për ditën'; }
  $('#shadowRange').value = settings.shadow;
  $('#autoToggle').checked = settings.autoBg;
  $('#fsToggle').checked = settings.fs;
  $('#fsRow').hidden = true;
  document.body.classList.toggle('paged', settings.pager !== 'scroll');
  document.body.dataset.pager = settings.pager;
  for (const show of KNOBS) show();
}

// ---- rrëshqitës (7.5): vlera ndryshon vetëm me tërheqje anash; lëvizja lart-poshtë e faqes nuk e prek kurrë
const KNOBS = [];
const SPAD = 15; // rrezja e dorezës
function knob(input, fmt = (v) => `${v}`) {
  if (!input) return;
  const min = +input.min, max = +input.max, step = +input.step || 1, span = (max - min) || 1;
  const n = Math.round(span / step), dots = n <= 10 ? n + 1 : 5;
  const el = document.createElement('div');
  el.className = 'sl';
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-valuemin', min); el.setAttribute('aria-valuemax', max);
  el.setAttribute('aria-label', input.closest('.kf')?.querySelector('.label')?.firstChild?.textContent.trim() || '');
  let dh = '';
  for (let i = 0; i < dots; i++) dh += `<i style="--p:${(i / (dots - 1)).toFixed(4)}"></i>`;
  el.innerHTML = `<span class="sl-track"><span class="sl-fill"></span>${dh}</span><span class="sl-thumb"><b class="sl-tip"></b></span>`;
  input.classList.add('k-src');
  input.tabIndex = -1;
  input.after(el);
  const box = input.closest('.kf');
  const val = document.createElement('b'); val.className = 'sl-val';
  if (box) box.querySelector('.label')?.after(val);
  const tip = el.querySelector('.sl-tip'), track = el.firstChild;
  const show = () => {
    const v = +input.value, t = fmt(v);
    el.style.setProperty('--f', clamp((v - min) / span, 0, 1));
    tip.textContent = t; val.textContent = t;
    el.setAttribute('aria-valuenow', v); el.setAttribute('aria-valuetext', t);
  };
  const set = (v) => {
    v = +clamp(min + Math.round((v - min) / step) * step, min, max).toFixed(4);
    if (v === +input.value) return;
    input.value = v;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    haptic(5);
    show();
  };
  const width = () => Math.max(1, track.getBoundingClientRect().width - 2 * SPAD);
  const valueAt = (x) => min + clamp((x - track.getBoundingClientRect().left - SPAD) / width(), 0, 1) * span;
  let st = null;
  const begin = (e) => {
    st.on = true;
    try { el.setPointerCapture(e.pointerId); } catch {}
    el.classList.add('dragging'); haptic(4);
    if (!st.grab) set(valueAt(e.clientX));
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const th = el.lastChild.getBoundingClientRect();
    st = { x: e.clientX, y: e.clientY, id: e.pointerId, grab: Math.abs(e.clientX - (th.left + th.width / 2)) <= th.width * 0.9, v0: +input.value, on: false };
    if (e.pointerType === 'mouse') { e.preventDefault(); el.focus({ preventScroll: true }); begin(e); }   // miu nuk lëviz faqen: vepro menjëherë
  });
  el.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.id) return;
    if (!st.on) {
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { st = null; return; }   // po lëviz faqen: mos e prek
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      begin(e);
    }
    e.preventDefault();
    set(st.grab ? st.v0 + ((e.clientX - st.x) / width()) * span : valueAt(e.clientX));
  });
  const end = () => { if (st?.on) haptic(3); st = null; el.classList.remove('dragging'); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', (e) => { if (e.target === el) end(); });
  el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
  el.addEventListener('keydown', (e) => {
    const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 3, PageDown: -3 }[e.key];
    if (k) { e.preventDefault(); set(+input.value + k * step); }
    else if (e.key === 'Home') set(min); else if (e.key === 'End') set(max);
  });
  input.addEventListener('input', show);
  KNOBS.push(show);
  show();
}

// ---- ditë e natë sipas diellit në Kosovë (Prishtinë); përdoruesi mund ta ndryshojë kurdo me dorë
function sunTimes(d = new Date(), lat = 42.66, lon = 21.17) {
  const rad = Math.PI / 180;
  const n = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5);
  const g = ((2 * Math.PI) / 365) * (n - 1);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)) / rad;
  const noon = 720 - 4 * lon - eqt; // minuta UTC
  const base = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return [base + (noon - 4 * ha) * 6e4, base + (noon + 4 * ha) * 6e4];
}
function autoTheme(force = false) {
  if (!settings.autoBg) return;
  const now = Date.now();
  const [rise, set] = sunTimes(new Date());
  const day = now >= rise && now < set;
  const mark = `${ymd()}:${day ? 'd' : now < rise ? 'a' : 'b'}`;
  if (!force && lsGet('juz.autoMark') === mark) return; // vetëm kur lind ose perëndon dielli: zgjedhja me dorë mbetet deri atëherë
  lsSet('juz.autoMark', mark);
  setSetting('bg', day ? 'paper' : 'night', true);
}
const enterFS = () => {}; // 7.7: full screen removed
if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});

function setSetting(k, v, quiet = false) {
  if (settings[k] === v) return;
  if (!quiet) remember('Cilësimet');
  const prevKey = textKey();
  settings[k] = v;
  saveSettings();
  applySettings();
  if (k in SYNCED_SETTINGS) setVal('st', syncedSnapshot());
  if (k === 'font' && v === 'hamdullah') checkHamdullah();
  if (route.name === 'reader' && (prevKey !== textKey() || k === 'pager' || k === 'tajweed')) rebuildReader();
}

// ================================================================ të dhënat
let META, PAGES;
const juzCache = new Map();
function loadJuz(n) {
  if (juzCache.has(n)) return juzCache.get(n);
  const p = fetch(`/data/juz-${String(n).padStart(2, '0')}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  juzCache.set(n, p);
  p.catch(() => juzCache.delete(n));
  if (juzCache.size > 6) juzCache.delete(juzCache.keys().next().value);
  return p;
}
const surah = (n) => META.surahs[n - 1];
const juzMeta = (j) => META.juz[j - 1];
const juzOfPage = (p) => (META.juz.find((j) => p >= j.pg[0] && p <= j.pg[1]) || META.juz[29]).n;
const pageCount = (range) => range[1] - range[0] + 1;
const printed = (p) => PAGES[p]?.n ?? p;

// ================================================================ progresi (vetëm nga shënjuesit)
// Vetëm NJË xhuz dhe NJË sure kanë progres: aty ku është shënjuesi aktual.
// (Nëse shënjuesi hiqet, mbetet ai me shënimin më të fundit.)
function latestKey(m) {
  let best = null, t = -1;
  for (const [k, e] of Object.entries(m || {})) if (Array.isArray(e) && e[1] != null && e[0] > t) { t = e[0]; best = +k; }
  return best;
}
const currentJuz = () => val(S.bj)?.j ?? latestKey(S.pg);
const currentSurah = () => val(S.bs)?.s ?? latestKey(S.sp);
// Kur shënjuesi kalon diku tjetër, progresi i vjetër fshihet (edhe në pajisjet e tjera).
function keepOnly(field, keep) {
  for (const k of Object.keys(S[field])) if (+k !== keep && S[field][k][1] != null) setKey(field, k, null);
}
const doneWeek = (j) => val(S.done[j]);
const isDone = (j) => doneWeek(j) === weekKey();
function juzProgress(j) {
  const jm = juzMeta(j);
  const count = pageCount(jm.pg);
  if (isDone(j)) return { read: count, count, pct: 100, state: 'done' };
  const dw = doneWeek(j);
  if (j !== currentJuz()) {
    if (dw) return { read: count, count, pct: 100, state: 'was-done' };
    return { read: 0, count, pct: 0, state: 'new' };
  }
  const bj = val(S.bj);
  const e = val(S.pg[j]) || (bj && bj.j === j ? { w: weekKey(), c: bj.p } : null);
  if (e && (!dw || e.w > dw)) {
    const read = clamp(e.c - jm.pg[0] + 1, 0, count);
    return { read, count, pct: Math.round((read / count) * 100), state: 'reading' };
  }
  if (dw) return { read: count, count, pct: 100, state: 'was-done' };
  return { read: 0, count, pct: 0, state: 'new' };
}
function surahProgress(s) {
  const su = surah(s);
  const count = pageCount(su.pg);
  if (s !== currentSurah()) return { read: 0, count, pct: 0 };
  const bs = val(S.bs);
  const at = val(S.sp[s]) ?? (bs && bs.s === s ? bs.p : null);
  const read = at ? clamp(at - su.pg[0] + 1, 0, count) : 0;
  return { read, count, pct: Math.round((read / count) * 100) };
}
// ---------------------------------------------------------------- ditari i leximit
// Çdo pajisje shkruan vetëm çelësat e vet ("VVVV-MM-DD.pajisja"), kështu dy pajisje nuk e mbishkruajnë njëra-tjetrën.
const myDayKey = () => `${ymd()}.${DEV_ID}`;
function logAdd(pages, secs = 0) {
  pages = Math.round(pages) || 0;
  secs = Math.round(secs) || 0;
  if (!pages && !secs) return;
  const k = myDayKey();
  const cur = val(S.dl[k]) || { p: 0, t: 0 };
  const next = { p: clamp(cur.p + pages, 0, 1000), t: clamp(cur.t + secs, 0, 86400) };
  if (next.p === cur.p && next.t === cur.t) return;
  setKey('dl', k, next);
}
// data → { p, t } (të gjitha pajisjet bashkë)
function dayTotals() {
  const out = {};
  for (const [k, e] of Object.entries(S.dl)) {
    const v = val(e);
    if (!v) continue;
    const o = (out[k.slice(0, 10)] ||= { p: 0, t: 0 });
    o.p += v.p;
    o.t += v.t;
  }
  return out;
}
// Java e përditësimit: faqet e lexuara para versionit 7 nuk janë në ditar, ndaj ruhet numri i vjetër i javës.
let WKBASE = null;
try { WKBASE = JSON.parse(lsGet(LS.wkbase, 'null')); } catch {}
if (!WKBASE || typeof WKBASE.w !== 'string') {
  WKBASE = { w: weekKey(), n: +val(S.wk[weekKey()]) || 0 };
  lsSet(LS.wkbase, JSON.stringify(WKBASE));
}
// Pas sinkronizimit të parë merret edhe numri i javës nga pajisjet e tjera (vetëm një herë).
function finalizeWkBase() {
  if (WKBASE.f) return false;
  const before = WKBASE.n;
  if (WKBASE.w === weekKey()) WKBASE.n = Math.max(WKBASE.n, +val(S.wk[WKBASE.w]) || 0);
  WKBASE.f = 1;
  lsSet(LS.wkbase, JSON.stringify(WKBASE));
  return WKBASE.n !== before;
}
function weekPages(w = weekKey()) {
  let n = 0;
  for (const [d, v] of Object.entries(dayTotals())) if (isoWeek(new Date(`${d}T12:00:00`)) === w) n += v.p;
  return WKBASE.w === w ? Math.max(n, WKBASE.n) : n;
}
const todayTotal = () => dayTotals()[ymd()] || { p: 0, t: 0 };
function streak() {
  let k = (val(S.wk[weekKey()]) || 0) > 0 ? 0 : 1;
  let n = 0;
  while (k < 60 && (val(S.wk[weeksAgo(k)]) || 0) > 0) { n++; k++; }
  return n;
}
// Xhuzi aktiv: ai që u zgjodh; mbetet aktiv javët e ardhshme derisa të përfundojë.
// (Kur përfundon, mbetet në kartë deri në fund të asaj jave, pastaj sugjerohet tjetri.)
function activeJuz() {
  const v = val(S.wj);
  if (!v) return null;
  const wk = weekKey();
  if (v.w === wk) return v.j;
  const dw = doneWeek(v.j);
  if (dw && dw >= v.w) return dw === wk ? v.j : null;
  return v.j;
}
const activeWeekNo = () => { const v = val(S.wj); return v ? Math.max(1, weekNo(v.w)) : 1; };
function suggestedJuz() {
  // xhuzi pas atij që u përfundua
  const v = val(S.wj);
  if (v && v.w !== weekKey()) return (v.j % 30) + 1;
  return 1;
}
const updateWeekTotal = () => setKey('wk', weekKey(), weekPages());
// Faqja e fundit e numëruar si e lexuar në këtë xhuz/sure (ose faqja para fillimit).
function unitPos(kind, n) {
  if (kind === 'j') {
    const pr = juzProgress(n);
    return juzMeta(n).pg[0] + (pr.state === 'reading' || pr.state === 'done' ? pr.read : 0) - 1;
  }
  return surah(n).pg[0] + surahProgress(n).read - 1;
}

// ================================================================ sinkronizimi
const sync = { code: null, status: 'idle', backoffUntil: 0, dirty: false, timer: null, busy: Promise.resolve(), lastOk: 0 };
function setStatus(status) {
  sync.status = status;
  for (const d of $$('[data-sync-dot]')) d.dataset.s = status;
  renderSyncStatus();
}
function queue(fn) { sync.busy = sync.busy.then(fn, fn).catch(() => {}); return sync.busy; }

async function request(method) {
  const code = sync.code;
  let url = `${SYNC_URL}?code=${code}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
  const opts = { method, headers: {}, cache: 'no-store', signal: ctrl.signal };
  if (method === 'GET') {
    const et = lsGet(LS.etag);
    if (et) url += `&etag=${encodeURIComponent(et)}`;
  } else {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify({ d: doc() });
  }
  try {
    const r = await fetch(url, opts);
    if (code !== sync.code || r.status === 304) return false;
    if (!r.ok) { const e = new Error(r.status === 503 ? 'not_configured' : `http_${r.status}`); e.http = r.status; throw e; }
    const j = await r.json();
    lsSet(LS.etag, j.etag);
    return applyRemote(j.d || {});
  } finally { clearTimeout(timer); }
}
function failed(e) {
  if (e.message === 'not_configured') { sync.backoffUntil = Date.now() + OFF_BACKOFF_MS; setStatus('off'); }
  else { sync.backoffUntil = Date.now() + BACKOFF_MS; setStatus(!navigator.onLine || !e.http ? 'offline' : 'error'); }
  if (sync.dirty) schedulePush(sync.backoffUntil - Date.now());
}
function ok(any) {
  sync.backoffUntil = 0;
  sync.lastOk = Date.now();
  setStatus('ok');
  const based = finalizeWkBase();
  if (any) { keepOnly('pg', currentJuz()); keepOnly('sp', currentSurah()); onRemoteChange(); }
  else if (based && route.name === 'home') renderHome();
}
function schedulePush(delay = PUSH_DEBOUNCE) {
  clearTimeout(sync.timer);
  sync.timer = setTimeout(() => push(), Math.max(delay, sync.backoffUntil - Date.now()));
}
function push(force = false) {
  return queue(async () => {
    if (!sync.code || (!force && !sync.dirty)) return;
    if (sync.status !== 'ok' && sync.status !== 'off') setStatus('busy');
    sync.dirty = false;
    try { ok(await request('POST')); } catch (e) { sync.dirty = true; failed(e); }
  });
}
function pull() {
  return queue(async () => {
    if (!sync.code || Date.now() < sync.backoffUntil) return;
    try { ok(await request('GET')); } catch (e) { failed(e); }
  });
}
function touchDevice(force = false) {
  const me = val(S.dv[DEV_ID]);
  const name = deviceName();
  if (force || !me || me.n !== name || Date.now() - me.l > DEVICE_TOUCH_MS) setKey('dv', DEV_ID, { n: name, l: Date.now() });
}
function useCode(code, toastMsg) {
  sync.code = code;
  lsSet(LS.code, code);
  lsSet(LS.etag, null);
  S.dv = S.dv[DEV_ID] ? { [DEV_ID]: S.dv[DEV_ID] } : {};
  saveState();
  touchDevice(true);
  sync.backoffUntil = 0;
  setStatus('busy');
  renderSync();
  push(true).then(() => { if (toastMsg && sync.status === 'ok') toast(toastMsg); renderSync(); });
}
function startSync() {
  let code = lsGet(LS.code);
  if (!code || !CODE_RE.test(code)) { code = newCode(); lsSet(LS.code, code); }
  sync.code = code;
  const params = new URLSearchParams(location.search);
  let joined = false;
  if (params.has('k')) {
    const k = extractCode(params.get('k'));
    params.delete('k');
    const qs = params.toString();
    history.replaceState(history.state, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
    if (CODE_RE.test(k) && k !== code) { useCode(k, `U lidhët me ${fmtCode(k)}`); joined = true; }
  }
  if (!joined) { touchDevice(); push(true); }
  pullMenaxhuesi(true);
  setInterval(() => { if (document.visibilityState === 'visible') { pull(); pullMenaxhuesi(); } }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { touchDevice(); pull(); pullMenaxhuesi(); if (route.name === 'home') renderHome(); }
    else if (sync.dirty) push();
  });
  addEventListener('online', () => { sync.backoffUntil = 0; push(true); pullMenaxhuesi(true); });
  addEventListener('offline', () => setStatus('offline'));
}
let lastMenaxhuesiPull = 0;
let lastMenaxhuesiFail = 0;
async function pullMenaxhuesi(force = false) {
  if (!navigator.onLine) return;
  const now = Date.now();
  if (!force && (now - lastMenaxhuesiPull < 60000 || now - lastMenaxhuesiFail < 15000)) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
  try {
    const res = await fetch('/api/menaxhuesi', { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) { lastMenaxhuesiFail = Date.now(); return; }
    const data = await res.json();
    if (!data || !data.ok || !data.done || typeof data.done !== 'object') { lastMenaxhuesiFail = Date.now(); return; }
    lastMenaxhuesiPull = Date.now();
    let changed = false;
    const prevOff = histOff;
    histOff = true;
    try {
      for (const [k, wk] of Object.entries(data.done)) {
        const j = +k;
        if (!(j >= 1 && j <= 30) || typeof wk !== 'string') continue;
        const cur = doneWeek(j);
        if (!cur || wk > cur) {
          setKey('done', j, wk);
          changed = true;
        }
      }
    } finally {
      histOff = prevOff;
    }
    if (changed) onRemoteChange();
  } catch {
    lastMenaxhuesiFail = Date.now();
  } finally {
    clearTimeout(timer);
  }
}
const onRemoteChange = safe(() => {
  if (route.name === 'home') renderHome();
  if (route.name === 'reader') { decorateBm(); updatePill(); renderEnd(); }
  if (!$('#sheet-sync').hidden) renderSync();
  if (!$('#sheet-stats').hidden) renderStatsSheet();
});

// ================================================================ fletët
let openSheetEl = null;
let lastFocus = null;
function openSheet(name) {
  closeWaqfPop();
  closeSheet(true);
  const el = $(`#sheet-${name}`);
  if (!el) return;
  if (name === 'sync') renderSync();
  if (name === 'history') renderHistory();
  if (name === 'khat') renderKhatSheet();
  if (name === 'about') renderAbout();
  if (name === 'pick') renderPick();
  if (name === 'stats') openStats();
  if (name === 'waqf') renderWaqfSheet();
  if (name === 'settings') { buildPaperGrid(); renderRot(); }
  lastFocus = document.activeElement;
  $('#scrim').hidden = false;
  el.hidden = false;
  el.scrollTop = 0;
  openSheetEl = el;
  requestAnimationFrame(() => $('[data-close]', el)?.focus({ preventScroll: true }));
}
function closeSheet(silent) {
  closeWaqfPop();
  if (!openSheetEl) return;
  openSheetEl.hidden = true;
  openSheetEl = null;
  $('#scrim').hidden = true;
  if (!silent && lastFocus) lastFocus.focus?.({ preventScroll: true });
}

// ================================================================ ballina
const renderHome = safe(() => {
  const d = new Date();
  const [, w] = weekKey().split('-W');
  $('#weekLabel').textContent = `Java ${+w} · ${DAYS[d.getDay()]}`;
  for (const t of $$('[data-home]')) t.setAttribute('aria-selected', String(t.dataset.home === settings.home));
  const mode = settings.home;
  $('#juzPane').hidden = mode !== 'juz';
  $('#surahPane').hidden = mode !== 'surah';
  $('#khatmahPane').hidden = mode !== 'khatmah';
  $('#weekCard').classList.toggle('s-mode', mode === 'surah');
  $('#weekCard').classList.toggle('k-mode', mode === 'khatmah');
  if (mode === 'surah') renderSurahHero(); else if (mode === 'khatmah') renderKhatHero(); else renderWeek();
  renderKahf();
  renderStats();
  if (mode === 'surah') renderSurahList(); else if (mode === 'khatmah') renderKhatGrid(); else renderJuzGrid();
});

// Progress colour: red at the start → orange → yellow → green near the end → gold when finished
function pcol(p) { return p >= 100 ? '#d4a52a' : p >= 75 ? '#2fae63' : p >= 50 ? '#a3c43b' : p >= 25 ? '#f0a12c' : '#e8604c'; }
const pbar = (p) => `width:${p}%;--pc:${pcol(p)}`;
// The floating card: title, one colour-coded bar, one short line, a big button
function heroCard(o) {
  return `<div class="w-head"><div class="w-title"><b>${o.title}</b>${o.ar ? `<span lang="ar">${o.ar}</span>` : ''}</div>${o.change || ''}</div>
    ${o.pct != null ? `<div class="w-prog"><span class="w-bar"><span style="${pbar(o.pct)}"></span></span><span class="w-pct">${o.pct}%</span></div>` : ''}
    ${o.sub ? `<p class="w-sub">${o.sub}</p>` : ''}
    <button class="w-go" ${o.link ? `data-link="${o.link}"` : `data-assign="${o.assign}"`}><span class="w-go-t"><b>${o.go}</b>${o.goSub ? `<small>${o.goSub}</small>` : ''}</span><span class="w-go-i"><svg><use href="#i-fwd"/></svg></span></button>`;
}
function renderWeek() {
  const j = activeJuz();
  const el = $('#weekCard');
  if (!j) {
    const s = suggestedJuz();
    const jm = juzMeta(s);
    const n = pageCount(jm.pg);
    el.innerHTML = heroCard({ title: `Xhuzi ${s}`, ar: arNum(s), change: '<button class="w-change" data-open="pick">Zgjidh tjetër</button>',
      sub: `Xhuzi i radhës · ${n} faqe · ~${Math.ceil(n / daysLeftInWeek())} në ditë deri të dielën`, go: `Fillo xhuzin ${s}`, assign: s });
    return;
  }
  const jm = juzMeta(j);
  const pr = juzProgress(j);
  const doneNow = pr.state === 'done';
  const wasDone = pr.state === 'was-done';
  const readNow = wasDone ? 0 : pr.read;
  const pctNow = wasDone ? 0 : pr.pct;
  const left = pr.count - readNow;
  const days = daysLeftInWeek();
  const wn = activeWeekNo();
  const bj = val(S.bj);
  const resume = bj && bj.j === j;
  const sub = doneNow
    ? `E përfundove${wn > 1 ? ` për ${wn} javë` : ''} — Elhamdulilah!`
    : `${wn > 1 ? `Java e ${ordinal(wn)} · ` : ''}${readNow} / ${pr.count} faqe · ~${Math.ceil(left / days)} në ditë deri të dielën`;
  el.innerHTML = heroCard({ title: `Xhuzi ${j}`, ar: arNum(j), change: '<button class="w-change" data-open="pick">Ndrysho</button>', pct: pctNow, sub,
    go: doneNow ? 'Rilexo xhuzin' : resume ? 'Vazhdo leximin' : 'Fillo leximin', goSub: resume ? `${esc(surah(bj.s).sq)} ${bj.s}:${bj.a}` : '',
    link: resume ? `#/j/${j}/${bj.s}:${bj.a}` : `#/j/${j}` });
}

// Mënyra "Suret": karta kryesore tregon suren që po lexon (shënjuesi i sureve, me ngjyrën e vet).
function renderSurahHero() {
  const el = $('#weekCard');
  const s = currentSurah();
  if (!s) {
    const su = surah(1);
    el.innerHTML = heroCard({ title: 'Zgjidh një sure', change: '<button class="w-change" data-focus-search>Kërko</button>',
      sub: 'Hape një sure dhe prek ajetin ku ndalon — progresi ruhet vetë.', go: `Fillo me ${su.n}. ${esc(su.sq)}`, goSub: `${su.c} ajete`, link: '#/s/1' });
    return;
  }
  const su = surah(s);
  const pr = surahProgress(s);
  const bs = val(S.bs);
  const resume = bs && bs.s === s;
  const left = pr.count - pr.read;
  const next = s < 114 ? surah(s + 1) : null;
  const finished = pr.pct >= 100;
  const nxt = finished && next;
  el.innerHTML = heroCard({ title: `${s}. ${esc(su.sq)}`, ar: esc(su.ar), change: '<button class="w-change" data-focus-search>Kërko</button>', pct: pr.pct,
    sub: finished ? `Të gjitha ${pr.count} faqet u lexuan — Elhamdulilah!` : `${pr.read} / ${pr.count} faqe · edhe ${left}`,
    go: nxt ? `Vazhdo me ${next.n}. ${esc(next.sq)}` : finished ? 'Rilexo suren' : resume ? 'Vazhdo leximin' : 'Fillo leximin',
    goSub: nxt ? `${next.c} ajete · ${pageCount(next.pg)} faqe` : resume ? `${esc(su.sq)} ${bs.s}:${bs.a}` : '',
    link: nxt ? `#/s/${next.n}` : resume ? `#/s/${s}/${bs.s}:${bs.a}` : `#/s/${s}` });
}

// ---- Hatmja: Kur'ani nga fillimi në fund, me shënjuesin e vet, pa afat ose me afat
const lastPage = () => META.juz[29].pg[1];
function khatInfo() {
  const b = val(S.bk), t = val(S.kt) || {}, total = lastPage();
  const read = b ? b.p : 0, pct = Math.min(100, Math.floor((read / total) * 100));
  let pace = null;
  if (t.days > 0) {
    const end = new Date(`${t.start || ymd()}T00:00:00`).getTime() + t.days * 864e5;
    const left = Math.ceil((end - Date.now()) / 864e5);
    pace = { left: Math.max(1, left), late: left <= 0, per: Math.max(1, Math.ceil((total - read) / Math.max(1, left))) };
  }
  return { b, t, total, read, pct, pace };
}
function khatJuzProg(n) {
  const jm = juzMeta(n), b = val(S.bk), count = pageCount(jm.pg);
  const read = !b ? 0 : b.j > n ? count : b.j === n ? clamp(b.p - jm.pg[0] + 1, 0, count) : 0;
  return { read, count, pct: Math.round((read / count) * 100) };
}
const khatTargetLabel = (d) => (!d ? 'Pa afat' : d % 365 === 0 ? `${d / 365} vit` : d % 30 === 0 ? `${d / 30} muaj` : d === 7 ? '1 javë' : `${d} ditë`);
function renderKhatHero() {
  const el = $('#weekCard');
  const k = khatInfo();
  const j = k.b ? k.b.j : 1;
  const left = k.total - k.read;
  const pace = k.pace ? (k.pace.late ? 'afati kaloi, me ritmin tënd' : `~${k.pace.per} në ditë · ${k.pace.left} ditë`) : `edhe ${left}`;
  el.innerHTML = heroCard({ title: k.b ? `Xhuzi ${j}` : 'Hatme nga fillimi', ar: arNum(j), change: `<button class="w-change" data-open="khat">${khatTargetLabel(k.t.days)}</button>`, pct: k.pct,
    sub: `${k.t.c ? `Hatmja e ${ordinal(k.t.c + 1)} · ` : ''}${k.read} / ${k.total} faqe · ${pace}`,
    go: k.b ? 'Vazhdo hatmen' : 'Fillo me El-Fatihan', goSub: k.b ? `${esc(surah(k.b.s).sq)} ${k.b.s}:${k.b.a}` : '',
    link: k.b ? `#/k/${k.b.j}/${k.b.s}:${k.b.a}` : '#/k/1' });
}
function renderKhatGrid() {
  const b = val(S.bk);
  $('#khatGrid').innerHTML = META.juz.map((j) => {
    const su = surah(j.s[0]);
    const pr = khatJuzProg(j.n);
    const cur = b ? b.j === j.n : j.n === 1;
    const done = pr.read >= pr.count;
    return `<li><button class="juz-card card${cur ? ' week' : ''}${done ? ' is-done' : ''}" data-kj="${j.n}" aria-label="Hatmja, xhuzi ${j.n}, ${pr.read} nga ${pr.count} faqe">
      <span class="n">${j.n}</span>
      <span class="from">${esc(su.sq)} ${j.s[0]}:${j.s[1]}</span>
      ${done ? '<span class="seal" aria-hidden="true"><svg><use href="#i-check"/></svg></span>' : `<span class="jar">${arNum(j.n)}</span>`}
      <span class="pr"><span class="bar"><span style="${pbar(pr.pct)}"></span></span><span class="pt">${done ? 'Lexuar · <b>100%</b>' : pr.read ? `<b>${pr.read}</b> / ${pr.count} faqe` : `${pr.count} faqe`}</span></span>
    </button></li>`;
  }).join('');
}
function renderKhatSheet() {
  const t = val(S.kt) || {};
  for (const b of $$('#khatDays button')) b.setAttribute('aria-pressed', String(+b.dataset.kdays === (t.days || 0)));
  const k = khatInfo();
  $('#khatNow').textContent = k.b ? `Je te ${surah(k.b.s).sq} ${k.b.s}:${k.b.a} — ${k.read} nga ${k.total} faqe (${k.pct}%).` : 'Ende nuk ke filluar — hape xhuzin e parë dhe prek ajetin ku ndalon.';
}
function setKhatDays(days) {
  const t = val(S.kt) || {};
  setVal('kt', { ...t, start: ymd(), days });
  renderKhatSheet(); renderHome(); haptic(10);
  toast(days ? `Afati: ${khatTargetLabel(days)} · rreth ${khatInfo().pace.per} faqe në ditë` : 'Hatme pa afat — me ritmin tënd');
}

function renderKahf() {
  const el = $('#kahfCard');
  const k = val(S.kf);
  const thisWeek = k && k.w === weekKey();
  const show = isKahfTime() || (thisWeek && new Date().getDay() === 5);
  el.hidden = !show;
  if (!show) return;
  const su = surah(KAHF);
  const count = pageCount(su.pg);
  const read = thisWeek ? (k.d ? count : clamp(k.p - su.pg[0] + 1, 0, count)) : 0;
  const pct = Math.round((read / count) * 100);
  const bf = friBm();
  const at = bf;
  const resume = at && thisWeek && !k.d;
  el.innerHTML = `<div class="k-top"><span class="k-ic"><svg><use href="#i-cave"/></svg></span>
      <div><strong>${new Date().getDay() === 5 ? 'Xhuma mubarek' : 'Nesër është xhuma'} — Sureja Kehf</strong><span class="k-sub">Shpella · ${su.c} ajete · ${count} faqe</span></div></div>
    <div class="bar"><span style="${pbar(pct)}"></span></div>
    <div class="row">${pct >= 100
      ? `<span class="k-sub">✓ E lexove Kehfin këtë xhuma — Allahu ta pranoftë!</span>`
      : `<button class="btn gold small" data-link="${resume ? `#/f/${KAHF}/${at.s}:${at.a}` : `#/f/${KAHF}`}">${resume ? `Vazhdo · ${read}/${count} faqe` : 'Lexo Kehfin'}</button>`}</div>`;
}

function renderStats() {
  const pages = weekPages();
  const today = todayTotal();
  const st = streak();
  const done = META.juz.filter((j) => isDone(j.n)).length;
  const msg = today.p === 0 && pages === 0 ? 'Një faqe sot është fillim i mirë.' : st > 1 ? 'Mos e këput serinë — Allahu ta lehtësoftë!' : 'Çdo faqe që kupton të afron më shumë.';
  $('#statLine').innerHTML = `<span class="st"><svg><use href="#i-book"/></svg>Sot: <b>${today.p}</b> faqe${today.t >= 60 ? ` · ${fmtDur(today.t)}` : ''}</span>
    <span class="st"><svg><use href="#i-check"/></svg>Këtë javë: <b>${pages}</b> faqe${done ? ` · <b>${done}</b> xhuz${done > 1 ? 'e' : ''} i plotë` : ''}</span>
    <span class="st"><svg><use href="#i-flame"/></svg><b>${st}</b> javë rresht</span>
    <span class="msg">${msg}</span>
    <span class="more"><svg><use href="#i-cal"/></svg>Leximi im çdo ditë<svg><use href="#i-fwd"/></svg></span>`;
}

// ---------------------------------------------------------------- statistikat e muajit
const statView = { y: 0, m: 0 };
function openStats() {
  const d = new Date();
  statView.y = d.getFullYear();
  statView.m = d.getMonth();
  flushReading();
  renderStatsSheet();
}
const renderStatsSheet = safe(() => {
  const { y, m } = statView;
  const days = dayTotals();
  const now = new Date();
  const todayStr = ymd(now);
  const nDays = new Date(y, m + 1, 0).getDate();
  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const list = [];
  for (let d = 1; d <= nDays; d++) { const k = `${y}-${pad2(m + 1)}-${pad2(d)}`; list.push({ d, k, ...(days[k] || { p: 0, t: 0 }) }); }
  const pages = list.reduce((a, x) => a + x.p, 0);
  const secs = list.reduce((a, x) => a + x.t, 0);
  const active = list.filter((x) => x.p > 0 || x.t >= 60);
  const best = list.reduce((b, x) => (x.p > (b?.p || 0) ? x : b), null);
  const max = Math.max(1, ...list.map((x) => x.p));
  const isCur = y === now.getFullYear() && m === now.getMonth();
  $('#mTitle').textContent = `${MONTHS[m]} ${y}`;
  $('#mNext').disabled = isCur || new Date(y, m + 1, 1) > now;
  $('#mSum').innerHTML = `<div><b>${pages}</b><span>faqe</span></div>
    <div><b>${secs >= 60 ? fmtDur(secs) : '0 min'}</b><span>kohë leximi</span></div>
    <div><b>${active.length}</b><span>ditë leximi</span></div>
    <div><b>${active.length ? Math.round(pages / active.length) : 0}</b><span>faqe në ditë</span></div>`;
  let html = WD_SHORT.map((w) => `<span class="cal-h" role="columnheader">${w}</span>`).join('');
  html += '<span class="cal-x"></span>'.repeat(offset);
  for (const x of list) {
    const fut = x.k > todayStr;
    const lvl = x.p ? 0.18 + 0.62 * (x.p / max) : 0;
    const label = `${x.d} ${MONTHS[m]}: ${x.p} faqe${x.t >= 60 ? `, ${fmtDur(x.t)}` : ''}`;
    html += `<span class="cal-d${x.k === todayStr ? ' today' : ''}${fut ? ' fut' : ''}${x.p || x.t >= 60 ? ' has' : ''}${lvl >= 0.55 ? ' hi' : ''}" role="gridcell" aria-label="${label}" title="${label}" style="--lvl:${Math.round(lvl * 100)}%">
      <i>${x.d}</i>${x.p ? `<b>${x.p}</b>` : ''}${x.t >= 60 ? `<small>${fmtDur(x.t, true)}</small>` : ''}</span>`;
  }
  $('#cal').innerHTML = html;
  $('#mNote').textContent = best && best.p
    ? `Dita më e mirë: ${best.d} ${MONTHS[m]} · ${best.p} faqe${best.t >= 60 ? ` · ${fmtDur(best.t)}` : ''}`
    : isCur ? 'Ende asnjë faqe këtë muaj — shëno një ajet kur lexon dhe faqet numërohen vetë.' : 'Asnjë lexim i regjistruar në këtë muaj.';
});

function bmChip(el, text, link) {
  el.hidden = !text;
  if (!text) return;
  el.innerHTML = `<svg><use href="#i-bm"/></svg><span>${text}</span><svg><use href="#i-fwd"/></svg>`;
  el.dataset.link = link;
}

function renderJuzGrid() {
  const bj = val(S.bj);
  const wj = activeJuz();
  const wTag = activeWeekNo() > 1 ? 'aktual' : 'kjo javë';
  bmChip($('#bjChip'), bj && bj.j !== wj && `Shënjuesi: <b>${esc(surah(bj.s).sq)} ${bj.s}:${bj.a}</b> · Xhuzi ${bj.j}`, bj && `#/j/${bj.j}/${bj.s}:${bj.a}`);
  $('#juzGrid').innerHTML = META.juz.map((j) => {
    const su = surah(j.s[0]);
    const pr = juzProgress(j.n);
    const finished = pr.state === 'done' || pr.state === 'was-done';
    const label = pr.state === 'done' ? 'E përfunduar · <b>100%</b>'
      : pr.state === 'reading' ? `<b>${pr.read}</b> / ${pr.count} faqe · <b>${pr.pct}%</b>`
      : pr.state === 'was-done' ? `✓ E përfunduar · ${pr.count} faqe` : `${pr.count} faqe`;
    const bar = finished ? 100 : pr.pct;
    return `<li><button class="juz-card card${j.n === wj ? ' week' : ''}${pr.state === 'done' ? ' is-done' : ''}${pr.state === 'was-done' ? ' was-done' : ''}" data-j="${j.n}" aria-label="Xhuzi ${j.n}, ${pr.read} nga ${pr.count} faqe">
      <span class="n">${j.n}</span>
      <span class="from">${esc(su.sq)} ${j.s[0]}:${j.s[1]}</span>
      ${finished ? '<span class="seal" aria-hidden="true"><svg><use href="#i-check"/></svg></span>' : `<span class="jar">${arNum(j.n)}</span>`}
      ${j.n === wj && !finished ? `<span class="tag-w">${wTag}</span>` : ''}
      <span class="pr"><span class="bar"><span style="${pbar(bar)}"></span></span><span class="pt">${label}</span></span>
    </button></li>`;
  }).join('');
}

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ'’\- ]/g, '');
function renderSurahList() {
  // Shënjuesi i sureve shfaqet në kartën kryesore, ndaj çipi këtu nuk nevojitet.
  bmChip($('#bsChip'), null);
  const cur = currentSurah();
  const q = fold($('#surahSearch').value.trim());
  const list = META.surahs.filter((s) => !q || String(s.n) === q || fold(s.sq).includes(q) || fold(s.mn).includes(q) || fold(s.tr).includes(q));
  $('#surahList').innerHTML = list.length ? list.map((s) => {
    const pr = surahProgress(s.n);
    return `<li><button class="surah-row card${s.n === cur ? ' cur' : ''}" data-s="${s.n}">
      <span class="star-num">${s.n}</span>
      <span class="nm"><strong>${esc(s.sq)} <i>· ${esc(s.mn)}</i></strong><span>${s.c} ajete · ${s.r === 'M' ? 'Medinase' : 'Mekase'} · ${pr.count} faqe${pr.read ? ` · <b>${pr.read}/${pr.count}</b>` : ''}</span>
      ${pr.read ? `<span class="bar"><span style="${pbar(pr.pct)}"></span></span>` : ''}</span>
      <span class="ar-nm" lang="ar">${esc(s.ar)}</span>
    </button></li>`;
  }).join('') : '<li class="empty">Asnjë sure me këtë emër.</li>';
}

function renderPick() {
  const wj = activeJuz();
  $('#pickGrid').innerHTML = META.juz.map((j) => `<button data-assign="${j.n}" aria-pressed="${j.n === wj}" class="${isDone(j.n) || doneWeek(j.n) ? 'done' : ''}">${j.n}</button>`).join('');
}
function assignWeek(j) {
  // I njëjti xhuz: mbetet java kur u nis (që të numërohet "java e dytë", …).
  if (activeJuz() !== j) setVal('wj', { w: weekKey(), j });
  closeSheet(true);
  renderHome();
}

// ================================================================ QCF V4: Mus'hafi i Medinës me ngjyrat e texhvidit
// Çdo faqe e Mus'hafit të Medinës (1–604) ka fontin e vet me ngjyra (COLRv1); çdo fjalë shkruhet me kodin e saj.
// Kodet vijnë nga /api/qcf-text, fontet nga /api/qcf-font (të dyja ruhen në telefon pas herës së parë).
const QCF = { text: new Map(), faces: new Map(), warned: false };
const QCF_CDN = (p) => `https://verses.quran.foundation/fonts/quran/hafs/v4/colrv1/woff2/p${p}.woff2`;
const qcfFam = (p) => `QCF4 P${p}`;
const qcfSegs = (x) => QCF.text.get(x.s)?.[x.a] || null;
function surahSpan(pages) {
  let a = 999, b = 0;
  for (const pg of pages) for (const x of pg.items) { if (x.s < a) a = x.s; if (x.s > b) b = x.s; }
  return [a, b];
}
function qcfReady(pages) {
  const [a, b] = surahSpan(pages);
  for (let s = a; s <= b; s++) if (!QCF.text.has(s)) return false;
  return true;
}
async function qcfEnsure(pages) {
  const [a, b] = surahSpan(pages);
  const need = [];
  for (let s = a; s <= b; s++) if (!QCF.text.has(s)) need.push(s);
  if (!need.length) return;
  // Serveri mund të kthejë vetëm një pjesë herën e parë ("more"): pyetet sërish derisa të vijnë të gjitha.
  for (let round = 0; round < 12; round++) {
    const left = need.filter((s) => !QCF.text.has(s));
    if (!left.length) return;
    const lo = left[0], hi = Math.min(left[left.length - 1], lo + 39);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 45000);
    try {
      const r = await fetch(`/api/qcf-text?s=${lo}-${hi}`, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`qcf ${r.status}`);
      const j = await r.json();
      for (const [k, m] of Object.entries(j.s || {})) QCF.text.set(+k, m);
    } finally { clearTimeout(t); }
  }
  if (need.some((s) => !QCF.text.has(s))) throw new Error('qcf incomplete');
}
function qcfPalettes() {
  let el = document.getElementById('qcfPal');
  if (!el) { el = document.createElement('style'); el.id = 'qcfPal'; document.head.append(el); }
  const fams = [...QCF.faces.keys()].map((p) => `"${qcfFam(p)}"`).join(', ');
  // Natën: paleta e errët e fontit (1); ditën: e çelëta (0, parazgjedhje).
  el.textContent = fams ? `@font-palette-values --qcf-dark { font-family: ${fams}; base-palette: 1; }` : '';
}
function qcfFace(p) {
  let f = QCF.faces.get(p);
  if (f) return f;
  f = new FontFace(qcfFam(p), `url(/api/qcf-font?p=${p}) format('woff2'), url(${QCF_CDN(p)}) format('woff2')`, { display: 'block' });
  document.fonts.add(f);
  QCF.faces.set(p, f);
  qcfPalettes();
  return f;
}
function qcfHTML(segs, x) {
  const dWords = x ? String(x.d || '').trim().split(/\s+/).filter(Boolean) : [];
  const tokens = segs.flatMap(([p, c]) => c.split(' ').filter(Boolean).map((g) => [p, g]));
  const aligned = tokens.length === dWords.length;
  return tokens.map(([p, g], idx) => {
    const wi = aligned ? idx : (idx === tokens.length - 1 ? dWords.length - 1 : -1);
    const w = wi >= 0 ? dWords[wi] : '';
    const pronId = w ? detectPron(w) : null;
    const waqfId = w ? detectWaqf(w, 'd') : null;
    const primary = pronId || waqfId;
    const fam = qcfFam(p);
    if (!primary) return `<span class="qf" style="font-family:'${fam}'">${esc(g)}</span>`;
    const secondary = pronId && waqfId ? waqfId : null;
    const def = WAQF_DEFS[primary];
    const isEnd = wi === dWords.length - 1;
    const label = secondary ? `${def.badge} · ${WAQF_DEFS[secondary].badge}` : `${def.badge} — ${def.name}`;
    return `<span class="qf wq" data-wq="${primary}"${secondary ? ` data-wq2="${secondary}"` : ''} data-cat="${def.cat}" data-w="${esc(w)}"${isEnd ? ' data-end="1"' : ''} style="font-family:'${fam}'" tabindex="0" role="button" aria-label="${esc(label)}">${esc(g)}</span>`;
  }).join(' ');
}
function ayahItem(k) {
  for (const pg of R.pages) for (const x of pg.items) if (`${x.s}:${x.a}` === k) return x;
  return null;
}
// Nëse fontet e një faqeje nuk ngarkohen, ajetet e saj shkruhen me Scheherazade.
function qcfFallback(sec) {
  for (const at of $$('.at.q', sec)) {
    const x = ayahItem(at.closest('.ay')?.dataset.k);
    if (x) { at.classList.remove('q'); at.textContent = x.d; }
  }
}
// Fontet ngarkohen duke filluar nga faqja ku je; çdo faqe shfaqet kur fontet e saj janë gati.
async function qcfLoadFonts(startIdx = 0) {
  const token = R.token;
  const order = $$('#readerBody .pg.qw').sort((a, b) => Math.abs(+a.dataset.i - startIdx) - Math.abs(+b.dataset.i - startIdx));
  let i = 0;
  const worker = async () => {
    while (i < order.length) {
      const sec = order[i++];
      const ps = (sec.dataset.qp || '').split(',').filter(Boolean).map(Number);
      try { await Promise.all(ps.map((p) => qcfFace(p).load())); }
      catch {
        if (token !== R.token) return;
        qcfFallback(sec);
        if (!QCF.warned) { QCF.warned = true; toast('Disa faqe me texhvid nuk u ngarkuan (internet?). Po shfaqen me Scheherazade.', 4200); }
      }
      if (token !== R.token) return;
      sec.classList.remove('qw');
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}
async function qcfPrepare(pages) {
  try { await qcfEnsure(pages); return true; }
  catch {
    if (!QCF.warned) { QCF.warned = true; toast('Fonti me texhvid nuk u ngarkua — nevojitet internet herën e parë. Po përdoret Scheherazade.', 4500); }
    return false;
  }
}

// ================================================================ lexuesi
const R = { kind: '', n: 0, pages: [], idx: 0, token: 0, io: null, lastY: 0 };
const count = () => R.pages.length;

function surahHead(su) {
  const showB = su.b && su.n !== 1 && su.n !== 9;
  return `<div class="s-head"><div class="orn"><span class="ar-name" lang="ar">${esc(su.ar)}</span></div>
    <div class="sq">${su.n}. ${esc(su.sq)} · <i>${esc(su.mn)}</i> · ${su.c} ajete</div></div>
    ${showB ? `<div class="basmala ar-txt" lang="ar">${basmala()}</div>` : ''}`;
}

function pageHTML(pg, i) {
  const info = PAGES[pg.p];
  const key = textKey();
  const qcf = key === 'q';
  const qpages = new Set();
  const OPEN = '<div class="txt">';
  let ar = OPEN;
  let tr = '';
  for (const x of pg.items) {
    if (x.a === 1) {
      ar += `</div>${surahHead(surah(x.s))}${OPEN}`;
      tr += `<h4>${x.s}. ${esc(surah(x.s).sq)} — ${esc(surah(x.s).mn)}</h4>`;
    }
    // Numri i ajetit me shifra perëndimore (1, 2, 3 …)
    const segs = qcf && qcfSegs(x);
    if (segs) for (const [p] of segs) qpages.add(p);
    const sajda = SAJDA_VERSES.has(`${x.s}:${x.a}`);
    const at = segs ? `<span class="at q">${qcfHTML(segs, x)}</span>` : `<span class="at">${renderArWords((key !== 'q' && x[key]) || x.d, key === 'h' ? 'h' : 'd', !!settings.tajweed)}</span>`;
    const sTag = sajda ? ` <span class="sajda-tag" data-sajda="${x.s}:${x.a}" tabindex="0" role="button" aria-label="Ajet sexhdeje — kliko për udhëzim">۩ Sexhde</span>` : '';
    const sTr = sajda ? ` <span class="sajda-tr" data-sajda="${x.s}:${x.a}" tabindex="0" role="button">۩ Sexhde</span>` : '';
    ar += `<span class="ay" data-k="${x.s}:${x.a}">${at} <span class="an">${x.a}</span>${sTag}</span> `;
    tr += `<p data-k="${x.s}:${x.a}"><b>${x.s}:${x.a}</b><span class="tt">${esc(plain(x.t))}</span>${sTr}</p>`;
  }
  ar = (ar + '</div>').replaceAll(`${OPEN}</div>`, '');
  const j = juzOfPage(pg.p);
  const inJuz = pg.p - juzMeta(j).pg[0] + 1;
  const qattr = qpages.size ? ` data-qp="${[...qpages].join(',')}"` : '';
  return `<section class="pg${qpages.size ? ' qw' : ''}" data-i="${i}" data-p="${pg.p}"${qattr}>
    <div class="pg-row">
      <div class="pg-ar ar-txt" lang="ar">${ar}</div>
      <div class="pg-tr" lang="sq"><div class="tr-in">${tr}</div></div>
    </div>
    <div class="pg-sep"><span>Faqja <b>${info.n}</b> e Mus'hafit · xhuzi ${j}, ${inJuz}/${pageCount(juzMeta(j).pg)}</span></div>
  </section>`;
}

const endHTML = () => `<div class="end card" id="endCard" data-i="${count()}"></div>`;
const renderEnd = safe(() => {
  const el = $('#endCard');
  if (!el) return;
  let html;
  if (R.kind === 'k') {
    html = R.n === 30
      ? `<div class="big">100%</div><h3>Elhamdulilah! E përfundove hatmen</h3><p>Allahu ta pranoftë leximin dhe ta bëftë Kur'anin dritë të zemrës.</p>
         <div class="row"><button class="btn primary" data-act="khatnew">Fillo hatme të re</button></div>`
      : `<h3>Fundi i xhuzit ${R.n} të hatmes</h3><p>Mashallah! Vazhdo me xhuzin tjetër kur të jesh gati.</p>
         <div class="row"><button class="btn primary" data-act="next">Xhuzi ${R.n + 1} →</button></div>`;
  } else if (R.kind === 'j') {
    const done = isDone(R.n);
    const next = R.n < 30 ? R.n + 1 : 1;
    html = done
      ? `<div class="big">100%</div><h3>Elhamdulilah! Xhuzi ${R.n} u përfundua</h3><p>Allahu ta pranoftë leximin dhe ta shtoftë kuptimin.</p>
         <div class="row"><button class="btn" data-act="undone" data-j="${R.n}">Anulo</button><button class="btn primary" data-act="next">Xhuzi ${next} →</button></div>`
      : `<h3>Fundi i xhuzit ${R.n}</h3><p>Mashallah, arrite deri këtu! Shënoje si të përfunduar.</p>
         <div class="row"><button class="btn gold" data-act="done" data-j="${R.n}">✓ Përfundova xhuzin ${R.n}</button></div>`;
  } else {
    const su = surah(R.n);
    const next = R.n < 114 ? surah(R.n + 1) : null;
    const isKahf = R.fri && R.n === KAHF;
    const k = val(S.kf);
    const kahfDone = isKahf && k && k.w === weekKey() && k.d;
    html = `<h3>Fundi i sures ${esc(su.sq)}</h3><p>${isKahf ? 'Allahu ta bëftë dritë mes dy xhumave.' : 'Mashallah! Vazhdo me suren tjetër.'}</p>
      <div class="row">${isKahf ? (kahfDone ? '<span class="muted">✓ Kehfi u shënua për këtë xhuma</span>' : '<button class="btn gold" data-act="kahf">✓ E lexova Kehfin</button>') : ''}
      ${next && !R.fri ? `<button class="btn ${isKahf ? '' : 'primary'}" data-act="next">${next.n}. ${esc(next.sq)} →</button>` : ''}</div>`;
  }
  el.innerHTML = html;
});

async function loadUnit(kind, n) {
  let ayahs;
  if (kind === 'j' || kind === 'k') ayahs = (await loadJuz(n)).a;
  else {
    const su = surah(n);
    const j1 = su.j, j2 = juzOfPage(su.pg[1]);
    const parts = await Promise.all(Array.from({ length: j2 - j1 + 1 }, (_, k) => loadJuz(j1 + k)));
    ayahs = parts.flatMap((p) => p.a.filter((x) => x.s === n));
  }
  const pages = [];
  for (const x of ayahs) {
    const last = pages[pages.length - 1];
    if (last && last.p === x.p) last.items.push(x); else pages.push({ p: x.p, items: [x] });
  }
  return pages;
}

// ================================================================ ndryshimi i madhësisë së tekstit me dy gishta (pinch-to-scale font)
const FSZ = {
  pinching: false,
  startDist: 0,
  startSize: 30,
  startTrSize: 17,
  anchorEl: null,
  anchorTop: 0,
  moved: false,
  lastAt: 0,
  rafId: null,
};

const resetZoom = () => false;

function anchorAyahElement(cx, cy) {
  let el = null;
  if (typeof cx === 'number' && typeof cy === 'number') {
    el = document.elementFromPoint(cx, cy)?.closest?.('.ay, .pg-tr p');
  }
  if (!el) {
    const k = visibleAyah();
    if (k) el = $(`#readerBody .ay[data-k="${k}"]`);
  }
  if (!el) el = $('#readerBody .ay');
  return el;
}

function updateFontPinch(targetSize, targetTrSize) {
  targetSize = clamp(targetSize, 22, 50);
  targetTrSize = clamp(targetTrSize, 14, 26);

  const root = document.documentElement;
  root.style.setProperty('--ar-size', `${targetSize.toFixed(1)}px`);
  document.body.classList.toggle('ar-large', targetSize >= 34);
  root.style.setProperty('--tr-size', `${targetTrSize.toFixed(1)}px`);

  if (FSZ.anchorEl && FSZ.anchorEl.isConnected) {
    const curTop = FSZ.anchorEl.getBoundingClientRect().top;
    const diff = curTop - FSZ.anchorTop;
    if (Math.abs(diff) > 0.5) {
      if (paged()) {
        const pg = FSZ.anchorEl.closest('.pg');
        if (pg) pg.scrollTop += diff;
      } else {
        window.scrollBy({ top: diff, behavior: 'instant' });
      }
    }
  }

  const intSize = Math.round(targetSize);
  const intTr = Math.round(targetTrSize);
  const d = $('#fszDown'), u = $('#fszUp');
  if (d) d.disabled = intSize <= 22 && intTr <= 14;
  if (u) u.disabled = intSize >= 50 && intTr >= 26;
  const sr = $('#sizeRange'), trr = $('#trSizeRange');
  if (sr) sr.value = intSize;
  if (trr) trr.value = intTr;
  const so = $('#sizeOut'), tro = $('#trSizeOut');
  if (so) so.textContent = intSize;
  if (tro) tro.textContent = intTr;
}

function commitFontPinch() {
  const root = document.documentElement;
  const rawSize = parseFloat(root.style.getPropertyValue('--ar-size')) || settings.size;
  const rawTr = parseFloat(root.style.getPropertyValue('--tr-size')) || settings.trSize;
  const finalSize = Math.round(clamp(rawSize, 22, 50));
  const finalTr = Math.round(clamp(rawTr, 14, 26));

  if (finalSize !== settings.size || finalTr !== settings.trSize) {
    settings.size = finalSize;
    settings.trSize = finalTr;
    saveSettings();
    applySettings();
    remember('Cilësimet');
  } else {
    applySettings();
  }
}

function buildReader() {
  resetZoom(false);
  R.io?.disconnect();
  const body = $('#readerBody');
  body.innerHTML = R.pages.map(pageHTML).join('') + endHTML();
  R.io = new IntersectionObserver((ents) => {
    if (R.resizing) return;
    for (const e of ents) if (e.isIntersecting) setIdx(+e.target.dataset.i);
  }, paged() ? { root: body, threshold: 0.52 } : { rootMargin: '-35% 0px -60% 0px' });
  body.scrollLeft = 0;
  body._lastSX = 0;
  syncPagedWindow(0);
  for (const el of $$('.pg, .end', body)) R.io.observe(el);
  renderEnd();
  decorateBm();
  requestAnimationFrame(markOverflow);
}
// Përkthimi anash (ekran i gjerë): zbehje e butë lart/poshtë kur ka tekst për të lëvizur.
function trEdges(el) {
  const ovf = el.scrollHeight > el.clientHeight + 2;
  el.classList.toggle('ovf', ovf);
  el.classList.toggle('at-top', el.scrollTop < 4);
  el.classList.toggle('at-end', el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
}
const markOverflow = () => { for (const el of $$('#readerBody .tr-in')) trEdges(el); };
function rebuildReader() {
  if (!count()) return;
  const k = visibleAyah();
  const done = () => {
    buildReader();
    if (k) scrollToAyah(k, false); else goTo(R.idx, false);
    if (textKey() === 'q') qcfLoadFonts(Math.max(0, R.idx));
  };
  if (textKey() === 'q' && !qcfReady(R.pages)) { const token = R.token; qcfPrepare(R.pages).then(() => { if (token === R.token) done(); }); return; }
  done();
}
const paged = () => settings.pager !== 'scroll';
function visibleAyah() {
  if (paged()) {
    const pg = $(`#readerBody [data-i="${Math.max(0, R.idx)}"]`);
    if (!pg) return null;
    const t = pg.getBoundingClientRect().top + 10;
    for (const el of $$('.ay', pg)) if (el.getBoundingClientRect().bottom > t) return el.dataset.k;
    return null;
  }
  const top = $('.reader-top').getBoundingClientRect().bottom + 20;
  for (const el of $$('#readerBody .ay')) if (el.getBoundingClientRect().bottom > top) return el.dataset.k;
  return null;
}

function syncPagedWindow(center = R.idx) {
  const c = Math.max(0, center);
  const p = paged();
  for (const el of $$('#readerBody > .pg, #readerBody > .end')) {
    const far = p && Math.abs(+el.dataset.i - c) > 3;
    const wasFar = el.classList.contains('pg-far');
    el.classList.toggle('pg-far', far);
    if (!far && wasFar) for (const tr of $$('.tr-in', el)) trEdges(tr);
  }
}
function goTo(i, smooth = true) {
  resetZoom(false);
  i = clamp(i, 0, count());
  const el = $(`#readerBody [data-i="${i}"]`);
  if (!el) return;
  const firstAy = $('.ay', el)?.dataset.k;
  if (firstAy) R.curAyah = firstAy;
  if (paged()) { syncPagedWindow(i); el.scrollIntoView({ inline: 'start', block: 'nearest', behavior: smooth ? 'smooth' : 'instant' }); setIdx(i); return; }
  const top = i === 0 ? 0 : el.getBoundingClientRect().top + scrollY - 70;
  scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'instant' });
  setIdx(i);
}
function scrollToAyah(k, flash = true) {
  resetZoom(false);
  R.curAyah = k;
  const el = $(`#readerBody .ay[data-k="${k}"]`);
  if (!el) return;
  const pg = el.closest('.pg');
  if (paged() && pg) {
    syncPagedWindow(+pg.dataset.i);
    pg.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'instant' });
    pg.scrollTop = Math.max(0, el.getBoundingClientRect().top - pg.getBoundingClientRect().top + pg.scrollTop - pg.clientHeight * 0.28);
  } else {
    const top = el.getBoundingClientRect().top + scrollY - Math.max(($('.reader-top')?.offsetHeight || 48) + 12, innerHeight * 0.25);
    scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  }
  if (pg) setIdx(+pg.dataset.i);
  if (flash) for (const x of $$(`#readerBody [data-k="${k}"]`)) { x.classList.remove('flash'); void x.offsetWidth; x.classList.add('flash'); }
}

function setIdx(i) {
  if (i === R.idx) return;
  R.idx = i;
  syncPagedWindow(i);
  updatePill();
}

// Numëruesi: ku jam tani dhe sa faqe kam përfunduar (shënjuesi)
const updatePill = safe(() => {
  if (route.name !== 'reader' || !count()) return;
  const n = count();
  const pos = Math.min(Math.max(R.idx, 0) + 1, n);
  $('#pillPg').innerHTML = `<span class="lbl">Faqja </span><b>${pos}</b> / ${n}`;
  const mp = printed(R.pages[pos - 1].p);
  $('#pillMp').innerHTML = `<svg><use href="#i-book"/></svg><span class="lbl">Mus'hafi </span><b>${mp}</b>`;
  $('#pillMp').title = `Faqja ${mp} e Mus'hafit`;
  const b = bmOf();
  const pr = R.fri ? kahfProgress() : R.kind === 'j' ? juzProgress(R.n) : R.kind === 'k' ? khatJuzProg(R.n) : surahProgress(R.n);
  const showBm = !!b && bmInUnit(b);
  $('#pillBm').hidden = !showBm && !pr.read;
  $('#pillBmTxt').textContent = `${pr.read}/${pr.count}`;
  $('#pillBar').style.width = `${pr.pct}%`;
  $('#pillBar').style.setProperty('--pc', pcol(pr.pct));
  $('#pill').setAttribute('aria-label', `Faqja ${pos} nga ${n}, faqja ${mp} e Mus'hafit.${showBm ? ' Shko te shënjuesi.' : ''}`);
  const bmBtn = $('#bmBtn');
  if (bmBtn) {
    bmBtn.classList.toggle('on', showBm);
    bmBtn.setAttribute('aria-label', showBm ? `Shko te shënjuesi (${b.s}:${b.a})` : 'Nuk ka ajet të shënuar');
    bmBtn.title = showBm ? `Shko te ajeti ${b.s}:${b.a}` : 'Prek një ajet për ta shënuar';
  }
});

// ================================================================ shënjuesi = progresi
const friBm = () => { const b = val(S.bf); return b && b.w === weekKey() ? b : null; };
function kahfProgress() {
  const su = surah(KAHF), count = pageCount(su.pg), k = val(S.kf);
  const read = k && k.w === weekKey() ? (k.d ? count : clamp(k.p - su.pg[0] + 1, 0, count)) : 0;
  return { read, count, pct: Math.round((read / count) * 100) };
}
const bmOf = () => (R.fri ? friBm() : R.kind === 'j' ? val(S.bj) : R.kind === 'k' ? val(S.bk) : val(S.bs));
const bmInUnit = (b) => (R.kind === 's' ? b.s === R.n : b.j === R.n);
function decorateBm() {
  for (const el of $$('#readerBody .bm')) el.classList.remove('bm');
  const b = bmOf();
  if (b && bmInUnit(b)) for (const el of $$(`#readerBody [data-k="${b.s}:${b.a}"]`)) el.classList.add('bm');
}
function toggleAyahBm(k) {
  R.curAyah = k;
  const [s, a] = k.split(':').map(Number);
  const pg = R.pages.find((g) => g.items.some((x) => x.s === s && x.a === a));
  if (!pg) return;
  const field = R.fri ? 'bf' : R.kind === 'j' ? 'bj' : R.kind === 'k' ? 'bk' : 'bs';
  const b = R.fri ? friBm() : val(S[field]);
  if (b && b.s === s && b.a === a && bmInUnit(b)) {
    setVal(field, null);
    toast('Shënjuesi u hoq (progresi mbetet).', 4000, undoAction());
  } else if (R.fri) {
    // Kehfi i xhumasë: vetëm shënjuesi i vet dhe progresi i kësaj xhumaje; shënjuesi i sureve mbetet ku ishte
    const w = weekKey(), kf = val(S.kf), su = surah(KAHF);
    const before = kf && kf.w === w ? (kf.d ? su.pg[1] : kf.p) : su.pg[0] - 1;
    const last = pg.p === su.pg[1] && a === su.c;
    setVal('bf', { s, a, p: pg.p, w });
    setVal('kf', { w, p: pg.p, ...((kf && kf.w === w && kf.d) || last ? { d: 1 } : {}) });
    if (!(kf && kf.w === w && kf.d)) logAdd(pg.p - before);
    updateWeekTotal();
    const pr = kahfProgress();
    toast(`🔖 Kehfi i xhumasë · ${s}:${a} · ${pr.read}/${pr.count} faqe`, 4000, undoAction());
  } else if (R.kind === 'k') {
    const prev = val(S.bk)?.p ?? juzMeta(R.n).pg[0] - 1;
    setVal('bk', { j: R.n, s, a, p: pg.p });
    if (!val(S.kt)) setVal('kt', { start: ymd(), days: 0 });
    const d = pg.p - prev;
    if (Math.abs(d) <= 40) logAdd(d);
    updateWeekTotal();
    const k = khatInfo();
    toast(`🔖 Hatmja · ${surah(s).sq} ${s}:${a} · ${k.read}/${k.total} faqe · ${k.pct}%`, 4000, undoAction());
  } else {
    const w = weekKey();
    // Faqet ndërmjet shënjuesit të vjetër dhe të riut numërohen si të lexuara sot
    // (lëvizja prapa e korrigjon numrin; një xhuz i përfunduar këtë javë nuk numërohet sërish).
    const before = R.kind === 'j' && isDone(R.n) ? null : unitPos(R.kind, R.n);
    if (R.kind === 'j') {
      setVal('bj', { j: R.n, s, a, p: pg.p });
      setKey('pg', R.n, { w, c: pg.p });
      keepOnly('pg', R.n);
      if (!activeJuz()) setVal('wj', { w, j: R.n });
    } else {
      setVal('bs', { s, a, p: pg.p });
      setKey('sp', s, pg.p);
      keepOnly('sp', s);
    }
    // (7.6: Kehfi i xhumasë ka shënjuesin dhe progresin e vet — leximi i sures 18 këtu nuk e prek)
    if (before !== null) logAdd(pg.p - before);
    updateWeekTotal();
    const pr = R.kind === 'j' ? juzProgress(R.n) : surahProgress(R.n);
    toast(`🔖 ${surah(s).sq} ${s}:${a} · ${pr.read}/${pr.count} faqe · Mus'hafi f. ${printed(pg.p)}`, 4000, undoAction());
  }
  decorateBm();
  updatePill();
}

function markDone(j, on) {
  const w = weekKey();
  if (on) {
    if (!isDone(j)) logAdd(juzMeta(j).pg[1] - unitPos('j', j));
    setKey('done', j, w);
    setKey('pg', j, { w, c: juzMeta(j).pg[1] });
    keepOnly('pg', j);
    const bj = val(S.bj);
    if (bj && bj.j !== j) setVal('bj', null);
    if (!activeJuz()) setVal('wj', { w, j });
    toast(`Elhamdulilah! Xhuzi ${j} u përfundua. Allahu ta pranoftë.`, 3600);
  } else setKey('done', j, null);
  updateWeekTotal();
  renderEnd();
  updatePill();
}
function markKahf() {
  const k = val(S.kf);
  const su = surah(KAHF);
  const from = Math.max(su.pg[0] - 1, k && k.w === weekKey() ? k.p : 0, R.fri ? 0 : unitPos('s', KAHF));
  if (!(k && k.w === weekKey() && k.d)) logAdd(su.pg[1] - from);
  setVal('kf', { w: weekKey(), p: surah(KAHF).pg[1], d: 1 });
  updateWeekTotal();
  toast('Allahu ta pranoftë! Kehfi u shënua për këtë xhuma.', 3200);
  renderEnd();
  updatePill();
}

async function openReader(kind, n, target) {
  $('#home').hidden = true;
  $('#reader').hidden = false;
  $('#reader').classList.remove('hide-bars');
  $('#reader').dataset.kind = R.fri ? 'f' : kind; // ngjyra e shënjuesit: ari për xhuzin, blu për suret, e gjelbër për hatmen
  document.documentElement.style.setProperty('--rtop', `${$('.reader-top').offsetHeight}px`);
  syncImmersive();
  const token = ++R.token;
  if (kind === 'k') {
    const jm = juzMeta(n);
    $('#rTitle').textContent = `Hatmja · Xhuzi ${n}`;
    $('#rSub').textContent = `${surah(jm.s[0]).sq} ${jm.s.join(':')} – ${surah(jm.e[0]).sq} ${jm.e.join(':')} · ${pageCount(jm.pg)} faqe`;
  } else if (kind === 'j') {
    const jm = juzMeta(n);
    $('#rTitle').textContent = `Xhuzi ${n}${activeJuz() === n ? (activeWeekNo() > 1 ? ` · java e ${ordinal(activeWeekNo())}` : ' · kjo javë') : ''}`;
    $('#rSub').textContent = `${surah(jm.s[0]).sq} ${jm.s.join(':')} – ${surah(jm.e[0]).sq} ${jm.e.join(':')} · ${pageCount(jm.pg)} faqe`;
  } else if (R.fri) {
    const su = surah(n);
    $('#rTitle').textContent = `Kehfi i xhumasë · ${su.sq}`;
    $('#rSub').textContent = `${su.c} ajete · ${pageCount(su.pg)} faqe · shënjues më vete`;
  } else {
    const su = surah(n);
    $('#rTitle').textContent = `${n}. ${su.sq} — ${su.mn}`;
    $('#rSub').textContent = `${su.c} ajete · ${su.r === 'M' ? 'Medinase' : 'Mekase'} · ${pageCount(su.pg)} faqe`;
  }
  $('#readerBody').innerHTML = '<div class="loading">Duke ngarkuar…</div>';
  $('#pillPg').textContent = '';
  let pages;
  try { pages = await loadUnit(kind, n); } catch {
    if (token === R.token) $('#readerBody').innerHTML = '<div class="loading">Teksti nuk u ngarkua. Kontrollo lidhjen dhe provo përsëri.</div>';
    return;
  }
  if (token !== R.token) return;
  const qcf = textKey() === 'q' && (await qcfPrepare(pages));
  if (token !== R.token) return;
  Object.assign(R, { kind, n, pages, idx: -1 });
  // Objektivi: ajeti nga lidhja, përndryshe shënjuesi i kësaj njësie, përndryshe fillimi.
  let ayah = target && target.includes(':') ? target : null;
  if (!ayah) { const b = bmOf(); if (b && bmInUnit(b)) ayah = `${b.s}:${b.a}`; }
  let ti = 0;
  if (ayah) { const [s, a] = ayah.split(':').map(Number); ti = Math.max(0, pages.findIndex((g) => g.items.some((x) => x.s === s && x.a === a))); }
  if (qcf) {
    // Fontet e faqes ku do të hapet ngarkohen para shfaqjes, që faqja të mos lëvizë pasi del.
    const ps = new Set();
    for (const x of pages[ti].items) for (const [p] of qcfSegs(x) || []) ps.add(p);
    await Promise.race([Promise.all([...ps].map((p) => qcfFace(p).load())).catch(() => {}), new Promise((r) => setTimeout(r, 6000))]);
    if (token !== R.token) return;
  }
  buildReader();
  scrollTo(0, 0);
  setIdx(0);
  R.curAyah = ayah || visibleAyah();
  requestAnimationFrame(() => { if (token === R.token && ayah) scrollToAyah(ayah, !!target); });
  if (qcf) qcfLoadFonts(ti);
}

// ================================================================ sinkronizimi (UI)
const renderSync = safe(() => {
  $('#myCode').textContent = fmtCode(sync.code);
  const img = $('#qrImg');
  const src = `/api/qr?code=${sync.code}`;
  if (img.getAttribute('src') !== src) { img.hidden = false; img.src = src; }
  $('#iosHint').hidden = !isIOS;
  const list = Object.entries(S.dv).filter(([, e]) => val(e)).map(([id, e]) => ({ id, ...val(e) }))
    .sort((a, b) => (b.id === DEV_ID) - (a.id === DEV_ID) || b.l - a.l);
  if (!list.some((d) => d.id === DEV_ID)) list.unshift({ id: DEV_ID, n: deviceName(), l: Date.now() });
  $('#deviceList').innerHTML = list.map((d) => {
    const me = d.id === DEV_ID;
    return `<li><span class="dv-ic"><svg><use href="#${/iPhone|iPad|Android/.test(d.n) ? 'i-phone' : 'i-laptop'}"/></svg></span>
      <span class="dv-t"><strong>${esc(d.n)}</strong><span>${me ? 'Kjo pajisje' : `Aktive ${ago(d.l)}`}</span></span>
      ${me ? '<span class="tag">Kjo</span>' : `<button class="icon-btn" data-forget="${d.id}" aria-label="Hiqe nga lista"><svg><use href="#i-close"/></svg></button>`}</li>`;
  }).join('') + (list.length === 1 ? '<li class="empty">Ende asnjë pajisje tjetër — shto një më poshtë.</li>' : '');
  renderSyncStatus();
});
function renderSyncStatus() {
  const hero = $('#syncHero');
  if (!hero) return;
  const others = Object.entries(S.dv).filter(([id, e]) => id !== DEV_ID && val(e)).length;
  const time = sync.lastOk ? new Date(sync.lastOk).toLocaleTimeString('sq-AL', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  const [title, text] = {
    idle: ['Duke u lidhur…', ''],
    busy: ['Duke sinkronizuar…', 'Një çast'],
    ok: [others ? 'Sinkronizuar' : 'Gati për sinkronizim', `Përditësuar ${time}${others ? ` · ${others + 1} pajisje` : ''}`],
    offline: ['Pa internet', 'Ndryshimet ruhen dhe dërgohen vetë më vonë.'],
    error: ['Sinkronizimi dështoi', 'Do të provohet vetë pas një minute.'],
    off: ['Vetëm në këtë pajisje', 'Sinkronizimi nuk është aktiv në server.'],
  }[sync.status] || ['', ''];
  hero.dataset.s = sync.status;
  $('#syncTitleText').textContent = title;
  $('#syncText').textContent = text;
  $('#retryBtn').hidden = !['error', 'offline', 'off'].includes(sync.status);
}
async function shareLink() {
  const url = `${location.origin}/?k=${sync.code}`;
  if (navigator.share) {
    try { await navigator.share({ title: 'JUZ', text: 'Hape këtë lidhje për të lidhur leximin në JUZ:', url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast('Lidhja u kopjua'); } catch { prompt('Kopjo lidhjen:', url); }
}
function tryJoin(raw) {
  const code = extractCode(raw);
  const err = $('#joinErr');
  err.hidden = true;
  if (!CODE_RE.test(code)) { err.textContent = 'Kodi ka 10 shkronja dhe shifra, p.sh. ABCDE-23456.'; err.hidden = false; return; }
  if (code === sync.code) { err.textContent = 'Ky është kodi i kësaj pajisjeje — shkruaje në pajisjen tjetër.'; err.hidden = false; return; }
  if (!confirm(`Ta lidh këtë pajisje me ${fmtCode(code)}?\n\nShënjuesit dhe progresi i të dyja pajisjeve bashkohen; asgjë nuk fshihet.`)) return;
  $('#joinInput').value = '';
  useCode(code, `U lidhët me ${fmtCode(code)}`);
}
function renderAbout() {
  if (META.tr?.version) $('#trVersion').textContent = META.tr.version;
  const v = $('#aboutVersion');
  v.textContent = `Të dhënat: ${META.built}`;
  if ('caches' in window) caches.keys().then((ks) => { const k = ks.find((x) => x.startsWith('juz-')); if (k) v.textContent = `Versioni: ${k} · Të dhënat: ${META.built}`; }).catch(() => {});
  const apk = $('#apkLink');
  if (apk) apk.hidden = !!window.JuzAndroid;
}

// ================================================================ përkthimi i një ajeti (gishti i mbajtur)
const AUDIO_CACHE = 'juz-audio-1';
const pad3 = (n) => String(n).padStart(3, '0');
const AUD = { el: null, blobUrl: '', kind: '', lastKind: 'ayah', token: 0, ctx: null, ayEl: null };
function setPopMini(on) {
  $('#waqfPop')?.classList.toggle('mini', !!on);
}
function syncMiniBar() {
  const mw = $('#wpMiniWord'), mb = $('#wpMiniBadge');
  if (mw) mw.innerHTML = $('#wpWord')?.innerHTML || '';
  if (mb) mb.textContent = $('#wpBadge')?.textContent || '';
}
function resetAudioBtns() {
  const bw = $('#wpPlayWord'), ba = $('#wpPlayAyah'), bm = $('#wpMiniPlay');
  if (bw) { bw.classList.remove('playing', 'loading'); bw.textContent = '▶ Fjala'; }
  if (ba) { ba.classList.remove('playing', 'loading'); ba.textContent = '▶ Ajeti · El-Husari'; }
  if (bm) { bm.classList.remove('playing', 'loading'); bm.textContent = '▶ Përsërit'; }
}
function stopAudio() {
  AUD.token++;
  AUD.kind = '';
  if (AUD.ayEl) { AUD.ayEl.classList.remove('playing-ay'); AUD.ayEl = null; }
  if (AUD.el) {
    try { AUD.el.pause(); AUD.el.src = ''; } catch {}
    AUD.el = null;
  }
  if (AUD.blobUrl) {
    try { URL.revokeObjectURL(AUD.blobUrl); } catch {}
    AUD.blobUrl = '';
  }
  resetAudioBtns();
}
function getWordContext(el) {
  if (!el) return null;
  const k = el.closest?.('.ay')?.dataset?.k
    || (el.closest?.('#ayAr') ? $('#sheet-ayah')?.dataset?.k : null)
    || el.dataset?.sajda
    || null;
  if (!k || !k.includes(':')) return null;
  const [s, a] = k.split(':').map(Number);
  if (!s || !a) return null;
  if (el.dataset?.sajda) return { s, a, w: 0 };
  const box = el.closest?.('.at, #ayAr');
  if (!box) return { s, a, w: 0 };
  let prefix = '';
  let found = false;
  const walk = (node) => {
    if (found) return;
    if (node === el) { found = true; return; }
    if (node.nodeType === 3) { prefix += node.nodeValue || ''; return; }
    if (node.nodeType === 1) {
      if (node.classList?.contains('an')) return;
      for (let c = node.firstChild; c && !found; c = c.nextSibling) walk(c);
    }
  };
  walk(box);
  const trimmed = prefix.trim();
  const w = !trimmed ? 1 : trimmed.split(/\s+/).length + (/\s$/.test(prefix) ? 1 : 0);
  return { s, a, w };
}
function setPopupAudio(ctx) {
  stopAudio();
  AUD.ctx = ctx;
  const row = $('#wpAudio');
  if (!row) return;
  if (!ctx) { row.hidden = true; return; }
  row.hidden = false;
  const bw = $('#wpPlayWord');
  if (bw) bw.hidden = !(ctx.w > 0);
}
async function playQuranAudio(kind) {
  const ctx = AUD.ctx;
  if (!ctx) return;
  if (AUD.kind === kind) { stopAudio(); return; }
  stopAudio();
  const token = AUD.token;
  AUD.kind = kind;
  AUD.lastKind = kind;
  syncMiniBar();
  setPopMini(true);
  const btn = kind === 'word' ? $('#wpPlayWord') : $('#wpPlayAyah');
  const bm = $('#wpMiniPlay');
  if (btn) { btn.classList.add('loading'); btn.textContent = '⏳ …'; }
  if (bm) { bm.classList.add('loading'); bm.textContent = '⏳ …'; }
  const url = kind === 'word'
    ? `https://audio.qurancdn.com/wbw/${pad3(ctx.s)}_${pad3(ctx.a)}_${pad3(ctx.w)}.mp3`
    : `https://everyayah.com/data/Husary_Muallim_128kbps/${pad3(ctx.s)}${pad3(ctx.a)}.mp3`;
  try {
    let res = null;
    if ('caches' in window) {
      try {
        const c = await caches.open(AUDIO_CACHE);
        res = await c.match(url);
      } catch {}
    }
    if (!res) {
      const fetched = await fetch(url);
      if (token !== AUD.token) return;
      if (fetched.status === 404 && kind === 'word') {
        playQuranAudio('ayah');
        return;
      }
      if (!fetched.ok) throw new Error(`audio ${fetched.status}`);
      if ('caches' in window) {
        try {
          const c = await caches.open(AUDIO_CACHE);
          c.put(url, fetched.clone()).catch(() => {});
        } catch {}
      }
      res = fetched;
    }
    const blob = await res.blob();
    if (token !== AUD.token) return;
    const blobUrl = URL.createObjectURL(blob);
    AUD.blobUrl = blobUrl;
    const audio = new Audio(blobUrl);
    AUD.el = audio;
    if (kind === 'ayah') {
      const ayEl = $(`#readerBody .ay[data-k="${ctx.s}:${ctx.a}"]`);
      if (ayEl) { ayEl.classList.add('playing-ay'); AUD.ayEl = ayEl; }
    }
    audio.addEventListener('ended', () => { if (token === AUD.token) stopAudio(); });
    audio.addEventListener('error', () => { if (token === AUD.token) { stopAudio(); toast('Audioja nuk u lëshua.', 2600); } });
    if (btn) {
      btn.classList.remove('loading');
      btn.classList.add('playing');
      btn.textContent = kind === 'word' ? '⏹ Fjala' : '⏹ Ajeti';
    }
    if (bm) {
      bm.classList.remove('loading');
      bm.classList.add('playing');
      bm.textContent = '⏹ Ndal';
    }
    await audio.play();
  } catch {
    if (token !== AUD.token) return;
    stopAudio();
    toast('Kërkohet internet herën e parë për ta dëgjuar audion.', 3200);
  }
}

let activeWqEl = null;
let tjInspect = false;
function setTjInspect(on) {
  tjInspect = !!on;
  $('#reader')?.classList.toggle('tj-inspect', tjInspect);
  const btn = $('#tjBar');
  if (btn) {
    btn.classList.toggle('on', tjInspect);
    btn.setAttribute('aria-pressed', String(tjInspect));
  }
  if (tjInspect && !settings.tajweed) setSetting('tajweed', true);
  if (!tjInspect && $('#waqfPop')?.dataset?.cat?.startsWith('tj-')) closeWaqfPop();
}
function findNearestInspect(e, scope, maxDist = 28) {
  const directTj = e.target?.closest?.('span[class^="tj-"]');
  if (directTj) return directTj;
  const directWq = e.target?.closest?.('.wq');
  if (directWq) return directWq;
  if (!scope || e.clientX == null || e.clientY == null) return null;
  const x = e.clientX, y = e.clientY;
  let best = null, bestD = maxDist;
  for (const sp of $$('.wq, span[class^="tj-"]', scope)) {
    for (const r of sp.getClientRects()) {
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = sp; }
    }
  }
  return best;
}
function extractWordHTML(span) {
  if (!span) return '';
  let before = '', after = '';
  let n = span.previousSibling;
  while (n) {
    if (n.nodeType === 3) {
      const s = n.nodeValue || '';
      const sp = s.search(/\s[^\s]*$/);
      if (sp >= 0) { before = esc(s.slice(sp + 1)) + before; break; }
      before = esc(s) + before;
    } else if (n.nodeType === 1) {
      if (n.classList.contains('an')) break;
      before = esc(n.textContent || '') + before;
    }
    n = n.previousSibling;
  }
  n = span.nextSibling;
  while (n) {
    if (n.nodeType === 3) {
      const s = n.nodeValue || '';
      const sp = s.search(/\s/);
      if (sp >= 0) { after += esc(s.slice(0, sp)); break; }
      after += esc(s);
    } else if (n.nodeType === 1) {
      if (n.classList.contains('an')) break;
      after += esc(n.textContent || '');
    }
    n = n.nextSibling;
  }
  const cls = (span.className.match(/\btj-[a-z0-9-]+/) || [''])[0];
  const mid = cls ? `<span class="${cls}">${esc(span.textContent || '')}</span>` : esc(span.textContent || '');
  return `${before}${mid}${after}`;
}
function closeWaqfPop() {
  stopAudio();
  setPopMini(false);
  const pop = $('#waqfPop');
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  activeWqEl?.classList.remove('active', 'tj-active');
  activeWqEl = null;
}
function showWaqfPop(el) {
  const id = el?.dataset?.wq;
  const def = WAQF_DEFS[id];
  const pop = $('#waqfPop');
  if (!def || !pop) return;
  haptic(6);
  setPopMini(false);
  activeWqEl?.classList.remove('active', 'tj-active');
  activeWqEl = el;
  el.classList.add('active');
  pop.dataset.cat = def.cat;
  $('#wpSym').textContent = def.sym;
  $('#wpBadge').textContent = def.badge;
  $('#wpName').textContent = def.name;
  const primaryDesc = el.dataset.end === '1' && def.descEnd ? def.descEnd : def.desc;
  const def2 = el.dataset.wq2 ? WAQF_DEFS[el.dataset.wq2] : null;
  if (def2) {
    const secDesc = el.dataset.end === '1' && def2.descEnd ? def2.descEnd : def2.desc;
    $('#wpDesc').innerHTML = `${esc(primaryDesc)}<div class="wp-desc-sub"><b>${esc(def2.sym)} · ${esc(def2.badge)}:</b> ${esc(secDesc)}</div>`;
  } else {
    $('#wpDesc').textContent = primaryDesc;
  }
  const how = $('#wpHow');
  if (how) { how.hidden = true; how.innerHTML = ''; }
  const dua = $('#wpDua');
  if (dua) { dua.hidden = true; dua.innerHTML = ''; }
  setPopupAudio(getWordContext(el));
  $('#wpWord').textContent = el.dataset.w || el.textContent || '';
  pop.hidden = false;
}
function showTajweedPop(el, forcedId) {
  const id = forcedId || el?.dataset?.tj || el?.className?.match(/\btj-([a-z0-9-]+)/)?.[1];
  const def = TAJWEED_BY_ID[id];
  const pop = $('#waqfPop');
  if (!def || !pop) return;
  clearTimeout(toastTimer);
  const t = $('#toast');
  if (t) t.hidden = true;
  haptic(6);
  setPopMini(false);
  activeWqEl?.classList.remove('active', 'tj-active');
  activeWqEl = el;
  if (el && !el.classList.contains('tj-chip')) el.classList.add('tj-active');
  pop.dataset.cat = `tj-${def.id}`;
  $('#wpSym').textContent = def.sym;
  $('#wpBadge').textContent = def.badge;
  $('#wpName').textContent = def.name;
  $('#wpDesc').textContent = def.desc;
  const how = $('#wpHow');
  if (how) {
    how.innerHTML = `<b>Si lexohet:</b> ${esc(def.how)}`;
    how.hidden = false;
  }
  const dua = $('#wpDua');
  if (dua) { dua.hidden = true; dua.innerHTML = ''; }
  setPopupAudio(el && !el.classList.contains('tj-chip') ? getWordContext(el) : null);
  $('#wpWord').innerHTML = el && !el.classList.contains('tj-chip') ? extractWordHTML(el) : esc(def.sym);
  pop.hidden = false;
}
function showSajdaPop(el) {
  const pop = $('#waqfPop');
  if (!pop) return;
  haptic(8);
  setPopMini(false);
  activeWqEl?.classList.remove('active', 'tj-active');
  activeWqEl = el;
  el.classList.add('active');
  pop.dataset.cat = SAJDA_INFO.cat;
  $('#wpSym').textContent = SAJDA_INFO.sym;
  $('#wpBadge').textContent = SAJDA_INFO.badge;
  const k = el.dataset.sajda || '';
  const entry = SAJDA_LIST.find(([vk]) => vk === k);
  $('#wpName').textContent = entry ? `${SAJDA_INFO.name} (${entry[1]})` : SAJDA_INFO.name;
  $('#wpDesc').textContent = SAJDA_INFO.desc;
  const how = $('#wpHow');
  if (how) { how.hidden = true; how.innerHTML = ''; }
  const dua = $('#wpDua');
  if (dua) {
    dua.innerHTML = `<p class="dua-ar ar-txt" lang="ar">${esc(SAJDA_INFO.duaAr)}</p><p class="dua-tr">${esc(SAJDA_INFO.duaTr)}</p><p class="dua-sq">${esc(SAJDA_INFO.duaSq)}</p>`;
    dua.hidden = false;
  }
  setPopupAudio(getWordContext(el));
  $('#wpWord').textContent = k ? `Ajeti ${k}` : '۩';
  pop.hidden = false;
}
function renderWaqfSheet() {
  const box = $('#waqfList');
  if (!box || box.childElementCount) return;
  const card = (id) => {
    const d = WAQF_DEFS[id];
    return `<article class="wq-card" data-cat="${d.cat}">
      <div class="wq-sym ar-txt" lang="ar">${esc(d.sym)}</div>
      <div class="wq-info">
        <div class="wq-top"><span class="wp-badge">${esc(d.badge)}</span><strong>${esc(d.name)}</strong></div>
        <p>${esc(d.desc)}</p>
      </div>
    </article>`;
  };
  const sajdaCards = SAJDA_LIST.map(([k, label]) => {
    const s = +k.split(':')[0];
    return `<button type="button" class="sajda-jump" data-goto-sajda="${k}" data-s="${s}"><b>${esc(label)}</b><span>۩ →</span></button>`;
  }).join('');
  const tjCards = TAJWEED_RULES.map((r) => `<article class="wq-card" data-cat="tj-${r.id}">
    <div class="wq-sym ar-txt" lang="ar">${esc(r.sym)}</div>
    <div class="wq-info">
      <div class="wq-top"><span class="wp-badge">${esc(r.badge)}</span><strong>${esc(r.name)}</strong></div>
      <p>${esc(r.desc)}</p>
      <p class="wq-how"><b>Si lexohet:</b> ${esc(r.how)}</p>
    </div>
  </article>`).join('');
  box.innerHTML = `
    <h3 class="waqf-sec">Ngjyrat e Texhvidit</h3>
    ${tjCards}
    <h3 class="waqf-sec">Shenjat e ndalimit (Vakfi)</h3>
    ${WAQF_ORDER.map(card).join('')}
    <h3 class="waqf-sec">Shqiptimet e veçanta në Kur’an</h3>
    ${PRON_ORDER.map(card).join('')}
    <h3 class="waqf-sec">14 Ajetet e Sexhdes së leximit (۩)</h3>
    <article class="wq-card" data-cat="sajda">
      <div class="wq-sym ar-txt" lang="ar">${esc(SAJDA_INFO.sym)}</div>
      <div class="wq-info">
        <div class="wq-top"><span class="wp-badge">${esc(SAJDA_INFO.badge)}</span><strong>${esc(SAJDA_INFO.name)}</strong></div>
        <p>${esc(SAJDA_INFO.desc)}</p>
      </div>
    </article>
    <div class="sajda-grid">${sajdaCards}</div>`;
}

function showAyah(k) {
  closeWaqfPop();
  const x = ayahItem(k);
  if (!x) return;
  const su = surah(x.s);
  const sheet = $('#sheet-ayah');
  sheet.dataset.k = k;
  $('#ayTitle').textContent = `${su.sq} ${x.s}:${x.a}`;
  $('#aySub').textContent = `${su.mn} · Mus'hafi f. ${printed(x.p)}`;
  const ar = $('#ayAr');
  const src = $(`#readerBody .ay[data-k="${k}"] .at`);
  if (src && src.classList.contains('q')) { ar.innerHTML = src.innerHTML; ar.className = 'ay-ar ar-txt q'; }
  else {
    const hk = textKey() === 'h' ? 'h' : 'd';
    ar.innerHTML = renderArWords((hk === 'h' && x.h) || x.d, hk, !!settings.tajweed);
    ar.className = 'ay-ar ar-txt';
  }
  $('#ayTr').textContent = plain(x.t);
  const b = bmOf();
  const on = b && bmInUnit(b) && `${b.s}:${b.a}` === k;
  $('#ayBm').innerHTML = `<svg><use href="#i-bm"/></svg> ${on ? 'Hiqe shënjuesin' : 'Shëno këtu'}`;
  $('#ayPrev').disabled = !ayahNear(k, -1);
  $('#ayNext').disabled = !ayahNear(k, 1);
  if ($('#sheet-ayah').hidden) openSheet('ayah');
}
// ajeti para/pas këtij, brenda asaj që po lexohet (xhuzi ose surja)
function ayahNear(k, d) {
  const all = R.pages.flatMap((pg) => pg.items);
  const i = all.findIndex((x) => `${x.s}:${x.a}` === k);
  const x = i < 0 ? null : all[i + d];
  return x ? `${x.s}:${x.a}` : null;
}
function stepAyah(d) {
  const k = ayahNear($('#sheet-ayah').dataset.k, d);
  if (!k) return;
  showAyah(k);
  $('#sheet-ayah').scrollTop = 0;
}
// A− / A+ gjatë leximit: arabishtja me 2, përkthimi me 1; ajeti në krye të ekranit mbetet aty
function stepSize(d) {
  const size = clamp(settings.size + 2 * d, 22, 50), tr = clamp(settings.trSize + d, 14, 26);
  if (size === settings.size && tr === settings.trSize) return;
  const k = visibleAyah();
  const el = k && $(`#readerBody .ay[data-k="${k}"]`);
  const before = el ? el.getBoundingClientRect().top : 0;
  settings.size = size; settings.trSize = tr;
  saveSettings(); applySettings();
  $('#sizeRange').value = size; $('#trSizeRange').value = tr;
  if (el) scrollBy({ top: el.getBoundingClientRect().top - before, behavior: 'instant' });
}

// ================================================================ koha e leximit
// Matet vetëm kur lexuesi është i hapur, ekrani i dukshëm dhe ka pasur lëvizje/prekje në 6 minutat e fundit.
const GRACE_MS = 90000; // kur del pa prekur asgjë, numërohen vetëm 90 sekondat e para pas prekjes së fundit
const RT = { acc: 0, last: Date.now(), act: Date.now(), vis: document.visibilityState === 'visible', since: 0, idle: false };
function accrue() {
  const now = Date.now();
  const dt = Math.min(now, RT.act + IDLE_MS) - RT.last;
  RT.last = now;
  if (route.name === 'reader' && RT.vis && dt > 0 && dt < 90000) { RT.acc += dt; RT.since += dt; }
  if (!RT.idle && now - RT.act >= IDLE_MS) {
    // Pa lëvizje për 6 min: koha pas 90 sekondave të para nuk ishte lexim.
    RT.idle = true;
    RT.acc -= Math.max(0, RT.since - GRACE_MS);
    RT.since = 0;
    if (RT.acc < 0) { logAdd(0, RT.acc / 1000); RT.acc = 0; }
  }
}
function flushReading() {
  accrue();
  if (RT.acc < 5000) return;
  const s = RT.acc / 1000;
  RT.acc = 0;
  logAdd(0, s);
}
function startReadingClock() {
  const mark = () => { const now = Date.now(); if (RT.idle) { RT.idle = false; RT.last = now; } RT.act = now; RT.since = 0; };
  for (const ev of ['scroll', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, mark, { passive: true, capture: true });
  setInterval(() => { accrue(); if (RT.acc >= 90000) flushReading(); }, 15000);
  document.addEventListener('visibilitychange', () => {
    accrue();
    RT.vis = document.visibilityState === 'visible';
    if (!RT.vis) flushReading();
  });
  addEventListener('pagehide', flushReading);
}

// ================================================================ kyçja e rrotullimit (telefon/tablet)
// Si parazgjedhje aplikacioni ndjek cilësimin e telefonit (Rrotullimi automatik).
// Butoni e kyç vetëm për këtë herë; kur aplikacioni hapet përsëri, vendos sërish telefoni.
const ROT = { on: false, fs: false };
function syncImmersive() {
  const land = matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
  const on = route.name === 'reader' && land;
  try { window.JuzAndroid?.setImmersive?.(on); } catch {}
  if (on) document.documentElement.style.setProperty('--rtop', '0px');
}
function renderRot() {
  const isLand = matchMedia('(orientation: landscape)').matches || screen.orientation?.type?.startsWith('landscape');
  const btn = $('#rotBar');
  if (btn) btn.classList.toggle('on', ROT.on || isLand);
  syncImmersive();
}
function unlockRot() {
  ROT.on = false;
  if (window.JuzAndroid?.setOrientation) {
    try { window.JuzAndroid.setOrientation('auto'); } catch {}
    renderRot();
    return;
  }
  try { screen.orientation?.unlock(); } catch {}
  if (ROT.fs && document.fullscreenElement) { ROT.fs = false; document.exitFullscreen().catch(() => {}); }
  renderRot();
}
async function toggleRot() {
  if (route.name === 'reader') { const k = visibleAyah(); if (k) R.curAyah = k; }
  const isLand = matchMedia('(orientation: landscape)').matches || screen.orientation?.type?.startsWith('landscape');
  const target = isLand ? 'portrait' : 'landscape';
  if (window.JuzAndroid?.setOrientation) {
    try {
      window.JuzAndroid.setOrientation(target);
      ROT.on = target === 'landscape';
      renderRot();
      setTimeout(() => {
        const top = $('.reader-top');
        if (top) document.documentElement.style.setProperty('--rtop', `${top.offsetHeight}px`);
      }, 120);
      return;
    } catch {}
  }
  if (!screen.orientation?.lock) return;
  let ok = false;
  try {
    await screen.orientation.lock(target);
    ok = true;
  } catch {
    if (target === 'portrait') {
      try { screen.orientation.unlock(); ok = true; } catch {}
    } else if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        ROT.fs = true;
        await screen.orientation.lock(target);
        ok = true;
      } catch {
        if (ROT.fs && document.fullscreenElement) { ROT.fs = false; document.exitFullscreen().catch(() => {}); }
      }
    }
  }
  if (ok) {
    ROT.on = target === 'landscape';
    if (target === 'portrait' && ROT.fs && document.fullscreenElement) {
      ROT.fs = false;
      document.exitFullscreen().catch(() => {});
    }
    renderRot();
    setTimeout(() => {
      const top = $('.reader-top');
      if (top) document.documentElement.style.setProperty('--rtop', `${top.offsetHeight}px`);
    }, 100);
  }
}
function initRot() {
  lsSet(LS.rot, null); // kyçja e ruajtur nga versioni 7.0.0 nuk vendoset më vetë
  renderRot();
  document.addEventListener('fullscreenchange', () => {
    // Kur del nga ekrani i plotë, shfletuesi e heq kyçjen.
    if (!document.fullscreenElement && ROT.fs) { ROT.fs = false; ROT.on = false; renderRot(); }
  });
}

// ================================================================ sfondi i letrës
function buildPaperGrid() {
  const tg = $('#themeGrid');
  if (tg && !tg.childElementCount) tg.innerHTML = THEMES.map(([v, n]) => `<button type="button" role="radio" data-th="${v}" aria-checked="false"><i class="tp" data-th="${v}"><b></b><s></s></i><span>${esc(n)}</span></button>`).join('');
  const g = $('#paperGrid');
  if (g.childElementCount || !window.JUZPaper) return;
  const P = window.JUZPaper;
  g.innerHTML = P.DESIGNS.map((d) => `<button type="button" role="radio" data-paper="${d}" aria-checked="false"><i class="pp"></i><span>${esc(P.NAMES[d])}</span></button>`).join('');
  for (const b of $$('button', g)) P.swatch($('.pp', b), b.dataset.paper);
  applySettings();
}

// ================================================================ rruga
const route = { name: '' };
let cameFromHome = false;
let pendingFromHome = false;
function navigate(hash) { if (location.hash === hash) handleRoute(); else location.hash = hash; }
const handleRoute = safe(() => {
  resetZoom(false);
  const h = location.hash.replace(/^#\/?/, '');
  const m = h.match(/^([jskf])\/(\d{1,3})(?:\/(\d{1,3}:\d{1,3}))?/);
  flushReading(); // koha e lexuar deri tani i përket faqes së mëparshme
  closeSheet(true);
  if (m && ((m[1] === 'f' && +m[2] === KAHF) || (m[1] !== 's' && m[1] !== 'f' && +m[2] >= 1 && +m[2] <= 30) || (m[1] === 's' && +m[2] >= 1 && +m[2] <= 114))) {
    cameFromHome = pendingFromHome && route.name === 'home';
    pendingFromHome = false;
    route.name = 'reader';
    R.fri = m[1] === 'f'; // Kehfi i xhumasë: sureja 18 me shënjuesin e vet, ndaras nga tri mënyrat
    openReader(R.fri ? 's' : m[1], +m[2], m[3] || null);
  } else {
    route.name = 'home';
    setTjInspect(false);
    closeWaqfPop();
    syncImmersive();
    if (ROT.on || ROT.fs) unlockRot();
    R.fri = false;
    R.token++;
    R.io?.disconnect();
    $('#reader').hidden = true;
    $('#home').hidden = false;
    renderHome();
    scrollTo(0, 0);
  }
});

// ================================================================ ngjarjet
function bind() {
  document.addEventListener('click', (e) => {
    if (!$('#waqfPop')?.hidden && !e.target.closest('#waqfPop, .wq, [data-sajda], span[class^="tj-"], .tj-chip, #tjBar, #ayAr') && !(tjInspect && e.target.closest('#readerBody .at'))) closeWaqfPop();
    const open = e.target.closest('[data-open]');
    if (open) return openSheet(open.dataset.open);
    if (e.target.closest('[data-close]') || e.target === $('#scrim')) return closeSheet();
    const as = e.target.closest('[data-assign]');
    if (as) {
      const j = +as.dataset.assign;
      assignWeek(j);
      if (as.classList.contains('w-go')) { pendingFromHome = true; navigate(`#/j/${j}`); }
      return;
    }
    const link = e.target.closest('[data-link]');
    if (link) { pendingFromHome = route.name === 'home'; navigate(link.dataset.link); }
  });
  $('#wpClose')?.addEventListener('click', closeWaqfPop);
  $('#wpMiniClose')?.addEventListener('click', closeWaqfPop);
  $('#wpMiniExp')?.addEventListener('click', () => { haptic(6); setPopMini(false); });
  $('#wpMiniInfo')?.addEventListener('click', () => { haptic(6); setPopMini(false); });
  $('#wpMiniPlay')?.addEventListener('click', () => {
    haptic(6);
    if (AUD.kind) stopAudio();
    else playQuranAudio(AUD.lastKind || 'ayah');
  });
  $('#wpAllBtn')?.addEventListener('click', () => { closeWaqfPop(); openSheet('waqf'); });
  $('#wpAudio')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-play]');
    if (b) { haptic(6); playQuranAudio(b.dataset.play); }
  });
  $('#waqfList')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-goto-sajda]');
    if (!b) return;
    const k = b.dataset.gotoSajda;
    const su = surah(+b.dataset.s);
    closeSheet(true);
    if (su) navigate(`#/s/${su.n}/${k}`);
  });
  $('#ayAr')?.addEventListener('click', (e) => {
    const sj = e.target.closest('[data-sajda]');
    if (sj) { showSajdaPop(sj); return; }
    const hit = findNearestInspect(e, $('#ayAr'));
    if (hit) {
      if (hit.classList.contains('wq')) showWaqfPop(hit);
      else showTajweedPop(hit);
    } else closeWaqfPop();
  });
  $('#tjLegend')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.tj-chip[data-tj]');
    if (chip) showTajweedPop(chip, chip.dataset.tj);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#waqfPop')?.hidden) { closeWaqfPop(); return; }
      if (resetZoom(true)) return;
      closeSheet();
    }
    if ((e.key === 'Enter' || e.key === ' ') && (e.target?.classList?.contains('wq') || e.target?.dataset?.sajda)) {
      e.preventDefault();
      if (e.target.dataset?.sajda) showSajdaPop(e.target);
      else showWaqfPop(e.target);
      return;
    }
    if (route.name === 'reader' && paged() && !openSheetEl && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest?.('.sl, input')) {
      resetZoom(false);
      const fwd = (e.key === 'ArrowLeft') === (settings.pager === 'rtl');
      goTo(Math.max(0, R.idx) + (fwd ? 1 : -1));
    }
  });

  const setHome = (mode, anim) => {
    if (settings.home === mode) return;
    settings.home = mode; saveSettings(); renderHome(); haptic(9);
    const wc = $('#weekCard');
    if (anim) { wc.classList.remove('swap-l', 'swap-r'); void wc.offsetWidth; wc.classList.add(anim); }
  };
  for (const t of $$('[data-home]')) t.addEventListener('click', () => setHome(t.dataset.home));
  $('#khatGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-kj]'); if (b) { pendingFromHome = true; navigate(`#/k/${b.dataset.kj}`); } });
  $('#khatDays').addEventListener('click', (e) => { const b = e.target.closest('[data-kdays]'); if (b) setKhatDays(+b.dataset.kdays); });
  $('#khatCustom').addEventListener('change', (e) => { const d = clamp(Math.round(+e.target.value || 0), 0, 3650); e.target.value = ''; setKhatDays(d); });
  $('#khatReset').addEventListener('click', () => {
    const t = val(S.kt) || {};
    setVal('bk', null); setVal('kt', { ...t, start: ymd() });
    renderKhatSheet(); renderHome(); haptic(12);
    toast('Hatmja nis nga e para.', 4000, undoAction());
  });
  $('#histList').addEventListener('click', (e) => { const b = e.target.closest('[data-restore]'); if (b) restoreSnap(+b.dataset.restore); });

  // Prekjet e rastësishme: një prekje gjatë ose menjëherë pas lëvizjes së faqes (edhe me gishtin e madh të dorës së djathtë) nuk vlen.
  {
    let lastScroll = 0, moved = false, sx = 0, sy = 0;
    document.addEventListener('scroll', () => { lastScroll = Date.now(); }, { capture: true, passive: true });
    document.addEventListener('touchstart', (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; moved = e.touches.length > 1 || Date.now() - lastScroll < 120; }, { capture: true, passive: true });
    document.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (Math.hypot(t.clientX - sx, t.clientY - sy) > 10) moved = true; }, { capture: true, passive: true });
    document.addEventListener('click', (e) => {
      if (e.detail === 0) return; // tastiera
      if (e.target.closest?.('button, a, input, label, .topbar, .rbar, .sheet')) { moved = false; return; }
      if (moved || Date.now() - lastScroll < 220) { e.preventDefault(); e.stopPropagation(); moved = false; }
    }, true);
  }
  // Çdo ndryshim i vogël te cilësimet ndihet me një dridhje të lehtë.
  $('#sheet-settings').addEventListener('click', (e) => { if (e.target.closest('button, input, .switch')) haptic(10); });
  $('#sheet-khat').addEventListener('click', (e) => { if (e.target.closest('button')) haptic(8); });
  // Ekran i plotë: hyn sërish me prekjen e radhës nëse sistemi e mbyll.
  $('#fsToggle').addEventListener('change', (e) => {
    setSetting('fs', e.target.checked);
    if (e.target.checked) enterFS(); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });
  { let t = 0; document.addEventListener('pointerup', (e) => { if (e.target.closest?.('button, a, input, label, .topbar, .rbar, .sheet')) return; if (settings.fs && !document.fullscreenElement && Date.now() - t > 4000) { t = Date.now(); enterFS(); } }, true); }
  $('#autoToggle').addEventListener('change', (e) => { setSetting('autoBg', e.target.checked); if (e.target.checked) autoTheme(true); });
  $('#dimRange')?.addEventListener('input', (e) => { remember('Cilësimet'); settings[settings.bg === 'night' ? 'dimNight' : 'dimDay'] = +e.target.value; saveSettings(); applySettings(); });
  $('#shadowRange').addEventListener('input', (e) => { remember('Cilësimet'); settings.shadow = +e.target.value; saveSettings(); applySettings(); });
  for (const [id, f] of [['sizeRange'], ['arTransRange', (v) => `${v}%`], ['trSizeRange'], ['trTransRange', (v) => `${v}%`], ['shadowRange', (v) => `${v}%`]]) knob($(`#${id}`), f);
  $('#weekCard').addEventListener('click', (e) => {
    if (!e.target.closest('[data-focus-search]')) return;
    const s = $('#surahSearch');
    s.scrollIntoView({ block: 'center', behavior: 'smooth' });
    s.focus({ preventScroll: true });
  });
  $('#surahSearch').addEventListener('input', safe(renderSurahList));
  $('#juzGrid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-j]');
    if (b) { pendingFromHome = true; navigate(`#/j/${b.dataset.j}`); }
  });
  $('#surahList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-s]');
    if (b) { pendingFromHome = true; navigate(`#/s/${b.dataset.s}`); }
  });
  const onFastTap = (el, fn) => {
    if (!el) return;
    let pid = null, sx = 0, sy = 0, st = 0, lastTap = 0;
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || !e.isPrimary) return;
      pid = e.pointerId; sx = e.clientX; sy = e.clientY; st = Date.now();
      el.classList.add('pressed');
    }, { passive: true });
    el.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pid) return;
      pid = null;
      el.classList.remove('pressed');
      if (Date.now() - st < 650 && Math.hypot(e.clientX - sx, e.clientY - sy) <= 22) {
        lastTap = Date.now();
        fn(e);
      }
    }, { passive: true });
    const clr = (e) => { if (e.pointerId === pid) { pid = null; el.classList.remove('pressed'); } };
    el.addEventListener('pointercancel', clr, { passive: true });
    el.addEventListener('click', (e) => {
      if (Date.now() - lastTap < 450) { e.preventDefault(); return; }
      fn(e);
    });
  };
  const goBack = () => {
    haptic(6);
    if (cameFromHome && history.length > 1) { cameFromHome = false; history.back(); } else location.replace('#/');
  };
  onFastTap($('#backBtn'), goBack);
  onFastTap($('#backBar'), goBack);
  for (const b of $$('[data-night]')) b.addEventListener('click', () => setSetting('bg', settings.bg === 'night' ? 'paper' : 'night'));
  const jumpToBm = () => {
    haptic(8);
    const b = bmOf();
    if (b && bmInUnit(b)) scrollToAyah(`${b.s}:${b.a}`);
    else toast('Prek një ajet për ta shënuar — kështu ruhet progresi.');
  };
  $('#pill').addEventListener('click', jumpToBm);
  onFastTap($('#tjBar'), () => {
    haptic(8);
    setTjInspect(!tjInspect);
    if (tjInspect) toast('Texhvidi aktiv', 900);
    else { clearTimeout(toastTimer); const t = $('#toast'); if (t) t.hidden = true; }
  });
  onFastTap($('#rotBar'), () => { haptic(8); toggleRot(); });

  // Mbaj gishtin mbi një ajet (ose kliko me të djathtën): përkthimi shqip i atij ajeti.
  const LP = { t: 0, x: 0, y: 0, fired: false };
  const body = $('#readerBody');
  body.addEventListener('pointerdown', (e) => {
    LP.fired = false;
    clearTimeout(LP.t);
    if (!settings.hold || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (FSZ.pinching || Date.now() - FSZ.lastAt < 400) return;
    const el = e.target.closest('.ay, .pg-tr p[data-k]');
    if (!el) return;
    LP.x = e.clientX; LP.y = e.clientY;
    LP.t = setTimeout(() => { LP.fired = true; try { navigator.vibrate?.(12); } catch {} showAyah(el.dataset.k); }, 480);
  });
  body.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - LP.x, e.clientY - LP.y) > 10) clearTimeout(LP.t); });
  for (const ev of ['pointerup', 'pointercancel']) body.addEventListener(ev, () => clearTimeout(LP.t));
  addEventListener('scroll', () => clearTimeout(LP.t), { passive: true });
  body.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.ay, .pg-tr p[data-k]');
    if (!el || !settings.hold) return;
    e.preventDefault();
    if (!LP.fired) { LP.fired = true; showAyah(el.dataset.k); }
  });

  // Mos lejo zmadhimin në ballinë / faqe navigimi (#home) dhe dritare: vetëm faqet e Kur'anit lejohen të zmadhohen
  const homeEl = $('#home');
  const navTargetEl = (t) => (t && t.nodeType === 3 ? t.parentElement : t);
  const isNavView = (e) => route.name !== 'reader' || !navTargetEl(e.target)?.closest?.('#readerBody');

  // 1. Prekjet me shumë gishta (pinch) në ballinë
  const preventHomeMultiTouch = (e) => {
    if (e.touches && e.touches.length > 1) {
      e.preventDefault();
    }
  };
  homeEl?.addEventListener('touchstart', preventHomeMultiTouch, { passive: false });
  homeEl?.addEventListener('touchmove', preventHomeMultiTouch, { passive: false });

  // 2. Touchpad në PC (Ctrl + wheel) në ballinë
  homeEl?.addEventListener('wheel', (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
    }
  }, { passive: false });

  // 3. Zhestet e Safari / Mac trackpad në ballinë
  const preventHomeGesture = (e) => {
    e.preventDefault();
  };
  homeEl?.addEventListener('gesturestart', preventHomeGesture, { passive: false });
  homeEl?.addEventListener('gesturechange', preventHomeGesture, { passive: false });
  homeEl?.addEventListener('gestureend', preventHomeGesture, { passive: false });

  // 4. Mbrojtje globale në nivel dritareje për çdo pjesë jashtë faqeve të Kur'anit
  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey && isNavView(e)) {
      e.preventDefault();
    }
  }, { passive: false });

  window.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length > 1 && isNavView(e)) {
      e.preventDefault();
    }
  }, { passive: false });

  window.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length > 1 && !FSZ.pinching && isNavView(e)) {
      e.preventDefault();
    }
  }, { passive: false });

  window.addEventListener('gesturestart', (e) => {
    if (isNavView(e)) {
      e.preventDefault();
    }
  }, { passive: false });

  window.addEventListener('gesturechange', (e) => {
    if (!FSZ.pinching && isNavView(e)) {
      e.preventDefault();
    }
  }, { passive: false });

  window.addEventListener('gestureend', (e) => {
    if (!FSZ.pinching && isNavView(e)) {
      e.preventDefault();
    }
  }, { passive: false });

  // Ndryshimi i madhësisë së tekstit me dy gishta (pinch to scale font) në telefon dhe me touchpad në PC
  body.addEventListener('touchstart', (e) => {
    if (route.name !== 'reader') return;
    if (e.touches.length >= 2) {
      clearTimeout(LP.t);
      LP.fired = false;
      const t0 = e.touches[0], t1 = e.touches[1];
      const cx = (t0.clientX + t1.clientX) / 2;
      const cy = (t0.clientY + t1.clientY) / 2;
      FSZ.pinching = true;
      FSZ.moved = false;
      FSZ.startDist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
      FSZ.startSize = settings.size;
      FSZ.startTrSize = settings.trSize;
      FSZ.anchorEl = anchorAyahElement(cx, cy);
      FSZ.anchorTop = FSZ.anchorEl ? FSZ.anchorEl.getBoundingClientRect().top : 0;
      FSZ.lastAt = Date.now();
      e.preventDefault();
      return;
    }
  }, { passive: false });

  body.addEventListener('touchmove', (e) => {
    if (route.name !== 'reader') return;
    if (e.touches.length >= 2 && FSZ.pinching) {
      e.preventDefault();
      const t0 = e.touches[0], t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      if (Math.abs(dist - FSZ.startDist) > 5) FSZ.moved = true;
      const ratio = dist / FSZ.startDist;
      const targetSize = clamp(FSZ.startSize * ratio, 22, 50);
      const targetTrSize = clamp(FSZ.startTrSize + (targetSize - FSZ.startSize) * 0.5, 14, 26);
      if (FSZ.rafId) cancelAnimationFrame(FSZ.rafId);
      FSZ.rafId = requestAnimationFrame(() => {
        FSZ.rafId = null;
        updateFontPinch(targetSize, targetTrSize);
      });
      FSZ.lastAt = Date.now();
      return;
    }
  }, { passive: false });

  const endTouch = (e) => {
    if (route.name !== 'reader') return;
    if (FSZ.pinching && e.touches.length < 2) {
      FSZ.pinching = false;
      FSZ.lastAt = Date.now();
      if (FSZ.rafId) { cancelAnimationFrame(FSZ.rafId); FSZ.rafId = null; }
      if (FSZ.moved) {
        commitFontPinch();
      }
    }
  };
  body.addEventListener('touchend', endTouch, { passive: true });
  body.addEventListener('touchcancel', endTouch, { passive: true });

  // Touchpad (PC): Ctrl + wheel për shkallëzimin e madhësisë së tekstit
  const readerEl = $('#reader');
  let wheelTimer = null;
  readerEl.addEventListener('wheel', (e) => {
    if (route.name !== 'reader') return;
    if (e.ctrlKey) {
      e.preventDefault();
      FSZ.lastAt = Date.now();
      if (!FSZ.anchorEl) {
        FSZ.anchorEl = anchorAyahElement(e.clientX, e.clientY);
        FSZ.anchorTop = FSZ.anchorEl ? FSZ.anchorEl.getBoundingClientRect().top : 0;
      }
      const delta = clamp(e.deltaY, -60, 60);
      const step = -delta * 0.04;
      const currentSize = parseFloat(document.documentElement.style.getPropertyValue('--ar-size')) || settings.size;
      const targetSize = clamp(currentSize + step, 22, 50);
      const targetTrSize = clamp(settings.trSize + (targetSize - settings.size) * 0.5, 14, 26);
      updateFontPinch(targetSize, targetTrSize);

      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        commitFontPinch();
        FSZ.anchorEl = null;
      }, 200);
      return;
    }
  }, { passive: false });

  // Mac / Safari Trackpad gestures
  body.addEventListener('gesturestart', (e) => {
    if (route.name !== 'reader') return;
    e.preventDefault();
    FSZ.pinching = true;
    FSZ.moved = false;
    FSZ.startSize = settings.size;
    FSZ.startTrSize = settings.trSize;
    FSZ.anchorEl = anchorAyahElement(e.clientX, e.clientY);
    FSZ.anchorTop = FSZ.anchorEl ? FSZ.anchorEl.getBoundingClientRect().top : 0;
    FSZ.lastAt = Date.now();
  }, { passive: false });

  body.addEventListener('gesturechange', (e) => {
    if (route.name !== 'reader' || !FSZ.pinching) return;
    e.preventDefault();
    FSZ.moved = true;
    const ratio = e.scale || 1;
    const targetSize = clamp(FSZ.startSize * ratio, 22, 50);
    const targetTrSize = clamp(FSZ.startTrSize + (targetSize - FSZ.startSize) * 0.5, 14, 26);
    if (FSZ.rafId) cancelAnimationFrame(FSZ.rafId);
    FSZ.rafId = requestAnimationFrame(() => {
      FSZ.rafId = null;
      updateFontPinch(targetSize, targetTrSize);
    });
    FSZ.lastAt = Date.now();
  }, { passive: false });

  body.addEventListener('gestureend', (e) => {
    if (route.name !== 'reader' || !FSZ.pinching) return;
    e.preventDefault();
    FSZ.pinching = false;
    FSZ.lastAt = Date.now();
    if (FSZ.rafId) { cancelAnimationFrame(FSZ.rafId); FSZ.rafId = null; }
    if (FSZ.moved) {
      commitFontPinch();
    }
  }, { passive: false });

  // Kthimi i faqeve anash: prekja përdor lëvizjen vendase (scroll-snap), miu/lapsi me zvarritje
  {
    const body = $('#readerBody');
    let px = null, py = 0, pid = null;
    const turn = (dx, dy) => {
      if (FSZ.pinching || Date.now() - FSZ.lastAt < 350) return;
      if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      R.swipedAt = Date.now();
      const fwd = settings.pager === 'rtl' ? dx > 0 : dx < 0;
      const to = clamp(Math.max(0, R.idx) + (fwd ? 1 : -1), 0, count());
      if (to !== R.idx) { goTo(to); haptic(8); }
    };
    // miu ose lapsi
    body.addEventListener('pointerdown', (e) => { if (!paged() || e.pointerType === 'touch' || e.button || FSZ.pinching) return; px = e.clientX; py = e.clientY; pid = e.pointerId; }, true);
    addEventListener('pointerup', (e) => { if (px === null || e.pointerType === 'touch' || e.pointerId !== pid) return; const x = px; px = null; turn(e.clientX - x, e.clientY - py); }, true);
  }
  $('#readerBody').addEventListener('click', safe((e) => {
    if (Date.now() - (R.swipedAt || 0) < 450) return; // ishte rrëshqitje, jo prekje
    if (Date.now() - (FSZ.lastAt || 0) < 400) return; // ishte pinch, jo prekje
    if (LP.fired) { LP.fired = false; return; } // gishti i mbajtur hapi përkthimin; mos e shëno ajetin
    const act = e.target.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'done') markDone(+act.dataset.j, true);
      if (a === 'undone') markDone(+act.dataset.j, false);
      if (a === 'kahf') markKahf();
      if (a === 'next') navigate(R.kind === 's' ? `#/s/${R.n + 1}` : R.kind === 'k' ? `#/k/${R.n + 1}` : `#/j/${R.n < 30 ? R.n + 1 : 1}`);
      if (a === 'khatnew') {
        const t = val(S.kt) || {};
        setVal('kt', { ...t, start: ymd(), c: (t.c || 0) + 1 });
        setVal('bk', null);
        toast('Bismilah — hatme e re!', 2600, undoAction());
        navigate('#/k/1');
      }
      return;
    }
    if (String(getSelection?.() || '').length) return;
    const sj = e.target.closest('[data-sajda]');
    if (sj) { showSajdaPop(sj); return; }
    if (tjInspect) {
      const an = e.target.closest('.an');
      if (an) {
        const ay = an.closest('[data-k]');
        if (ay) toggleAyahBm(ay.dataset.k);
        return;
      }
      const hit = findNearestInspect(e, e.target.closest('.at'));
      if (hit) {
        if (hit.classList.contains('wq')) showWaqfPop(hit);
        else showTajweedPop(hit);
        return;
      }
      closeWaqfPop();
      return;
    }
    const ay = e.target.closest('[data-k]');
    if (ay) toggleAyahBm(ay.dataset.k);
  }));
  // Shiriti i sipërm fshihet kur lexon poshtë dhe del kur kthehesh lart.
  let ayTimer;
  const trackCurAyah = () => {
    if (R.resizing || route.name !== 'reader') return;
    clearTimeout(ayTimer);
    ayTimer = setTimeout(() => { if (!R.resizing && route.name === 'reader') { const k = visibleAyah(); if (k) R.curAyah = k; } }, 80);
  };
  addEventListener('scroll', () => {
    if (route.name !== 'reader' || R.resizing) return;
    trackCurAyah();
    const y = scrollY;
    const dy = y - R.lastY;
    if (Math.abs(dy) < 6) return;
    const thr = innerHeight <= 520 ? 40 : 160;
    $('#reader').classList.toggle('hide-bars', dy > 0 && y > thr);
    R.lastY = y;
  }, { passive: true });
  let sxTimer;
  $('#readerBody').addEventListener('scroll', (e) => {
    if (route.name !== 'reader' || settings.pager === 'scroll' || R.resizing) return;
    const el = e.target;
    const body = $('#readerBody');
    if (el === body) {
      const sx = el.scrollLeft;
      if (el._lastSX != null && Math.abs(sx - el._lastSX) > 4) R.swipedAt = Date.now();
      el._lastSX = sx;
      clearTimeout(sxTimer);
      sxTimer = setTimeout(() => {
        if (route.name !== 'reader' || !paged() || R.resizing) return;
        const ay = visibleAyah();
        if (ay) R.curAyah = ay;
      }, 90);
      return;
    }
    if (!el.classList?.contains('pg')) return;
    trackCurAyah();
    const y = el.scrollTop;
    const prev = el._lastY || 0;
    const dy = y - prev;
    if (Math.abs(dy) < 6) return;
    $('#reader').classList.toggle('hide-bars', dy > 0 && y > 40);
    el._lastY = y;
  }, { passive: true, capture: true });
  let rotRz;
  const handleReaderResize = () => {
    if (route.name !== 'reader') return;
    if (!R.resizing) {
      R.resizing = true;
      R.savedIdx = Math.max(0, R.idx);
      document.body.classList.add('resizing');
    }
    const top = $('.reader-top');
    if (top) document.documentElement.style.setProperty('--rtop', `${top.offsetHeight}px`);
    if (paged()) {
      const curPg = $(`#readerBody [data-i="${R.savedIdx}"]`);
      if (curPg) curPg.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'instant' });
    }
    clearTimeout(rotRz);
    rotRz = setTimeout(() => {
      if (route.name !== 'reader') { R.resizing = false; document.body.classList.remove('resizing'); return; }
      const t = $('.reader-top');
      if (t) document.documentElement.style.setProperty('--rtop', `${t.offsetHeight}px`);
      if (R.curAyah) scrollToAyah(R.curAyah, false);
      else goTo(R.savedIdx ?? Math.max(0, R.idx), false);
      decorateBm();
      updatePill();
      renderRot();
      markOverflow();
      setTimeout(() => { R.resizing = false; document.body.classList.remove('resizing'); }, 60);
    }, 150);
  };
  addEventListener('resize', handleReaderResize, { passive: true });
  addEventListener('orientationchange', handleReaderResize, { passive: true });

  // cilësimet
  for (const seg of $$('[data-setting]')) seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setSetting(seg.dataset.setting, /^\d+$/.test(b.dataset.v) ? +b.dataset.v : b.dataset.v);
  });
  $('#tajweedToggle').addEventListener('change', (e) => setSetting('tajweed', e.target.checked));
  $('#transToggle').addEventListener('change', (e) => setSetting('trans', e.target.checked));
  $('#holdToggle').addEventListener('change', (e) => { settings.hold = e.target.checked; saveSettings(); applySettings(); });
  $('#ayBm').addEventListener('click', () => { const k = $('#sheet-ayah').dataset.k; closeSheet(true); if (k) toggleAyahBm(k); });
  $('#ayCopy').addEventListener('click', async () => {
    const x = ayahItem($('#sheet-ayah').dataset.k);
    if (!x) return;
    const txt = `${x.d}\n\n${plain(x.t)}\n— ${surah(x.s).sq} ${x.s}:${x.a} (Hassan Nahi)`;
    try { await navigator.clipboard.writeText(txt); toast('Ajeti u kopjua'); } catch { prompt('Kopjo:', txt); }
  });
  $('#sizeRange').addEventListener('input', (e) => { remember('Cilësimet'); settings.size = +e.target.value; saveSettings(); applySettings(); });
  $('#trSizeRange').addEventListener('input', (e) => { remember('Cilësimet'); settings.trSize = +e.target.value; saveSettings(); applySettings(); });
  $('#arTransRange').addEventListener('input', (e) => { remember('Cilësimet'); settings.arTrans = +e.target.value; saveSettings(); applySettings(); });
  $('#trTransRange').addEventListener('input', (e) => { remember('Cilësimet'); settings.trTrans = +e.target.value; saveSettings(); applySettings(); });
  $('#paperGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-paper]'); if (b) setSetting('paper', b.dataset.paper); });
  $('#themeGrid')?.addEventListener('click', (e) => { const b = e.target.closest('[data-th]'); if (!b) return; if (settings.paper !== 'classic') setSetting('paper', 'classic'); setSetting('theme', b.dataset.th); });

  // rrotullimi
  // A− / A+ dhe ajeti para/pas
  // the floating main card: the home list leaves room for it at the bottom
  if ('ResizeObserver' in window) new ResizeObserver(([e]) => document.documentElement.style.setProperty('--hero-h', `${Math.ceil(e.target.offsetHeight)}px`)).observe($('#weekCard'));
  // swipe anywhere on the home screen: Xhuzet → Suret → Hatmja
  {
    const MODES = ['juz', 'surah', 'khatmah'];
    let sx = 0, sy = 0, on = false;
    $('#home').addEventListener('touchstart', (e) => {
      const t = e.touches[0]; sx = t.clientX; sy = t.clientY;
      on = e.touches.length === 1 && sx > 24 && sx < innerWidth - 24 && !e.target.closest('input, .sl');
    }, { passive: true });
    $('#home').addEventListener('touchend', (e) => {
      if (!on) return;
      on = false;
      const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
      const i = MODES.indexOf(settings.home);
      setHome(MODES[(i + (dx < 0 ? 1 : MODES.length - 1)) % MODES.length], dx < 0 ? 'swap-l' : 'swap-r');
    }, { passive: true });
  }
  $('#fszDown').addEventListener('click', () => stepSize(-1));
  $('#fszUp').addEventListener('click', () => stepSize(1));
  $('#ayPrev').addEventListener('click', () => stepAyah(-1));
  $('#ayNext').addEventListener('click', () => stepAyah(1));
  {
    let sx = 0, sy = 0, on = false;
    const sh = $('#sheet-ayah');
    sh.addEventListener('touchstart', (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; on = e.touches.length === 1; }, { passive: true });
    sh.addEventListener('touchend', (e) => {
      if (!on) return;
      on = false;
      const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      // the same way as the pages in the reader (Cilësimet → page direction): Faqe ⟵ forward with a swipe to the right
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) stepAyah((settings.pager === 'rtl' ? dx > 0 : dx < 0) ? 1 : -1);
    }, { passive: true });
  }
  // rotBtn lidhet me onFastTap më lart

  // statistikat
  $('#mPrev').addEventListener('click', () => { if (--statView.m < 0) { statView.m = 11; statView.y--; } renderStatsSheet(); });
  $('#mNext').addEventListener('click', () => { if (++statView.m > 11) { statView.m = 0; statView.y++; } renderStatsSheet(); });

  // përkthimi anash: zbehja lart/poshtë
  $('#readerBody').addEventListener('scroll', (e) => { if (e.target.classList?.contains('tr-in')) trEdges(e.target); }, { capture: true, passive: true });


  // pajisjet
  $('#shareBtn').addEventListener('click', shareLink);
  $('#copyCodeBtn').addEventListener('click', async () => { try { await navigator.clipboard.writeText(fmtCode(sync.code)); toast('Kodi u kopjua'); } catch { prompt('Kodi:', fmtCode(sync.code)); } });
  $('#joinForm').addEventListener('submit', (e) => { e.preventDefault(); tryJoin($('#joinInput').value); });
  $('#joinInput').addEventListener('input', (e) => {
    const c = extractCode(e.target.value).slice(0, 10);
    e.target.value = c.length > 5 ? `${c.slice(0, 5)}-${c.slice(5)}` : c;
  });
  $('#retryBtn').addEventListener('click', () => { sync.backoffUntil = 0; setStatus('busy'); push(true).then(pull); });
  $('#qrImg').addEventListener('error', (e) => { e.target.hidden = true; });
  $('#deviceList').addEventListener('click', (e) => { const b = e.target.closest('[data-forget]'); if (b) { setKey('dv', b.dataset.forget, null); renderSync(); } });
  $('#newCodeBtn').addEventListener('click', () => {
    if (!confirm('Kjo pajisje do të shkëputet nga pajisjet e tjera dhe do të marrë një kod të ri. Të dhënat këtu mbeten. Vazhdo?')) return;
    useCode(newCode(), 'Pajisja u shkëput');
  });
  addEventListener('hashchange', handleRoute);
}

// Përditësimet: versioni i ri merret në sfond; aplikacioni rifreskohet vetë kur je në ballinë.
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had || reloaded) return;
    if (route.name === 'home' && !openSheetEl) { reloaded = true; location.reload(); }
    else toast('Versioni i ri i JUZ është gati.', 0, { label: 'Rifresko', fn: () => location.reload() });
  });
}

async function fetchJsonRetry(url, attempts = 3, timeoutMs = 10000) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`http_${r.status}`);
      return await r.json();
    } catch (e) {
      lastErr = e;
      if (i + 1 < attempts) await new Promise((res) => setTimeout(res, i === 0 ? 400 : 1200));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function main() {
  addEventListener('unhandledrejection', (e) => console.warn('JUZ:', e.reason));
  bind();
  if (val(S.st)) { Object.assign(settings, val(S.st)); normalizeSettings(); }
  applySettings();
  if (settings.font === 'hamdullah') checkHamdullah();
  try {
    [META, PAGES] = await Promise.all([fetchJsonRetry('/data/meta.json'), fetchJsonRetry('/data/pages.json')]);
  } catch {
    document.body.innerHTML = '<div class="loading"><p>JUZ nuk u ngarkua. Lidhu me internetin dhe provo përsëri.</p><p style="margin-top:12px"><button type="button" class="btn primary" onclick="location.reload()">Provo përsëri</button></p></div>';
    return;
  }
  autoTheme();
  setInterval(autoTheme, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoTheme(); });
  handleRoute();
  startSync();
  startReadingClock();
  initRot();
  registerSW();
}
main();
