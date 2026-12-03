// A whole draft-mode run against a mocked dev.to and a mocked drafter:
// state, dedup, flags, the queue. node --test social/devto/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from './forem.mjs';
import { lastRunLines, pendingText, runScan, summaryLine } from './scan.mjs';
import { enqueue, markSeen, openStore } from './store.mjs';
import { KEY, ME, article, comment, fakeDevto, fakeModel, noSleep } from './fixtures.mjs';

function world() {
  const articles = [article(1, { comments_count: 5 }), article(2, { comments_count: 0 }), article(3, { comments_count: 2 })];
  const comments = {
    1: [
      comment('sara', 'How do you mock fetch here?', [comment(ME, 'With a fake fetch.', [], { id: 'mine1' })], { id: 'answered1' }),
      comment('omar', 'Does this work on Node 20?', [], { id: 'new1', at: '2026-11-21T00:00:00Z' }),
      comment('spammer', 'Best casino bonus https://x.example', [], { id: 'spam1', at: '2026-11-22T00:00:00Z' }),
      comment('gone', '[deleted]', [], { id: 'del1' }),
    ],
    2: [comment('x', 'never fetched: comments_count is 0', [], { id: 'skip2' })],
    3: [comment('lina', 'ممكن مثال على retries؟ جربت كذا مرة ومش شغال', [], { id: 'new3' })],
  };
  return fakeDevto({ articles, comments });
}

function harness() {
  const dir = mkdtempSync(join(tmpdir(), 'devto-scan-'));
  const fake = world();
  const client = createClient({ apiKey: KEY, fetch: fake.fetch, sleep: noSleep, minIntervalMs: 0 });
  const store = openStore(dir);
  const reply = (ids, prompt) => ({ drafts: ids.map((id) => (prompt.includes('"author": "lina"') ? { id, action: 'reply', lang: 'ar', reply: 'جرب `node --test` مع fake fetch بيرجع 429 مرتين' } : { id, action: 'reply', lang: 'en', reply: `Yes, \`node --test\` works there (${id}).` })) });
  return { dir, fake, client, store, reply, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('first run drafts new comments, flags spam without the model and skips own/answered/deleted', async () => {
  const h = harness();
  try {
    const model = fakeModel(h.reply);
    const { summary } = await runScan({ client: h.client, store: h.store, username: ME, runModel: model, now: () => new Date('2026-11-28T06:30:00Z') });
    assert.equal(summary.articles, 3);
    assert.equal(summary.scanned, 2, 'an article with comments_count 0 is not fetched');
    assert.ok(!h.fake.calls.some((c) => c.url.searchParams.get('a_id') === '2'));
    assert.deepEqual([summary.comments, summary.newComments, summary.drafted, summary.flagged, summary.own, summary.answered, summary.deleted, summary.failed], [6, 3, 2, 1, 1, 1, 1, 0]);
    assert.equal(model.prompts.length, 2, 'one drafting call per article with drafts to write');
    assert.ok(!model.prompts.join('\n').includes('casino'), 'the spam comment never reaches the model');

    const q = h.store.loadQueue();
    const by = Object.fromEntries(q.items.map((x) => [x.id, x]));
    assert.deepEqual(Object.keys(by).sort(), ['new1', 'new3', 'spam1']);
    assert.equal(by.new1.status, 'pending');
    assert.equal(by.new1.kind, 'reply');
    assert.equal(by.new1.commentUrl, 'https://dev.to/omar/comment/new1');
    assert.equal(by.new1.articleUrl, `https://dev.to/${ME}/article-1`);
    assert.equal(by.new3.lang, 'ar');
    assert.equal(by.spam1.kind, 'flag');
    assert.equal(by.spam1.status, 'flagged');
    assert.match(by.spam1.reason, /^spam: gambling/);
    assert.equal(by.spam1.reply, undefined);

    const seen = h.store.loadState().seen;
    assert.deepEqual(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.outcome])), { mine1: 'own', answered1: 'answered', del1: 'deleted', spam1: 'flagged', new1: 'drafted', new3: 'drafted' });
    assert.match(readFileSync(join(h.dir, 'queue.md'), 'utf8'), /2 pending/);
    assert.equal(h.store.runs().length, 1);
    assert.match(summaryLine(summary), /3 new → 2 drafted, 1 flagged/);
    assert.equal(statSync(join(h.dir, 'queue.json')).mode & 0o777, 0o600);
  } finally {
    h.done();
  }
});

