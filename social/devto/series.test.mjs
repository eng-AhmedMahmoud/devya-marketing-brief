// node --test social/devto/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SERIES_LOG, applySeries, checkSeriesMap, createSeriesApi, frontMatterOwnsSeries, frontMatterSeries, loadSeriesMap,
  parseSeriesNav, seriesCommand, seriesOf, seriesPlan, suggestSeries, undoChanges, verifySeries, withSeries,
} from './series.mjs';
import { openStore } from './store.mjs';
import { KEY, ME, noSleep } from './fixtures.mjs';

const MAP = {
  series: [
    { name: 'Postgres in Production', match: { tags: ['postgres'], title: ['Postgres|Pagination'] }, articles: [11, 12, 13] },
    { name: 'Modern Node.js', match: { tags: ['node'], title: ['Node\\.js'] }, articles: [21, 22] },
  ],
  standalone: [{ id: 31, why: 'one-off' }],
};
const art = (id, extra = {}) => ({
  id, title: `Article ${id}`, tag_list: 'postgres, webdev', canonical_url: `https://www.devya.dev/blogs/a-${id}`,
  published_at: `2026-10-${String(id).padStart(2, '0')}T09:00:00Z`, body_markdown: `# A${id}\n\nbody`, collection_id: null,
  url: `https://dev.to/${ME}/a-${id}`, ...extra,
});

