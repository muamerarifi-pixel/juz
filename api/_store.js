// Ndihmës për /api/sync.
// Upstash Redis përmes REST API me fetch të thjeshtë (pa SDK).
// Variablat e mjedisit krijohen kur lidhni "Upstash for Redis" nga Vercel Marketplace me prefiksin "KV".

import { createHash } from 'node:crypto';
import { SCHEMA, mergeDoc, sanitize } from '../public/merge.js';

export const CODE_RE = /^[A-Z2-9]{10}$/;
const TTL_SECONDS = 400 * 24 * 3600; // kodet e paprekura për >400 ditë fshihen vetë
const MAX_BODY = 512 * 1024;

// Çiftet historike (xhuz -> javë ISO) që dikur u shtuan automatikisht nga /api/menaxhuesi.
// Pastrohen një herë në server me varre LWW ([ts, null]) për çdo kod tjetër përveç KEEP_MENAXHUESI_CODES.
const MENAXHUESI_SEED = {
  3: ['2026-W41'],
  7: ['2026-W45', '2026-W49'],
  11: ['2026-W42'],
  16: ['2026-W46'],
  22: ['2026-W43'],
  27: ['2026-W47'],
  28: ['2026-W40'],
  29: ['2026-W48'],
  30: ['2026-W44'],
};

export function stripMenaxhuesiSeed(doc, code, now = Date.now()) {
  const keepRaw = String(process.env.KEEP_MENAXHUESI_CODES || '').trim();
  if (!keepRaw || !doc || !doc.done || typeof doc.done !== 'object') return { doc, changed: false };
  const keep = new Set(keepRaw.split(',').map((s) => s.trim()).filter(Boolean));
  if (!keep.size || keep.has(code)) return { doc, changed: false };

  const matched = [];
  for (const [j, weeks] of Object.entries(MENAXHUESI_SEED)) {
    const e = doc.done[j];
    if (Array.isArray(e) && typeof e[1] === 'string' && weeks.includes(e[1])) matched.push(j);
  }
  if (matched.length < 3) return { doc, changed: false };

  const e15 = doc.done['15'];
  const hasPg15 = Array.isArray(doc.pg?.['15']) && doc.pg['15'][1] != null;
  if (Array.isArray(e15) && e15[1] === '2026-W51' && !hasPg15) matched.push('15');

  const nextDone = { ...doc.done };
  for (const j of matched) {
    const prev = nextDone[j];
    nextDone[j] = [Math.max(now, (Array.isArray(prev) ? prev[0] : 0) + 1), null];
  }
  return { doc: { ...doc, done: nextDone }, changed: true };
}

export async function redis(cmd) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    const e = new Error('not_configured');
    e.status = 503;
    throw e;
  }
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cmd),
        signal: ctrl.signal,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) {
        const e = new Error(j.error || `redis_${r.status}`);
        e.status = 502;
        if (r.status >= 500 && attempt === 0) { lastErr = e; continue; }
        throw e;
      }
      return j.result;
    } catch (err) {
      if (err && err.status === 502 && !String(err.message || '').startsWith('redis_5')) throw err;
      lastErr = err && err.status ? err : Object.assign(new Error('redis_network'), { status: 502 });
      if (attempt === 1) throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export function etagOf(d) {
  return createHash('sha1').update(JSON.stringify(d)).digest('base64url').slice(0, 16);
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  if (body === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== '') {
    if (typeof req.body === 'string') return req.body.length > MAX_BODY ? null : JSON.parse(req.body);
    if (Buffer.isBuffer(req.body)) return req.body.length > MAX_BODY ? null : JSON.parse(req.body.toString('utf8'));
    return req.body;
  }
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) return null;
    chunks.push(c);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

function parseStored(raw) {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    return o && typeof o.etag === 'string' && o.d ? o : null;
  } catch {
    return null;
  }
}

// Krijon një handler për kanalin e dhënë ('sync' ose 'marks').
export function makeHandler(channel) {
  const schema = SCHEMA[channel];
  return async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://x');
      const code = (req.query?.code ?? url.searchParams.get('code') ?? '').toString();
      if (!CODE_RE.test(code)) return send(res, 400, { error: 'bad_code' });
      const key = `juz:${channel}:${code}`;

      if (req.method === 'GET') {
        const etag = (req.query?.etag ?? url.searchParams.get('etag') ?? '').toString();
        const stored = parseStored(await redis(['GET', key])); // 1 komandë
        const cur = stored || { etag: etagOf({}), d: {} };
        const cleanDoc = sanitize(cur.d, schema);
        const { doc: finalDoc, changed } = channel === 'sync' ? stripMenaxhuesiSeed(cleanDoc, code) : { doc: cleanDoc, changed: false };
        if (changed) {
          const nextEtag = etagOf(finalDoc);
          const value = { etag: nextEtag, d: finalDoc };
          await redis(['SET', key, JSON.stringify(value), 'EX', String(TTL_SECONDS)]);
          return send(res, 200, value);
        }
        if (etag && etag === cur.etag) return send(res, 304);
        // të dhënat nga versione më të vjetra pastrohen para se të dërgohen
        return send(res, 200, { etag: cur.etag, d: finalDoc });
      }

      if (req.method === 'POST') {
        let body;
        try {
          body = await readBody(req);
        } catch {
          return send(res, 400, { error: 'bad_json' });
        }
        if (body === null) return send(res, 413, { error: 'too_large' });
        const incoming = sanitize(body && body.d, schema);
        const stored = parseStored(await redis(['GET', key])); // komanda 1
        const merged = mergeDoc(stored ? sanitize(stored.d, schema) : {}, incoming, schema);
        const { doc: finalDoc } = channel === 'sync' ? stripMenaxhuesiSeed(merged, code) : { doc: merged };
        const etag = etagOf(finalDoc);
        const value = { etag, d: finalDoc };
        await redis(['SET', key, JSON.stringify(value), 'EX', String(TTL_SECONDS)]); // komanda 2
        return send(res, 200, value);
      }

      res.setHeader('Allow', 'GET, POST');
      return send(res, 405, { error: 'method' });
    } catch (e) {
      return send(res, e.status || 500, { error: e.message || 'error' });
    }
  };
}
