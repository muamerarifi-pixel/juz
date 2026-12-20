import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../worker.js';
import { stripMenaxhuesiSeed } from '../api/_store.js';

test('juz sw.js splits precache into small CORE_PRECACHE + batched BG_PRECACHE and guards HTML cache', () => {
  const sw = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
  assert.match(sw, /const VERSION = 'juz-v7\.13\.42-cf';/);
  assert.match(sw, /const CORE_PRECACHE = \[/);
  assert.match(sw, /const BG_PRECACHE = \[/);
  assert.match(sw, /async function warmBackground\(cache\)/);
  assert.match(sw, /function isGoodHtml\(res\)/);
  assert.match(sw, /function offlineFallbackHtml\(\)/);
});

test('juz app.js retries boot JSON fetches, reduces sync backoff, and has no Menaxhuesi auto-sync', () => {
  const app = fs.readFileSync(path.resolve('public/app.js'), 'utf8');
  assert.match(app, /const BACKOFF_MS = 15000;/);
  assert.match(app, /const OFF_BACKOFF_MS = 2 \* 60000;/);
  assert.match(app, /async function fetchJsonRetry\(/);
  assert.match(app, /Provo përsëri/);
  assert.doesNotMatch(app, /menaxhuesi/i);
});

test('juz index.html upgrades plain http:// to https:// on non-localhost hosts', () => {
  const html = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
  assert.match(html, /location\.protocol === 'http:'/);
  assert.match(html, /location\.replace\('https:\/\/'/);
});

test('worker.js safely handles 304 Not Modified on /index.html and does not expose /api/menaxhuesi', async () => {
  const env = {
    ASSETS: {
      async fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === '/') return new Response(null, { status: 304, headers: { etag: '"abc"' } });
        return new Response('Not Found', { status: 404 });
      },
    },
  };
  const res = await worker.fetch(new Request('https://juz.muamer-arifi.workers.dev/index.html'), env);
  assert.equal(res.status, 304);

  const disconn = await worker.fetch(new Request('https://juz.muamer-arifi.workers.dev/api/menaxhuesi'), env);
  assert.equal(disconn.status, 404);
});

test('stripMenaxhuesiSeed clears auto-imported Menaxhuesi checkmarks for other codes while keeping owner and real user progress intact', () => {
  const orig = process.env.KEEP_MENAXHUESI_CODES;
  try {
    const sample = {
      done: {
        1: [1797000000000, '2026-W50'], // user's own genuine completion
        3: [1796500000000, '2026-W41'],
        7: [1796500000000, '2026-W49'],
        11: [1796500000000, '2026-W42'],
        15: [1797400000000, '2026-W51'],
        16: [1796500000000, '2026-W46'],
        22: [1796500000000, '2026-W43'],
        27: [1796500000000, '2026-W47'],
        28: [1796500000000, '2026-W40'],
        29: [1796500000000, '2026-W48'],
        30: [1796500000000, '2026-W44'],
      },
    };

    // Fail-closed when secret is unset
    delete process.env.KEEP_MENAXHUESI_CODES;
    assert.equal(stripMenaxhuesiSeed(sample, 'OTHER12345', 1798000000000).changed, false);

    // Owner code stays untouched
    process.env.KEEP_MENAXHUESI_CODES = 'OWNER12345';
    const ownerRes = stripMenaxhuesiSeed(sample, 'OWNER12345', 1798000000000);
    assert.equal(ownerRes.changed, false);
    assert.equal(ownerRes.doc.done['3'][1], '2026-W41');

    // Other user gets Menaxhuesi entries tombstoned, genuine Juz 1 kept
    const otherRes = stripMenaxhuesiSeed(sample, 'OTHER12345', 1798000000000);
    assert.equal(otherRes.changed, true);
    assert.deepEqual(otherRes.doc.done['1'], [1797000000000, '2026-W50']);
    for (const j of ['3', '7', '11', '15', '16', '22', '27', '28', '29', '30']) {
      assert.deepEqual(otherRes.doc.done[j], [1798000000000, null], `juz ${j} should be tombstoned`);
    }

    // Running again on already-cleaned doc is a no-op
    assert.equal(stripMenaxhuesiSeed(otherRes.doc, 'OTHER12345', 1798000005000).changed, false);

    // If another user actually has pg['15'] progress, Juz 15 is preserved
    const withPg15 = { ...sample, pg: { 15: [1797400000000, { w: '2026-W51', c: 301 }] } };
    const kept15 = stripMenaxhuesiSeed(withPg15, 'OTHER12345', 1798000000000);
    assert.equal(kept15.changed, true);
    assert.deepEqual(kept15.doc.done['15'], [1797400000000, '2026-W51']);
    assert.deepEqual(kept15.doc.done['3'], [1798000000000, null]);
  } finally {
    if (orig === undefined) delete process.env.KEEP_MENAXHUESI_CODES;
    else process.env.KEEP_MENAXHUESI_CODES = orig;
  }
});
