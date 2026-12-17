import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../worker.js';
import { GET as menaxhuesiGet } from '../api/menaxhuesi.js';

test('juz sw.js splits precache into small CORE_PRECACHE + batched BG_PRECACHE and guards HTML cache', () => {
  const sw = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
  assert.match(sw, /const VERSION = 'juz-v7\.13\.40-cf';/);
  assert.match(sw, /const CORE_PRECACHE = \[/);
  assert.match(sw, /const BG_PRECACHE = \[/);
  assert.match(sw, /async function warmBackground\(cache\)/);
  assert.match(sw, /function isGoodHtml\(res\)/);
  assert.match(sw, /function offlineFallbackHtml\(\)/);
});

test('juz app.js retries boot JSON fetches and reduces sync backoff', () => {
  const app = fs.readFileSync(path.resolve('public/app.js'), 'utf8');
  assert.match(app, /const BACKOFF_MS = 15000;/);
  assert.match(app, /const OFF_BACKOFF_MS = 2 \* 60000;/);
  assert.match(app, /async function fetchJsonRetry\(/);
  assert.match(app, /Provo përsëri/);
});

test('juz index.html upgrades plain http:// to https:// on non-localhost hosts', () => {
  const html = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
  assert.match(html, /location\.protocol === 'http:'/);
  assert.match(html, /location\.replace\('https:\/\/'/);
});

test('worker.js safely handles 304 Not Modified on /index.html without throwing', async () => {
  const env = {
    ASSETS: {
      async fetch() {
        return new Response(null, { status: 304, headers: { etag: '"abc"' } });
      },
    },
  };
  const res = await worker.fetch(new Request('https://juz.muamer-arifi.workers.dev/index.html'), env);
  assert.equal(res.status, 304);
});

test('/api/menaxhuesi retries once on transient upstream 503 and succeeds', async () => {
  const origFetch = globalThis.fetch;
  let attempts = 0;
  try {
    globalThis.fetch = async () => {
      attempts++;
      if (attempts === 1) return new Response('warming up', { status: 503 });
      return new Response(JSON.stringify({
        week: '26 Nëntor - 2 Dhjetor 2026',
        progress: { Muhamer: { pages: 20, total: 20 } },
        core: { historyLog: [{ period: '26 Nëntor - 2 Dhjetor 2026', data: [{ name: 'Muhamer', juz: 7 }] }] },
      }), { status: 200 });
    };
    const r = await menaxhuesiGet();
    assert.equal(r.status, 200);
    assert.equal(attempts, 2);
    const body = await r.json();
    assert.equal(body.ok, true);
    assert.equal(body.count, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});
