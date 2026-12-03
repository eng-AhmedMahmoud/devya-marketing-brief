// dev.to series for @ahmed_mahmoud360: the series map (series.json) and the
// tools that keep dev.to in line with it.
//
//   devto series [plan]                 read-only: the map against dev.to (what apply would change)
//   devto series apply [--only ids] [--dry-run]
//                                        set each mapped article's series, one PUT per article
//   devto series verify                 every mapped article through the API and on its public page
//   devto series undo [--only ids] [--dry-run]
//                                        put back the series each article had before `apply`
//
// The only write is PUT /api/articles/{id} with the body {"article":{"series":…}}
// and nothing else. Before each write the article's guard fields (title,
// tags, canonical_url, published_at and the SHA-256 of body_markdown) are
// read, and after it they must be identical, or the run stops. Every write is
// logged to $DEVTO_HOME/series/applied.jsonl with the article id and its old
// and new series; `undo` reads that log.
//
// New posts: the article publisher (the daily cross-post in main-portfolio)
// can send the series on publish with withSeries(), or frontMatterSeries()
// when the body carries front matter. Otherwise add the new id to series.json
// (`plan` suggests a series from each series' match rules) and run `apply`.
//
// dev.to always lists a series in publish-date order. The map's order is the
// intended reading order; `verify` reports where the two differ and never
// changes a date.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCEPT, API, ForemError, UA } from './forem.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SERIES_LOG = 'series/applied.jsonl';
export const MAX_NAME = 100;

export const loadSeriesMap = (path = join(HERE, 'series.json')) => JSON.parse(readFileSync(path, 'utf8'));

// Problems with a map, as strings (empty when it is fine).
export function checkSeriesMap(map) {
  const errors = [];
  const where = new Map();
  const place = (id, label) => {
    if (!Number.isInteger(id) || id <= 0) return errors.push(`${label}: bad article id ${JSON.stringify(id)}`);
    if (where.has(id)) return errors.push(`article ${id} is in "${where.get(id)}" and "${label}"`);
    where.set(id, label);
  };
  const names = new Set();
  for (const s of map?.series || []) {
    const name = String(s?.name ?? '');
    if (!name.trim() || name !== name.trim()) errors.push(`series name ${JSON.stringify(s?.name)} is empty or padded`);
    if (name.length > MAX_NAME) errors.push(`series "${name}" is longer than ${MAX_NAME} characters`);
    if (names.has(name.toLowerCase())) errors.push(`series "${name}" appears twice`);
    names.add(name.toLowerCase());
    if (!Array.isArray(s.articles) || s.articles.length < 2) errors.push(`series "${name}" needs at least 2 articles`);
    for (const id of s.articles || []) place(id, name);
    for (const re of s.match?.title || []) {
      try { new RegExp(re, 'i'); } catch { errors.push(`series "${name}": bad title pattern ${re}`); }
    }
  }
  for (const x of map?.standalone || []) place(x?.id, 'standalone');
  return errors;
}

// {name, part, of} for an article in the map, or null.
export function seriesOf(map, id) {
  for (const s of map.series) {
    const i = s.articles.indexOf(id);
    if (i > -1) return { name: s.name, part: i + 1, of: s.articles.length };
  }
  return null;
}

const tagsOf = (a) => (Array.isArray(a?.tag_list) ? a.tag_list : Array.isArray(a?.tags) ? a.tags : String(a?.tag_list || a?.tags || '').split(','))
  .map((t) => String(t).trim().toLowerCase()).filter(Boolean);

