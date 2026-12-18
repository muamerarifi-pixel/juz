import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../worker.js';

test('juz sw.js splits precache into small CORE_PRECACHE + batched BG_PRECACHE and guards HTML cache', () => {
  const sw = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
  assert.match(sw, /const VERSION = 'juz-v7\.13\.41-cf';/);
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
