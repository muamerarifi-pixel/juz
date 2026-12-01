import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodToIsoWeek, extractCompletedJuz, GET } from '../api/menaxhuesi.js';
import { SCHEMA, sanitize } from '../public/merge.js';

test('periodToIsoWeek: kthen javën ISO të saktë për periudhat shqipe', () => {
  assert.equal(periodToIsoWeek('24 Shtator - 30 Shtator 2026'), '2026-W40');
  assert.equal(periodToIsoWeek('1 Tetor - 7 Tetor 2026'), '2026-W41');
  assert.equal(periodToIsoWeek('29 Tetor - 4 Nëntor 2026'), '2026-W45');
  assert.equal(periodToIsoWeek('26 Nëntor – 2 Dhjetor 2026'), '2026-W49');
  assert.equal(periodToIsoWeek('29 Dhjetor 2026 - 4 Janar 2027'), '2027-W01');
  assert.equal(periodToIsoWeek('pa format', new Date(Date.UTC(2026, 11, 1))), '2026-W49');
});

test('extractCompletedJuz: merr vetëm xhuzet e përfunduara të Muhamerit dhe respekton formatin e skemës', () => {
  const snap = {
    week: '26 Nëntor - 2 Dhjetor 2026',
    progress: { Muhamer: { pages: 5, total: 20 }, Astriti: { pages: 20, total: 20 } },
    prevWeek: '19 Nëntor - 25 Nëntor 2026',
    prevProgress: { Muhamer: { pages: 20, total: 20 } },
    core: {
      historyLog: [
        {
          period: '26 Nëntor - 2 Dhjetor 2026',
          data: [{ name: 'Muhamer', juz: 7 }, { name: 'Astriti', juz: 2 }],
        },
        {
          period: '19 Nëntor - 25 Nëntor 2026',
          data: [{ name: 'Muhamer', juz: 29 }],
        },
        {
          period: '29 Tetor - 4 Nëntor 2026',
          data: [{ name: 'Muhamer', juz: 7 }],
          progress: { Muhamer: { pages: 20, total: 20 } },
        },
        {
          period: '22 Tetor - 28 Tetor 2026',
          data: [{ name: 'Muhamer', juz: 30 }],
          done: ['Muhamer'],
        },
        {
          period: '15 Tetor - 21 Tetor 2026',
          data: [{ name: 'Muhamer', juz: 22 }],
          progress: { Muhamer: { pages: 10, total: 20 } },
        },
      ],
    },
  };

  const done = extractCompletedJuz(snap, 'Muhamer');
  assert.deepEqual(done, {
    7: '2026-W45',
    29: '2026-W48',
    30: '2026-W44',
  });

  // Kontrollon se vlerat kalojnë sanitize() pa u hequr
  const now = 1_800_000_000_000;
  const wrapped = Object.fromEntries(Object.entries(done).map(([j, wk]) => [j, [now, wk]]));
  const cleaned = sanitize({ done: wrapped }, SCHEMA.sync, now);
  assert.deepEqual(cleaned.done, wrapped);
});

test('extractCompletedJuz: kur një xhuz përfundohet prapë më vonë, mban javën më të re', () => {
  const snap = {
    week: '26 Nëntor - 2 Dhjetor 2026',
    progress: { Muhamer: { pages: 20, total: 20 } },
    core: {
      historyLog: [
        { period: '26 Nëntor - 2 Dhjetor 2026', data: [{ name: 'Muhamer', juz: 7 }] },
        { period: '29 Tetor - 4 Nëntor 2026', data: [{ name: 'Muhamer', juz: 7 }], progress: { Muhamer: { pages: 20, total: 20 } } },
      ],
    },
  };
  assert.deepEqual(extractCompletedJuz(snap, 'Muhamer'), { 7: '2026-W49' });
});

test('/api/menaxhuesi GET: kthen JSON 200 ose 502 në gabim upstream', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      week: '26 Nëntor - 2 Dhjetor 2026',
      progress: { Muhamer: { pages: 20, total: 20 } },
      core: { historyLog: [{ period: '26 Nëntor - 2 Dhjetor 2026', data: [{ name: 'Muhamer', juz: 7 }] }] },
    }), { status: 200 });

    const r = await GET();
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const body = await r.json();
    assert.deepEqual(body, { ok: true, name: 'Muhamer', done: { 7: '2026-W49' }, count: 1 });

    globalThis.fetch = async () => new Response('fail', { status: 503 });
    const bad = await GET();
    assert.equal(bad.status, 502);
    assert.equal(bad.headers.get('cache-control'), 'no-store');
  } finally {
    globalThis.fetch = origFetch;
  }
});