// A series for an article that is not in the map yet, from each series'
// `match` rules (tags count 1 each, a title pattern 2). Returns the best
// series only when it scores at least 2 and nothing ties it; otherwise null.
export function suggestSeries(map, article) {
  const tags = new Set(tagsOf(article));
  const title = String(article?.title || '');
  const scored = map.series.map((s) => {
    const t = (s.match?.tags || []).filter((x) => tags.has(x.toLowerCase())).length;
    const p = (s.match?.title || []).filter((re) => new RegExp(re, 'i').test(title)).length;
    return { name: s.name, score: t + 2 * p };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  if (!best || best.score < 2 || (next && next.score === best.score)) return { name: null, candidates: scored.slice(0, 3) };
  return { name: best.name, candidates: scored.slice(0, 3) };
}

// The create/update payload with the series set (POST or PUT /api/articles).
export function withSeries(payload, series) {
  if (!series) return payload;
  return { ...payload, article: { ...(payload?.article || {}), series } };
}

const FM = /^(\s*---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/;
export const frontMatter = (md) => FM.exec(String(md || ''))?.[2] ?? null;
// dev.to re-reads front matter on every save, and a `title:` there clears any
// series set through the API, so such an article only keeps a series that is
// written in its front matter.
export const frontMatterOwnsSeries = (md) => /^title\s*:/m.test(frontMatter(md) ?? '');

// Markdown with `series:` set in its front matter (added or replaced), for a
// publisher that sends front matter. Unchanged when there is no front matter.
export function frontMatterSeries(md, series) {
  const m = FM.exec(String(md || ''));
  if (!m || !series) return md;
  const line = `series: ${JSON.stringify(series)}`;
  const body = /^series\s*:.*$/m.test(m[2]) ? m[2].replace(/^series\s*:.*$/m, line) : `${m[2]}\n${line}`;
  return md.replace(FM, `${m[1]}${body}${m[3]}`);
}

const sha = (s) => createHash('sha256').update(String(s ?? '')).digest('hex');
// The fields a series change must leave as they were.
export const guardOf = (a) => ({
  title: a?.title ?? null,
  tags: tagsOf(a).sort(),
  canonical_url: a?.canonical_url ?? null,
  published_at: a?.published_at ?? null,
  body: sha(a?.body_markdown),
});
const sameGuard = (a, b) => JSON.stringify(guardOf(a)) === JSON.stringify(guardOf(b));

// API access for the series tools. `read` asks for a fresh copy (a query
// param keeps an edge cache from answering with the copy before a write).
export function createSeriesApi({ apiKey, fetch = globalThis.fetch, base = API, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), minIntervalMs = 400, maxTries = 5, now = Date.now } = {}) {
  if (!apiKey) throw new ForemError('no dev.to API key');
  let last = 0;
  async function call(method, url, { body, json = true, auth = true } = {}) {
    const where = `${method} ${new URL(url).pathname}`;
    for (let attempt = 1; ; attempt++) {
      const wait = last + minIntervalMs - now();
      if (wait > 0) await sleep(wait);
      last = now();
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: { accept: json ? ACCEPT : 'text/html', 'user-agent': UA, ...(auth ? { 'api-key': apiKey } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      } catch (e) {
        // PUT {series} is idempotent, so retrying after a lost response is safe.
        if (attempt < maxTries) { await sleep(2000 * attempt); continue; }
        throw new ForemError(`${where}: network error (${e?.cause?.code || e?.code || 'fetch failed'})`);
      }
      if ((res.status === 429 || res.status >= 500) && attempt < maxTries) {
        const ra = Number(res.headers?.get?.('retry-after'));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 60) * 1000 : 3000 * attempt);
        continue;
      }
      if (!res.ok) throw new ForemError(`${where}: HTTP ${res.status}`, res.status);
      return json ? res.json() : res.text();
    }
  }
  return {
    read: (id) => call('GET', `${base}/articles/${encodeURIComponent(id)}?fresh=${now()}`),
    setSeries(id, series) {
      if (!Number.isInteger(id) || id <= 0) throw new ForemError(`bad article id ${id}`);
      if (series !== null && (typeof series !== 'string' || !series.trim())) throw new ForemError(`bad series ${JSON.stringify(series)}`);
      return call('PUT', `${base}/articles/${id}`, { body: { article: { series } } });
    },
    page: (url) => call('GET', `${url}${url.includes('?') ? '&' : '?'}fresh=${now()}`, { json: false, auth: false }),
  };
}

const decode = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

// The series box on a public dev.to article page, or null when there is none.
// A long series is collapsed: a "N more parts..." link (class --inbetween,
// also marked --active, number "...") stands in for the hidden parts, which
// are still in the HTML with class --hidden. That stand-in is skipped.
export function parseSeriesNav(html) {
  const nav = /<nav[^>]*class="[^"]*series-switcher[\s\S]*?<\/nav>/i.exec(String(html || ''))?.[0];
  if (!nav) return null;
  const head = /<a[^>]*href="[^"]*\/series\/(\d+)"[^>]*>([\s\S]*?)\((\d+) Part Series\)\s*<\/a>/i.exec(nav);
  const parts = [...nav.matchAll(/<a\s[^>]*?href="([^"]+)"[^>]*?class="([^"]*series-switcher__link[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .filter((m) => !/series-switcher__link--inbetween/.test(m[2]))
    .map((m) => ({ m, num: /series-switcher__num">\s*(\d+)\s*</.exec(m[3]), title: /series-switcher__title">([\s\S]*?)<\/span>/.exec(m[3]) }))
    .filter((x) => x.num)
    .map(({ m, num, title }) => ({ href: m[1], active: /series-switcher__link--active/.test(m[2]), num: Number(num[1]), title: decode(title?.[1] || '') }));
  return {
    name: head ? decode(head[2]) : null,
    collectionId: head ? Number(head[1]) : null,
    count: head ? Number(head[3]) : null,
    parts,
    active: parts.find((p) => p.active)?.num ?? null,
  };
}

// Records of the log: {at, action: 'apply'|'undo', id, title, old, new, guardUnchanged, ok}.
// The collection id each series name got from its last successful apply.
export function knownCollections(log) {
  const known = {};
  for (const r of log) if (r.action === 'apply' && r.ok && r.new?.series && r.new?.collection_id) known[r.new.series] = r.new.collection_id;
  return known;
}

// The map against dev.to. `live` is {id: article from read()} for every
// published article (with collection_id and body_markdown).
// Returns {changes, ok, blocked, unassigned, unmapped, standaloneInSeries}.
export function seriesPlan({ map, live, log = [] }) {
  const known = knownCollections(log);
  const out = { changes: [], ok: [], blocked: [], unassigned: [], unmapped: [], standaloneInSeries: [] };
  const mapped = new Set();
  for (const s of map.series) {
    s.articles.forEach((id, i) => {
      mapped.add(id);
      const a = live[id];
      const row = { id, title: a?.title ?? null, series: s.name, part: i + 1, collection_id: a?.collection_id ?? null };
      if (!a) return out.blocked.push({ ...row, reason: 'not a published article of this account' });
      const inPlace = known[s.name] && a.collection_id === known[s.name];
      if (inPlace) return out.ok.push(row);
      if (frontMatterOwnsSeries(a.body_markdown)) return out.blocked.push({ ...row, reason: `its front matter has a title, so dev.to drops a series set through the API: add  series: ${JSON.stringify(s.name)}  to its front matter instead` });
      out.changes.push(row);
    });
  }
  const standalone = new Set((map.standalone || []).map((x) => x.id));
  for (const a of Object.values(live)) {
    if (mapped.has(a.id)) continue;
    if (standalone.has(a.id)) { if (a.collection_id) out.standaloneInSeries.push({ id: a.id, title: a.title, collection_id: a.collection_id }); continue; }
    if (a.collection_id) out.unmapped.push({ id: a.id, title: a.title, collection_id: a.collection_id });
    else out.unassigned.push({ id: a.id, title: a.title, suggestion: suggestSeries(map, a) });
  }
  return out;
}

// One PUT per change, `pauseMs` apart, each checked and logged. Stops at the
// first write that changed a guard field (exit code 3 from the CLI).
// `known` (knownCollections) names the series an article was in before; an
// old collection with no known name is logged as {series: null, unknown: true}
// and undo leaves that article alone.
export async function applySeries({ api, changes, addLog, pauseMs = 4000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), settleTries = 6, at = () => new Date().toISOString(), known = {} }) {
  const nameOf = (cid) => (cid ? Object.keys(known).find((n) => known[n] === cid) ?? null : null);
  const done = [];
  for (const [i, c] of changes.entries()) {
    if (i) await sleep(pauseMs);
    const before = await api.read(c.id);
    const t = at();
    await api.setSeries(c.id, c.series);
    let after = await api.read(c.id);
    for (let k = 1; k < settleTries && settleCheck(after, c.series); k++) { await sleep(2000); after = await api.read(c.id); }
    const guardUnchanged = sameGuard(before, after);
    const landed = c.series === null ? (after.collection_id ?? null) === null : !!after.collection_id;
    const rec = {
      at: t, action: c.action || 'apply', id: c.id, title: before.title,
      old: { series: c.action === 'undo' ? c.from : nameOf(before.collection_id), collection_id: before.collection_id ?? null, ...(c.action !== 'undo' && before.collection_id && !nameOf(before.collection_id) ? { unknown: true } : {}) },
      new: { series: c.series, collection_id: after.collection_id ?? null },
      guardUnchanged, ok: guardUnchanged && landed,
    };
    addLog(rec);
    done.push(rec);
    if (!guardUnchanged) return { done, stopped: rec };
  }
  return { done, stopped: null };
}
// true while the write has not shown up yet
const settleCheck = (a, series) => (series === null ? (a.collection_id ?? null) !== null : !a.collection_id);

