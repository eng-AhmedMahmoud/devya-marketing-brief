// The channel's playlist rules and covers: no frontend topics, English
// playlist titles and descriptions, a cover spec per playlist, and every cover
// drawn at 1280x720 through the brand check.
//   node --test social/youtube/covers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadRegistry, episodeProblems, playlistProblems, youtubeProblems, FRONTEND_TOPIC, frontendHit } from './youtube.mjs';
import { renderCover, coverHtml, COVER_DIR } from './covers.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const reg = loadRegistry();
const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

test('every playlist passes the playlist rules', () => {
  assert.deepEqual(playlistProblems(reg), []);
  assert.ok(Object.keys(reg.playlists).length >= 5);
});

test('frontend topics are caught; infrastructure and product topics are not', () => {
  for (const s of ['Frontend Mastery · Module 05: React, Deeply', 'front-end interview', 'شرح React', 'Tailwind in 60 seconds', 'CSS grid', 'فرونت اند من الصفر', 'Vue.js basics', 'UI/UX'])
    assert.ok(FRONTEND_TOPIC.test(s), s);
  for (const s of ['Ship It Yourself: VPS, Docker and HTTPS', 'Claude Code: Real Workflows', 'Retail Tech: POS, Inventory and Loyalty', 'reactions', 'system design بالعربي', 'Caddy · HTTPS :443'])
    assert.ok(!FRONTEND_TOPIC.test(s), s);
  assert.equal(frontendHit(['Docker', ['nested', 'React hooks']], null), 'React');
});

test('an episode with a frontend topic fails', () => {
  const ep = structuredClone(reg.episodes.find((e) => e.kind === 'long'));
  assert.ok(!episodeProblems(ep, reg).some((m) => /frontend/.test(m)));
  ep.tags = [...ep.tags.slice(0, -1), 'React'];
  assert.ok(episodeProblems(ep, reg).some((m) => /frontend topic \("React"\)/.test(m)));
});

test('a playlist must be English, non-frontend, with an id, a lead and a cover', () => {
  const r = structuredClone(reg);
  const key = Object.keys(r.playlists)[0];
  r.playlists[key].title = 'Claude Code بالعربي';
  assert.ok(playlistProblems(r).some((p) => /English/.test(p.msg)));
  r.playlists[key].title = 'Frontend Mastery · Module 11: Interview Preparation';
  assert.ok(playlistProblems(r).some((p) => /frontend topic/.test(p.msg)));
  r.playlists[key] = { title: 'A list', description: 'Videos.' };
  const msgs = playlistProblems(r).filter((p) => p.slug === key).map((p) => p.msg).join('\n');
  assert.match(msgs, /youtube\.id/);
  assert.match(msgs, /lead/);
  assert.match(msgs, /cover needs/);
  assert.ok(youtubeProblems(r).some((p) => p.where === `playlist ${key}`), 'validate.mjs sees playlist problems');
});

test('a Short cannot carry a playlist cover', () => {
  const r = structuredClone(reg);
  const short = r.episodes.find((e) => e.kind === 'short' && e.youtube?.id);
  r.playlists[short.playlist].lead = short.youtube.id;
  assert.ok(playlistProblems(r).some((p) => /is a Short/.test(p.msg)));
});

test('every cover is committed at 1280x720', () => {
  for (const key of Object.keys(reg.playlists)) {
    const f = join(COVER_DIR, `${key}.png`);
    assert.ok(existsSync(f), `${key}: run node covers.mjs`);
    assert.deepEqual(pngSize(readFileSync(f)), [1280, 720], key);
  }
});

test('every cover renders through the brand check', async () => {
  const { chromium } = createRequire(join(HERE, '..', 'render', 'package.json'))('playwright-core');
  const dir = mkdtempSync(join(tmpdir(), 'devya-covers-'));
  const browser = await chromium.launch();
  try {
    for (const [key, pl] of Object.entries(reg.playlists)) {
      assert.match(coverHtml(pl.cover), /data-logo/);
      const file = await renderCover(browser, key, pl.cover, dir);
      assert.deepEqual(pngSize(readFileSync(file)), [1280, 720], key);
    }
    const bad = { ...Object.values(reg.playlists)[0].cover, title: 'A headline far too long\nfor two lines on\none cover' };
    await assert.rejects(renderCover(browser, 'bad', bad, dir), /headline wraps|safe area|overflows/);
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