// A fake dev.to for the series tools: GET/PUT /api/articles/{id} and the
// public article pages, with the series box rendered from collection ids.
function fakeSeriesDevto(articles, { names = {}, frontMatterResets = false, mutate = null } = {}) {
  const db = new Map(articles.map((a) => [a.id, { ...a }]));
  const collections = { ...names };
  let next = 900;
  const calls = [];
  const res = (body, status = 200) => ({ ok: status < 300, status, headers: new Headers(), json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method || 'GET', path: u.pathname, search: u.search, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    const page = [...db.values()].find((a) => new URL(a.url).pathname === u.pathname);
    if (page) {
      if (!page.collection_id) return res('<html><body>no series</body></html>');
      const parts = [...db.values()].filter((a) => a.collection_id === page.collection_id).sort((a, b) => a.published_at.localeCompare(b.published_at));
      const links = parts.map((a, i) => `<a\n href="${new URL(a.url).pathname}"\n class="crayons-link series-switcher__link ${a.id === page.id ? 'series-switcher__link--active' : ''}"\n title="x">\n<span class="series-switcher__num">${i + 1}</span>\n<span class="series-switcher__title">${a.title}</span>\n</a>`).join('\n');
      return res(`<nav class="series-switcher crayons-card"><h2><a href="/${ME}/series/${page.collection_id}">${collections[page.collection_id]} (${parts.length} Part Series)</a></h2><div class="series-switcher__list">${links}</div></nav>`);
    }
    if (init.headers?.['api-key'] !== KEY) return res({ error: 'unauthorized' }, 401);
    const m = u.pathname.match(/^\/api\/articles\/(\d+)$/);
    const a = m && db.get(Number(m[1]));
    if (!a) return res({ error: 'not found' }, 404);
    if ((init.method || 'GET') === 'GET') return res({ ...a });
    if (init.method === 'PUT') {
      const { series } = JSON.parse(init.body).article;
      if (series === null || series === '') a.collection_id = null;
      else {
        let id = Number(Object.keys(collections).find((k) => collections[k] === series));
        if (!id) { id = next++; collections[id] = series; }
        a.collection_id = id;
      }
      if (frontMatterResets && /^---\n[\s\S]*?^title:/m.test(a.body_markdown)) a.collection_id = null;
      if (mutate) mutate(a);
      return res({ ...a });
    }
    return res({ error: 'method' }, 405);
  };
  return { fetch, calls, db, collections };
}
const apiFor = (fake) => createSeriesApi({ apiKey: KEY, fetch: fake.fetch, sleep: noSleep, minIntervalMs: 0 });
const tmpStore = () => { const dir = mkdtempSync(join(tmpdir(), 'devto-series-')); return { store: openStore(dir), done: () => rmSync(dir, { recursive: true, force: true }) }; };
const logOf = (store) => readFileSync(store.path(SERIES_LOG), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('the repo series map is valid: unique names, 2+ articles each, no article twice, patterns compile', () => {
  const map = loadSeriesMap();
  assert.deepEqual(checkSeriesMap(map), []);
  assert.ok(map.series.length >= 2);
});

test('checkSeriesMap catches a duplicate article, a one-part series, a padded name and a bad pattern', () => {
  const errors = checkSeriesMap({
    series: [
      { name: 'A', articles: [1, 2] },
      { name: ' B', articles: [2] },
      { name: 'a', articles: [3, 4], match: { title: ['(oops'] } },
    ],
    standalone: [{ id: 4 }],
  });
  assert.ok(errors.some((e) => /article 2 is in "A" and " B"/.test(e)));
  assert.ok(errors.some((e) => /" B" needs at least 2/.test(e)));
  assert.ok(errors.some((e) => /empty or padded/.test(e)));
  assert.ok(errors.some((e) => /"a" appears twice/.test(e)));
  assert.ok(errors.some((e) => /bad title pattern/.test(e)));
  assert.ok(errors.some((e) => /article 4 is in "a" and "standalone"/.test(e)));
});

test('seriesOf gives the part in reading order; suggestSeries needs a clear winner', () => {
  assert.deepEqual(seriesOf(MAP, 12), { name: 'Postgres in Production', part: 2, of: 3 });
  assert.equal(seriesOf(MAP, 31), null);
  assert.equal(suggestSeries(MAP, { title: 'Keyset Pagination in Postgres', tag_list: ['postgres'] }).name, 'Postgres in Production');
  assert.equal(suggestSeries(MAP, { title: 'Node.js streams', tags: 'node, webdev' }).name, 'Modern Node.js');
  assert.equal(suggestSeries(MAP, { title: 'Something else', tag_list: ['postgres'] }).name, null, 'one tag alone is not enough');
  assert.equal(suggestSeries(MAP, { title: 'Postgres from Node.js', tag_list: [] }).name, null, 'a tie is not a suggestion');
});

test('publish helpers: withSeries sets only the series; frontMatterSeries adds or replaces the line', () => {
  const p = { article: { title: 'T', body_markdown: 'x', tags: ['a'], canonical_url: 'https://www.devya.dev/blogs/t', published: true } };
  assert.deepEqual(withSeries(p, 'Modern Node.js'), { article: { ...p.article, series: 'Modern Node.js' } });
  assert.equal(withSeries(p, null), p);
  assert.equal(p.article.series, undefined, 'the input is not mutated');

  const md = '---\ntitle: "T"\npublished: true\n---\n\nBody';
  assert.equal(frontMatterSeries(md, 'Modern Node.js'), '---\ntitle: "T"\npublished: true\nseries: "Modern Node.js"\n---\n\nBody');
  assert.equal(frontMatterSeries('---\ntitle: T\nseries: Old\n---\nB', 'New'), '---\ntitle: T\nseries: "New"\n---\nB');
  assert.equal(frontMatterSeries('No front matter', 'X'), 'No front matter');
  assert.equal(frontMatterOwnsSeries(md), true);
  assert.equal(frontMatterOwnsSeries('# Heading\n\n---\ntitle: not front matter\n---'), false);
});

test('apply sends only {article: {series}} with a pause between writes, and logs old and new series', async () => {
  const fake = fakeSeriesDevto([art(11), art(12), art(13)]);
  const sleeps = [];
  const { store, done } = tmpStore();
  try {
    const r = await applySeries({ api: apiFor(fake), changes: [11, 12, 13].map((id) => ({ id, series: 'Postgres in Production' })), addLog: (x) => store.appendLine(SERIES_LOG, x), pauseMs: 4000, sleep: async (ms) => sleeps.push(ms), at: () => '2026-12-03T00:00:00Z' });
    assert.equal(r.stopped, null);
    const puts = fake.calls.filter((c) => c.method === 'PUT');
    assert.equal(puts.length, 3);
    for (const p of puts) assert.deepEqual(p.body, { article: { series: 'Postgres in Production' } });
    assert.deepEqual(sleeps.filter((ms) => ms === 4000).length, 2, 'a pause between writes, not before the first');
    const log = logOf(store);
    assert.deepEqual(log.map((x) => [x.id, x.old.series, x.new.series, x.ok, x.guardUnchanged]), [11, 12, 13].map((id) => [id, null, 'Postgres in Production', true, true]));
    assert.equal(new Set(log.map((x) => x.new.collection_id)).size, 1);
  } finally { done(); }
});

test('apply stops at the first write that changed anything beyond the series', async () => {
  const fake = fakeSeriesDevto([art(11), art(12)], { mutate: (a) => { if (a.id === 11) a.title = 'Changed'; } });
  const { store, done } = tmpStore();
  try {
    const r = await applySeries({ api: apiFor(fake), changes: [11, 12].map((id) => ({ id, series: 'S' })), addLog: (x) => store.appendLine(SERIES_LOG, x), sleep: noSleep });
    assert.equal(r.stopped.id, 11);
    assert.equal(r.stopped.guardUnchanged, false);
    assert.equal(fake.calls.filter((c) => c.method === 'PUT').length, 1, 'nothing after it was written');
  } finally { done(); }
});

test('plan: in place, to set, blocked by front matter, new articles with a suggestion, standalone left alone', () => {
  const live = {
    11: art(11, { collection_id: 500 }),
    12: art(12),
    13: art(13, { body_markdown: '---\ntitle: "A13"\n---\nbody' }),
    21: art(21, { collection_id: 777 }),
    31: art(31),
    40: art(40, { title: 'Keyset Pagination in Postgres', tag_list: 'postgres' }),
  };
  const log = [{ action: 'apply', ok: true, id: 11, new: { series: 'Postgres in Production', collection_id: 500 } }];
  const p = seriesPlan({ map: MAP, live, log });
  assert.deepEqual(p.ok.map((x) => x.id), [11]);
  assert.deepEqual(p.changes.map((x) => [x.id, x.series]), [[12, 'Postgres in Production'], [21, 'Modern Node.js']]);
  assert.deepEqual(p.blocked.map((x) => x.id), [13, 22]);
  assert.match(p.blocked[0].reason, /series: "Postgres in Production"/);
  assert.match(p.blocked[1].reason, /not a published article/);
  assert.deepEqual(p.unassigned.map((x) => [x.id, x.suggestion.name]), [[40, 'Postgres in Production']]);
  assert.deepEqual(p.standaloneInSeries, []);
});

test('undo puts back the series each article had before its first apply, and skips an unnamed old series', () => {
  const log = [
    { action: 'apply', ok: true, id: 11, title: 'a', old: { series: null, collection_id: null }, new: { series: 'S1', collection_id: 1 } },
    { action: 'apply', ok: true, id: 11, title: 'a', old: { series: 'S1', collection_id: 1 }, new: { series: 'S2', collection_id: 2 } },
    { action: 'apply', ok: true, id: 12, title: 'b', old: { series: null, collection_id: 9, unknown: true }, new: { series: 'S1', collection_id: 1 } },
    { action: 'apply', ok: true, id: 13, title: 'c', old: { series: null, collection_id: null }, new: { series: 'S1', collection_id: 1 } },
    { action: 'undo', ok: true, id: 13, title: 'c', old: { series: 'S1' }, new: { series: null } },
    { action: 'apply', ok: false, id: 14, title: 'd', old: { series: null, collection_id: null }, new: { series: 'S1', collection_id: null } },
  ];
  const { changes, manual } = undoChanges(log);
  assert.deepEqual(changes.map((c) => [c.id, c.series, c.from]), [[11, null, 'S1']]);
  assert.deepEqual(manual.map((c) => c.id), [12]);
});

test('parseSeriesNav reads a collapsed long series: the "more parts" stand-in is not a part', () => {
  const a = (n, cls = '') => `<a\n href="/u/p${n}"\n class="crayons-link series-switcher__link ${cls}"\n data-preload-image=""\n title="Published Jul 1">\n <span class="series-switcher__num">${n}</span>\n <span class="series-switcher__title">Part ${n} &amp; more</span>\n</a>`;
  const html = `<nav class="series-switcher crayons-card"><header><h2><a href="/u/series/47738">Upgrading the Stack in 2026 (7 Part Series)</a></h2></header><div class="series-switcher__list">
${a(1)}${a(2)}
<a href="/u/p3" class="crayons-link series-switcher__link series-switcher__link--active series-switcher__link--inbetween" data-no-instant><span class="series-switcher__num">...</span><span class="series-switcher__title">3 more parts...</span></a>
${a(3, 'series-switcher__link--hidden')}${a(4, 'series-switcher__link--active')}${a(5, 'series-switcher__link--hidden')}${a(6)}${a(7)}</div></nav>`;
  const nav = parseSeriesNav(html);
  assert.equal(nav.name, 'Upgrading the Stack in 2026');
  assert.equal(nav.count, 7);
  assert.equal(nav.collectionId, 47738);
  assert.equal(nav.active, 4);
  assert.deepEqual(nav.parts.map((p) => p.num), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(nav.parts[0].title, 'Part 1 & more');
  assert.equal(parseSeriesNav('<html>no series</html>'), null);
});

test('verify checks each page against the API and reports where reading order and publish order differ', async () => {
  const fake = fakeSeriesDevto([art(11, { collection_id: 5 }), art(12, { collection_id: 5 }), art(13, { collection_id: 5, published_at: '2026-10-01T00:00:00Z' })], { names: { 5: 'Postgres in Production' } });
  const live = Object.fromEntries([...fake.db.values()].map((a) => [a.id, a]));
  const map = { series: [MAP.series[0]] };
  const { rows, orderNotes } = await verifySeries({ map, live, api: apiFor(fake), sleep: noSleep });
  assert.ok(rows.every((r) => r.ok), JSON.stringify(rows));
  assert.deepEqual(rows.map((r) => [r.id, r.part, r.mapPart]), [[11, 2, 1], [12, 3, 2], [13, 1, 3]]);
  assert.deepEqual(orderNotes, [{ series: 'Postgres in Production', mapOrder: [11, 12, 13], shownOrder: [13, 11, 12] }]);
  const pageCalls = fake.calls.filter((c) => !c.path.startsWith('/api/'));
  assert.ok(pageCalls.every((c) => !c.headers['api-key']), 'the key is never sent to a public page');
});

test('devto series: plan, apply, verify, undo end to end; the front-matter article stays blocked', async () => {
  const fake = fakeSeriesDevto([art(11), art(12), art(13, { body_markdown: '---\ntitle: "A13"\n---\nbody' }), art(21), art(22), art(31)], { frontMatterResets: true });
  const out = [];
  const { store, done } = tmpStore();
  const run = (sub, extra = {}) => seriesCommand({ sub, map: MAP, api: apiFor(fake), listArticles: async () => [...fake.db.values()], store, print: (l) => out.push(l), pauseMs: 0, sleep: noSleep, ...extra });
  try {
    assert.equal(await run('plan'), 0);
    assert.equal(fake.calls.filter((c) => c.method === 'PUT').length, 0, 'plan never writes');
    assert.equal(await run('apply', { dryRun: true }), 0);
    assert.equal(fake.calls.filter((c) => c.method === 'PUT').length, 0, '--dry-run never writes');
    assert.equal(await run('apply'), 0);
    assert.equal(fake.calls.filter((c) => c.method === 'PUT').length, 4);
    assert.ok(out.some((l) => /^blocked 13 .*front matter/.test(l)));
    out.length = 0;
    assert.equal(await run('plan'), 0);
    assert.match(out[0], /4 article\(s\) in place · 0 to set · 1 blocked/);
    out.length = 0;
    assert.equal(await run('verify'), 0, out.join('\n'));
    assert.ok(out.some((l) => /verified 4\/4/.test(l)));
    assert.equal(await run('undo', { only: new Set([21, 22]) }), 0);
    assert.equal(fake.db.get(21).collection_id, null);
    assert.equal(fake.db.get(11).collection_id !== null, true, '--only leaves the rest alone');
    assert.deepEqual(logOf(store).filter((r) => r.action === 'undo').map((r) => [r.id, r.new.series]), [[22, null], [21, null]]);
  } finally { done(); }
});

test('devto series refuses a broken map before any request', async () => {
  const fake = fakeSeriesDevto([]);
  const out = [];
  const { store, done } = tmpStore();
  try {
    const code = await seriesCommand({ sub: 'apply', map: { series: [{ name: 'X', articles: [1] }] }, api: apiFor(fake), listArticles: async () => [], store, print: (l) => out.push(l) });
    assert.equal(code, 2);
    assert.equal(fake.calls.length, 0);
    assert.match(out[0], /needs at least 2 articles/);
  } finally { done(); }
});