// What undo puts back: per article, the `old` of its first successful apply
// since its last successful undo. Articles whose old series had no known name
// come back in `manual` (undo cannot name it, so it does not touch them).
export function undoChanges(log, only = null) {
  const restore = new Map();
  for (const r of log) {
    if (r.action === 'apply' && r.ok && !restore.has(r.id)) restore.set(r.id, { id: r.id, title: r.title, series: r.old?.series ?? null, from: r.new.series, action: 'undo', unknown: !!r.old?.unknown, oldCollection: r.old?.collection_id ?? null });
    if (r.action === 'undo' && r.ok) restore.delete(r.id);
  }
  const list = [...restore.values()].filter((c) => !only || only.has(c.id)).reverse();
  return { changes: list.filter((c) => !c.unknown), manual: list.filter((c) => c.unknown) };
}

// The public pages of the mapped articles: each must show its series by name,
// with its part number as dev.to numbers it (publish-date order).
export async function verifySeries({ map, live, api, pauseMs = 1000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), skip = new Set() }) {
  const rows = [];
  const orderNotes = [];
  for (const s of map.series) {
    const ids = s.articles.filter((id) => live[id] && !skip.has(id));
    const byDate = [...ids].sort((a, b) => String(live[a].published_at).localeCompare(String(live[b].published_at)) || a - b);
    if (ids.some((id, i) => id !== byDate[i])) orderNotes.push({ series: s.name, mapOrder: ids, shownOrder: byDate });
    const collections = new Set(ids.map((id) => live[id].collection_id));
    for (const id of ids) {
      await sleep(rows.length ? pauseMs : 0);
      const nav = parseSeriesNav(await api.page(live[id].url));
      const want = byDate.indexOf(id) + 1;
      const problems = [];
      if (!live[id].collection_id) problems.push('API: no collection_id');
      if (collections.size !== 1) problems.push(`API: the series' articles are in ${collections.size} different collections`);
      if (!nav) problems.push('page: no series box');
      else {
        if (nav.name !== s.name) problems.push(`page: series "${nav.name}"`);
        if (nav.count !== ids.length) problems.push(`page: ${nav.count} parts, expected ${ids.length}`);
        if (nav.active !== want) problems.push(`page: part ${nav.active}, expected ${want}`);
        if (nav.collectionId !== live[id].collection_id) problems.push(`page: collection ${nav.collectionId}, API says ${live[id].collection_id}`);
      }
      rows.push({ id, series: s.name, part: want, mapPart: s.articles.indexOf(id) + 1, ok: !problems.length, problems });
    }
  }
  return { rows, orderNotes };
}

