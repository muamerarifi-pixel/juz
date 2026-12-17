// Lidhje njëkahëshe automatike: Menaxhuesi i Xhuzeve -> JUZ (për Muhamerin).
// Lexon xhuzet e përfunduara të Muhamerit nga Menaxhuesi i Xhuzeve dhe i kthen
// në formatin e javëve ISO ("VVVV-WNN") që përdor skema S.done e JUZ-it.

const SOURCE_URL = 'https://menaxhuesiixhuzeve-4.vercel.app/api/sync';
const TARGET_NAME = 'Muhamer';

const SQ_MONTHS = {
  janar: 0, shkurt: 1, mars: 2, prill: 3, maj: 4, qershor: 5,
  korrik: 6, gusht: 7, shtator: 8, tetor: 9, nentor: 10, dhjetor: 11,
};

function normMonth(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function isoWeekOfUTC(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const w = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(w).padStart(2, '0')}`;
}

// Shembuj: "24 Shtator - 30 Shtator 2026", "29 Tetor - 4 Nëntor 2026", "26 Nëntor - 2 Dhjetor 2026"
export function periodToIsoWeek(period, fallbackDate = new Date()) {
  const str = String(period || '').trim();
  const m = str.match(/[-–—]\s*(\d{1,2})\s+([A-Za-zËëÇç]+)\s+(\d{4})$/);
  if (m) {
    const day = parseInt(m[1], 10);
    const mon = SQ_MONTHS[normMonth(m[2])];
    const year = parseInt(m[3], 10);
    if (mon != null && day >= 1 && day <= 31 && year >= 2020 && year <= 2100) {
      return isoWeekOfUTC(new Date(Date.UTC(year, mon, day)));
    }
  }
  return isoWeekOfUTC(fallbackDate);
}

const pagesOf = (j) => (j === 1 ? 21 : j === 30 ? 23 : 20);

export function extractCompletedJuz(snap, name = TARGET_NAME) {
  const done = {};
  if (!snap || !snap.core || !Array.isArray(snap.core.historyLog)) return done;
  const curWeek = snap.week || null;
  const prevWeek = snap.prevWeek || null;

  for (const h of snap.core.historyLog) {
    if (!h || !Array.isArray(h.data)) continue;
    const item = h.data.find((x) => x && x.name === name);
    if (!item) continue;
    const j = parseInt(item.juz, 10);
    if (!(j >= 1 && j <= 30)) continue;

    const defTot = pagesOf(j);
    let p = null;
    if (curWeek && h.period === curWeek) {
      p = (snap.progress && snap.progress[name]) || null;
    } else if (prevWeek && h.period === prevWeek) {
      p = (snap.prevProgress && snap.prevProgress[name]) || (h.progress && h.progress[name]) || null;
    } else {
      p = (h.progress && h.progress[name]) || (Array.isArray(h.done) && h.done.includes(name) ? { pages: defTot, total: defTot } : null);
    }

    const pages = p ? Number(p.pages) || 0 : 0;
    const total = (p && Number(p.total)) || defTot;
    if (pages >= total) {
      const wk = periodToIsoWeek(h.period);
      if (!done[j] || wk > done[j]) done[j] = wk;
    }
  }
  return done;
}

export async function GET() {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(SOURCE_URL, { headers: { accept: 'application/json' }, signal: ctrl.signal });
      if (!res.ok) {
        if (res.status >= 500 && attempt === 0) continue;
        return new Response(JSON.stringify({ ok: false, error: `upstream_${res.status}` }), {
          status: 502,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        });
      }
      const snap = await res.json();
      const done = extractCompletedJuz(snap, TARGET_NAME);
      return new Response(JSON.stringify({ ok: true, name: TARGET_NAME, done, count: Object.keys(done).length }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      });
    } catch (e) {
      if (attempt === 0) continue;
      return new Response(JSON.stringify({ ok: false, error: 'fetch_failed' }), {
        status: 502,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