test('second run finds nothing new: no model call, no duplicate queue items', async () => {
  const h = harness();
  try {
    await runScan({ client: h.client, store: h.store, username: ME, runModel: fakeModel(h.reply) });
    const again = fakeModel(h.reply);
    const { summary } = await runScan({ client: h.client, store: h.store, username: ME, runModel: again });
    assert.equal(again.prompts.length, 0);
    assert.equal(summary.newComments, 0);
    assert.equal(summary.seenBefore, 6);
    assert.equal(h.store.loadQueue().items.length, 3);
  } finally {
    h.done();
  }
});

test("next day's run drafts comments on an article published after the last run, and new comments on an old one, through dev.to's edge cache", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devto-scan-edge-'));
  try {
    const articles = [article(1, { comments_count: 1 }), article(2, { comments_count: 0 })];
    const comments = { 1: [comment('sara', 'Does the retry respect Retry-After?', [], { id: 'old1' })] };
    const fake = fakeDevto({ edge: true, articles, comments });
    const store = openStore(dir);
    // A new client per run, as each launchd run is a new process.
    const run = (at) => runScan({ client: createClient({ apiKey: KEY, fetch: fake.fetch, sleep: noSleep, minIntervalMs: 0 }), store, username: ME, runModel: fakeModel(), now: () => new Date(at) });
    const day1 = await run('2026-12-01T06:30:00Z');
    assert.deepEqual([day1.summary.articles, day1.summary.newComments, day1.summary.drafted], [2, 1, 1]);

    // During the day: a new article gets a comment, article 2 gets its first, article 1 a second.
    articles.unshift(article(3, { comments_count: 1 }));
    articles.find((a) => a.id === 2).comments_count = 1;
    articles.find((a) => a.id === 1).comments_count = 2;
    comments[3] = [comment('omar', 'How do you test the stalled-job path?', [], { id: 'new3' })];
    comments[2] = [comment('lina', 'Which Node version did you use?', [], { id: 'new2' })];
    comments[1].push(comment('dina', 'And with a 503?', [], { id: 'late1' }));

    const day2 = await run('2026-12-02T06:30:00Z');
    assert.equal(day2.summary.articles, 3, 'the article published after day 1 is listed');
    assert.deepEqual([day2.summary.scanned, day2.summary.newComments, day2.summary.drafted, day2.summary.seenBefore], [3, 3, 3, 1]);
    assert.deepEqual(store.loadQueue().items.map((x) => x.id).sort(), ['late1', 'new2', 'new3', 'old1']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a comment that fails drafting stays unseen and is retried; after 3 runs it is flagged', async () => {
  const h = harness();
  try {
    const failing = fakeModel((ids, prompt) => ({ drafts: ids.map((id) => (prompt.includes('"author": "lina"') ? { id, action: 'reply', reply: 'English only, wrong language.' } : { id, action: 'reply', reply: `Fine (${id}).` })) }));
    const r1 = await runScan({ client: h.client, store: h.store, username: ME, runModel: failing });
    assert.equal(r1.summary.failed, 1);
    assert.equal(h.store.loadState().seen.new3, undefined);
    assert.equal(h.store.loadState().failures.new3, 1);
    await runScan({ client: h.client, store: h.store, username: ME, runModel: failing });
    const r3 = await runScan({ client: h.client, store: h.store, username: ME, runModel: failing });
    assert.equal(r3.summary.flagged, 1);
    const it = h.store.loadQueue().items.find((x) => x.id === 'new3');
    assert.equal(it.kind, 'flag');
    assert.match(it.reason, /could not draft after 3 runs: not in the comment's language/);
    assert.equal(h.store.loadState().seen.new3.outcome, 'flagged');
  } finally {
    h.done();
  }
});

test('a usage limit stops drafting; the rest is deferred, unseen, for the next run', async () => {
  const h = harness();
  try {
    const capped = fakeModel(() => ({ limit: 'seat' }));
    const { summary } = await runScan({ client: h.client, store: h.store, username: ME, runModel: capped });
    assert.equal(summary.limit, 'seat');
    assert.equal(summary.drafted, 0);
    assert.equal(summary.deferred, 2);
    assert.equal(capped.prompts.length, 1, 'no further calls after the limit');
    const seen = h.store.loadState().seen;
    assert.equal(seen.new1, undefined);
    assert.equal(seen.new3, undefined);
    assert.equal(seen.spam1.outcome, 'flagged');
  } finally {
    h.done();
  }
});

test('--max caps drafts per run; the rest waits unseen', async () => {
  const h = harness();
  try {
    const { summary } = await runScan({ client: h.client, store: h.store, username: ME, runModel: fakeModel(h.reply), maxDrafts: 1 });
    assert.equal(summary.drafted, 1);
    assert.equal(summary.flagged, 1, 'flagging spam does not use the drafting budget');
    assert.equal(summary.deferred, 1);
    assert.equal(h.store.loadState().seen.new3, undefined);
  } finally {
    h.done();
  }
});

test('dry run drafts to dry/ and leaves queue and state untouched; --no-draft only lists', async () => {
  const h = harness();
  try {
    const { summary, added } = await runScan({ client: h.client, store: h.store, username: ME, runModel: fakeModel(h.reply), dryRun: true });
    assert.equal(added.length, 3);
    assert.ok(!existsSync(join(h.dir, 'queue.json')));
    assert.ok(!existsSync(join(h.dir, 'state.json')));
    assert.equal(readdirSync(join(h.dir, 'dry')).length, 2);
    assert.ok(summary.dryFile.endsWith('.md'));
    const model = fakeModel(h.reply);
    const list = await runScan({ client: h.client, store: h.store, username: ME, runModel: model, noDraft: true });
    assert.equal(model.prompts.length, 0);
    assert.deepEqual(list.listed.map((l) => l.id), ['new1', 'spam1', 'new3']);
    assert.ok(!existsSync(join(h.dir, 'state.json')));
  } finally {
    h.done();
  }
});

// One article whose comment tree the test changes between runs.
function liveWorld(tree) {
  const dir = mkdtempSync(join(tmpdir(), 'devto-scan-'));
  const comments = { 1: tree };
  const fake = fakeDevto({ articles: [article(1, { comments_count: 1 })], comments });
  const client = createClient({ apiKey: KEY, fetch: fake.fetch, sleep: noSleep, minIntervalMs: 0 });
  return { dir, comments, store: openStore(dir), client, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const dataOf = (prompt) => JSON.parse(prompt.slice(prompt.indexOf('--- BEGIN DATA ---') + 18, prompt.indexOf('--- END DATA ---')));

test('visitor replies under his own reply are picked up on the next run, with his reply whole in their thread; the queue keeps the whole comment', async () => {
  const long = `Two details landed for me. ${'The poison-row lesson is the one. '.repeat(80)}Do you version the whole payload or just the aggregate?`;
  const w = liveWorld([comment('userx', long, [], { id: 'r1', at: '2026-11-27T07:00:00Z' })]);
  try {
    await runScan({ client: w.client, store: w.store, username: ME, runModel: fakeModel() });
    assert.equal(w.store.loadQueue().items[0].comment, long, 'not clipped at 2,000 characters');
    // He answers r1; the commenter answers him; someone else answers r1 directly.
    const mine = `The version is a schema version. ${'It changes only on breaking changes. '.repeat(30)}Ordering uses a per-aggregate sequence.`;
    w.comments[1] = [comment('userx', long, [
      comment(ME, mine, [comment('userx', 'So the sequence lives in the payload too?', [], { id: 'v2', at: '2026-11-29T08:00:00Z' })], { id: 'm1', at: '2026-11-28T08:00:00Z' }),
      comment('omar', 'Same question here, on Android.', [], { id: 'v3', at: '2026-11-29T09:00:00Z' }),
    ], { id: 'r1', at: '2026-11-27T07:00:00Z' })];
    const model = fakeModel();
    const { summary } = await runScan({ client: w.client, store: w.store, username: ME, runModel: model });
    assert.deepEqual([summary.comments, summary.seenBefore, summary.own, summary.newComments, summary.drafted], [4, 1, 1, 2, 2]);
    const sent = dataOf(model.prompts[0]).comments;
    assert.deepEqual(sent.map((c) => c.id), ['v2', 'v3']);
    assert.deepEqual(sent[0].thread_above.map((t) => [t.id, t.author]), [['r1', 'userx'], ['m1', ME]]);
    assert.equal(sent[0].thread_above[1].text, mine, 'his own reply reaches the drafter whole');
    assert.deepEqual(sent[1].thread_above.map((t) => t.id), ['r1']);
    const q = Object.fromEntries(w.store.loadQueue().items.map((x) => [x.id, x]));
    assert.equal(q.v2.commentUrl, 'https://dev.to/userx/comment/v2', 'the reply goes under the visitor reply, not the root');
    assert.equal(q.v2.thread.at(-1).id, 'm1');
    assert.equal(w.store.loadState().seen.m1.outcome, 'own');
  } finally {
    w.done();
  }
});

test('--redraft: a dry run drafts untouched pending replies again into dry/ only; a draft run replaces them after new comments', async () => {
  const w = liveWorld(['q1', 'q2', 'q3'].map((id, i) => comment(`user${i}`, `Question ${id}: how do I run it?`, [], { id, at: `2026-11-2${i}T00:00:00Z` })));
  try {
    const old = fakeModel((ids) => ({ drafts: ids.map((id) => ({ id, action: 'reply', lang: 'en', reply: `Old draft for ${id}.` })) }));
    await runScan({ client: w.client, store: w.store, username: ME, runModel: old });
    const q = w.store.loadQueue();
    q.items.find((x) => x.id === 'q2').edited = true;
    q.items.push({ id: 'a9', commentId: 'a9', kind: 'comment', source: 'discovery', status: 'pending', reply: 'A discovery comment.' });
    w.store.saveQueue(q);
    w.store.addDecision({ id: 'q3', decision: 'reject' });
    const queueBefore = readFileSync(join(w.dir, 'queue.json'), 'utf8');
    const stateBefore = readFileSync(join(w.dir, 'state.json'), 'utf8');
    const fresh = () => fakeModel((ids) => ({ drafts: ids.map((id) => ({ id, action: 'reply', lang: 'en', reply: `New draft for ${id}.` })) }));

    const dryModel = fresh();
    const dry = await runScan({ client: w.client, store: w.store, username: ME, runModel: dryModel, dryRun: true, redraft: true });
    assert.deepEqual(dataOf(dryModel.prompts[0]).comments.map((c) => c.id), ['q1'], 'edited, decided and discovery items are never redrafted');
    assert.deepEqual(dry.added.map((a) => [a.id, a.reply, a.previousDraft]), [['q1', 'New draft for q1.', 'Old draft for q1.']]);
    assert.match(summaryLine(dry.summary), /redraft: 1 pending draft\(s\) redrafted, 0 kept as they were/);
    assert.equal(readFileSync(join(w.dir, 'queue.json'), 'utf8'), queueBefore, 'a dry run leaves the queue alone');
    assert.equal(readFileSync(join(w.dir, 'state.json'), 'utf8'), stateBefore);
    assert.match(readFileSync(dry.summary.dryFile, 'utf8'), /New draft for q1\./);

    const none = fresh();
    await runScan({ client: w.client, store: w.store, username: ME, runModel: none, dryRun: true, redraft: new Set(['q2', 'q3']) });
    assert.equal(none.prompts.length, 0, 'named ids that are not redraftable are skipped');
    const flagged = await runScan({ client: w.client, store: w.store, username: ME, runModel: fakeModel((ids) => ({ drafts: ids.map((id) => ({ id, action: 'flag', reason: 'spam: x' })) })), dryRun: true, redraft: true });
    assert.deepEqual([flagged.summary.redrafted, flagged.summary.redraftKept, flagged.added.length], [0, 1, 0], 'a flag on redraft keeps the draft');

    w.comments[1].push(comment('user9', 'A new question: does it work on Node 20?', [], { id: 'q4', at: '2026-11-29T00:00:00Z' }));
    const first = await runScan({ client: w.client, store: w.store, username: ME, runModel: fresh(), redraft: true, maxDrafts: 1 });
    assert.deepEqual([first.summary.drafted, first.summary.redrafted, first.summary.deferred], [1, 0, 1], 'new comments come first in the budget');
    const live = await runScan({ client: w.client, store: w.store, username: ME, runModel: fresh(), redraft: new Set(['q1', 'q2', 'q3']) });
    assert.equal(live.summary.redrafted, 1, 'only q1 of the named ids is redraftable');
    const by = Object.fromEntries(w.store.loadQueue().items.map((x) => [x.id, x]));
    assert.deepEqual([by.q1.reply, by.q1.previousDraft, by.q1.status], ['New draft for q1.', 'Old draft for q1.', 'pending']);
    assert.equal(by.q2.reply, 'Old draft for q2.');
    assert.equal(by.q3.reply, 'Old draft for q3.');
    assert.equal(by.q4.reply, 'New draft for q4.');
    assert.equal(by.a9.reply, 'A discovery comment.');
  } finally {
    w.done();
  }
});

test('status lines: the last draft run and the last discovery run each get their own summary', () => {
  const draft = { at: '2026-11-29T07:54:50Z', mode: 'draft', articles: 75, scanned: 25, comments: 37, seenBefore: 37, own: 0, answered: 0, deleted: 0, newComments: 0, drafted: 0, flagged: 0, failed: 0, deferred: 0, pending: 39, limit: null };
  const disc = { at: '2026-11-29T10:30:03Z', mode: 'discover', sources: { unique: 382, tags: 13, queries: 6 }, candidates: 328, examined: 3, comments: 3, reactions: 3, follows: 1, skipped: 0, invalid: 0, alreadyInThread: 0, sameAuthor: 0, capped: 325, pending: 46, limit: null };
  const lines = lastRunLines([draft, disc]);
  assert.match(lines[0], /^last draft run: dev\.to \(draft\): 75 article\(s\), 25 with comments, 37 comment\(s\)/);
  assert.match(lines[1], /^last discovery run: dev\.to discovery \(discover\): 382 unique post\(s\)/);
  assert.ok(!lines.join('\n').includes('undefined'));
  assert.deepEqual(lastRunLines([]), ['last draft run: none', 'last discovery run: none']);
  assert.equal(pendingText({ pending: 39, pendingReplies: 34 }), '39 pending review (34 reply draft(s), 5 from discovery)');
  assert.equal(pendingText({ pending: 3, pendingReplies: 3 }), '3 pending review');
  assert.equal(pendingText({ pending: 3 }), '3 pending review', 'older runs without the split');
});

test('store: markSeen keeps the first outcome; enqueue is one item per comment', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devto-store-'));
  try {
    const store = openStore(dir);
    const state = store.loadState();
    state.failures.x = 2;
    markSeen(state, [{ id: 'x', articleId: 1 }], 'drafted', 'T1');
    markSeen(state, [{ id: 'x', articleId: 1 }], 'own', 'T2');
    assert.deepEqual(state.seen.x, { article: 1, outcome: 'drafted', at: 'T1' });
    assert.equal(state.failures.x, undefined);
    store.saveState(state);
    assert.deepEqual(store.loadState().seen.x.outcome, 'drafted');
    const q = store.loadQueue();
    assert.equal(enqueue(q, { id: 'x', commentId: 'x' }), true);
    assert.equal(enqueue(q, { id: 'x2', commentId: 'x' }), false);
    store.addDecision({ id: 'x', decision: 'approve' });
    store.addDecision({ id: 'x', decision: 'reject' });
    assert.deepEqual(store.decisions().map((d) => d.decision), ['approve', 'reject']);
    assert.equal(statSync(join(dir, 'decisions.jsonl')).mode & 0o777, 0o600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