export function readSeriesLog(store) {
  const f = store.path(SERIES_LOG);
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
}

// Every published article of the account, read one by one (fresh, with
// collection_id and body_markdown), as {id: article}.
async function liveArticles(listArticles, api) {
  const live = {};
  for (const a of await listArticles()) live[a.id] = { ...(await api.read(a.id)), url: a.url, published_at: a.published_at };
  return live;
}

const short = (t) => (String(t || '').length > 70 ? `${String(t).slice(0, 69)}…` : String(t || ''));

// `devto series <sub>`. Returns the exit code: 0 ok · 1 something did not
// land or verify · 2 bad map or usage · 3 a write changed a guard field (stopped).
export async function seriesCommand({ sub = 'plan', only = null, dryRun = false, map, api, listArticles, store, print = console.log, pauseMs = Number(process.env.DEVTO_SERIES_PAUSE_MS || 4000), sleep }) {
  const errors = checkSeriesMap(map);
  if (errors.length) { for (const e of errors) print(`series.json: ${e}`); return 2; }
  const log = readSeriesLog(store);
  const addLog = (r) => store.appendLine(SERIES_LOG, r);
  const opts = sleep ? { sleep } : {};
  const report = (recs) => { for (const r of recs) print(`${r.ok ? 'ok  ' : 'FAIL'} ${r.action} ${r.id} ${short(r.title)}: ${r.old.series ?? 'no series'} → ${r.new.series ?? 'no series'} (collection ${r.new.collection_id ?? '-'})${r.guardUnchanged ? '' : ' GUARD FIELDS CHANGED'}`); };
  const finish = ({ done, stopped }) => { report(done); if (stopped) { print(`stopped: article ${stopped.id} changed beyond its series; nothing after it was written`); return 3; } return done.every((r) => r.ok) ? 0 : 1; };

  if (sub === 'undo') {
    const { changes, manual } = undoChanges(log, only);
    for (const m of manual) print(`manual ${m.id} ${short(m.title)}: it was in collection ${m.oldCollection}, whose name is not in the log; set it back by hand`);
    if (!changes.length) { print('nothing to undo'); return 0; }
    if (dryRun) { for (const c of changes) print(`would restore ${c.id} ${short(c.title)}: ${c.from} → ${c.series ?? 'no series'}`); return 0; }
    return finish(await applySeries({ api, changes, addLog, pauseMs, ...opts }));
  }

  const live = await liveArticles(listArticles, api);
  const plan = seriesPlan({ map, live, log });

  if (sub === 'plan' || (sub === 'apply' && dryRun)) {
    print(`series: ${map.series.length} in the map · ${plan.ok.length} article(s) in place · ${plan.changes.length} to set · ${plan.blocked.length} blocked · ${plan.unassigned.length} not in the map · ${plan.unmapped.length} in a series the map lacks`);
    for (const c of plan.changes) if (!only || only.has(c.id)) print(`${sub === 'apply' ? 'would set' : 'set'} ${c.id} ${short(c.title)} → "${c.series}" (part ${c.part})`);
    for (const b of plan.blocked) print(`blocked ${b.id} ${short(b.title)} → "${b.series}": ${b.reason}`);
    for (const u of plan.unassigned) print(`new ${u.id} ${short(u.title)}: ${u.suggestion.name ? `suggest "${u.suggestion.name}" (add the id to that series in series.json)` : 'no clear series (standalone, or a new series)'}`);
    for (const u of plan.unmapped) print(`unmapped ${u.id} ${short(u.title)}: in collection ${u.collection_id}, not in series.json`);
    for (const u of plan.standaloneInSeries) print(`standalone ${u.id} ${short(u.title)}: series.json says standalone, dev.to has it in collection ${u.collection_id}`);
    return 0;
  }
  if (sub === 'apply') {
    const changes = plan.changes.filter((c) => !only || only.has(c.id));
    for (const b of plan.blocked) print(`blocked ${b.id} ${short(b.title)}: ${b.reason}`);
    if (!changes.length) { print('nothing to set'); return 0; }
    return finish(await applySeries({ api, changes, addLog, pauseMs, known: knownCollections(log), ...opts }));
  }
  if (sub === 'verify') {
    const skip = new Set(plan.blocked.map((b) => b.id));
    const { rows, orderNotes } = await verifySeries({ map, live, api, skip, ...opts });
    for (const r of rows) if (!r.ok) print(`FAIL ${r.id} "${r.series}": ${r.problems.join('; ')}`);
    for (const n of orderNotes) print(`order "${n.series}": dev.to shows ${n.shownOrder.join(', ')} (publish date); the map reads ${n.mapOrder.join(', ')}`);
    for (const b of plan.blocked) print(`not verified ${b.id} "${b.series}": blocked (${b.reason})`);
    const bad = rows.filter((r) => !r.ok).length;
    print(`verified ${rows.length - bad}/${rows.length} article page(s) across ${new Set(rows.map((r) => r.series)).size} series${bad ? `, ${bad} failed` : ''}`);
    return bad ? 1 : 0;
  }
  print('usage: devto series [plan] | apply [--only <ids>] [--dry-run] | verify | undo [--only <ids>] [--dry-run]');
  return 2;
}
