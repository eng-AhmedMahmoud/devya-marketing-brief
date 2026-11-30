// Playlist covers for Devya's YouTube channel (@DevyaSolutions).
//
// YouTube draws a playlist's cover from one of its videos' thumbnails, so a
// cover is a 1280x720 thumbnail set on the playlist's lead video
// (playlists.<key>.lead in episodes.json, the video Studio lists first).
// Every cover uses the same template, in English: the official wordmark, a
// "Playlist" mark, a kicker, the playlist's name as a two-line headline, one
// line about the lead video (so the picture suits that video too) and a glyph
// drawn like the episode thumbnails (slides.mjs glyphHtml). Black and silver
// only; the brand check runs on every render and a cover that fails it is not
// written.
//
//   node covers.mjs            render every playlist's cover to out/playlists/<key>.png
//   node covers.mjs <key>...   render only these
//   node covers.mjs --check    the spec checks only (also run by validate.mjs)
//
// Setting a cover in Studio: open the lead video, Thumbnail → Upload file →
// out/playlists/<key>.png, Save; keep that video first in the playlist (or use
// "Set as playlist thumbnail" on it). A playlist whose lead video is replaced
// needs its cover set on the new lead.

import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { CSS_VARS, logoImg, offBrandColours } from '../render/brand.mjs';
import { brandProblems } from '../render/brand-check.mjs';
import { esc, rich } from '../render/render.mjs';
import { BASE_CSS, glyphHtml, LOGO } from './slides.mjs';
import { loadRegistry, playlistProblems, YT_DIR } from './youtube.mjs';

export const COVER_SIZE = [1280, 720];
export const COVER_DIR = join(YT_DIR, 'out', 'playlists');

// The cover page for one playlist's cover spec.
export function coverHtml(c) {
  return `<!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><style>:root{${CSS_VARS}}${BASE_CSS}
header{top:44px;left:56px}
.mark{position:absolute;top:38px;right:56px;display:flex;align-items:center;gap:14px;font:700 22px/1 Sora,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:var(--silver-dim)}
.mark i{position:relative;width:30px;height:22px;display:block}
.mark i b{position:absolute;left:0;height:3px;border-radius:2px;background:var(--silver-dim)}
.mark i b:nth-child(1){top:0;width:30px}.mark i b:nth-child(2){top:9px;width:30px}.mark i b:nth-child(3){top:18px;width:14px}
.mark i s{position:absolute;right:0;top:12px;width:0;height:0;border-top:6px solid transparent;border-bottom:6px solid transparent;border-left:10px solid var(--silver-dim)}
.cv{position:absolute;inset:0;display:grid;grid-template-columns:1.3fr .7fr;align-items:center;padding:118px 56px 70px;gap:36px}
.cv .left{display:flex;flex-direction:column}
.cv .pill{font:600 26px/1.2 Sora,sans-serif;padding:9px 22px;margin-bottom:28px}
.cv h1{font:800 ${c.size || 96}px/1.04 Sora,sans-serif;letter-spacing:-.025em;color:var(--fg)}
.cv h1 em{background:none}
.cv .rule{width:88px;height:4px;border-radius:2px;background:var(--silver);margin:30px 0 24px}
.cv .sub{font:500 ${c.subSize || 36}px/1.28 Sora,sans-serif;color:var(--fg2)}
.win{transform:rotate(-2deg)}
pre,.tl{font-size:25px;line-height:1.6;padding:18px 10px}.win .bar{font-size:18px}
.receipt,.stack{background:var(--bg2);border:1px solid var(--line);border-radius:22px;padding:24px 28px;font-family:JBMono,monospace;font-size:26px;line-height:1.7;color:var(--fg2);box-shadow:0 30px 80px rgba(0,0,0,.5);transform:rotate(-2deg)}
.receipt div,.stack div{white-space:pre}
.stack div{border:1px solid var(--line2);border-radius:12px;padding:8px 16px;margin:10px 0;text-align:center;background:var(--card)}
</style></head><body><div class="glow"></div><div class="grid"></div>
<header>${logoImg(LOGO.thumbnail)}</header>
<div class="mark"><i><b></b><b></b><b></b><s></s></i>Playlist</div>
<div class="cv"><div class="left"><div class="pill">${esc(c.kicker)}</div><h1>${String(c.title).split('\n').map(rich).join('<br>')}</h1><div class="rule"></div><p class="sub">${rich(c.sub)}</p></div><div>${glyphHtml(c)}</div></div>
</body></html>`;
}

// Text that runs past its box or off the canvas.
async function fitProblems(page) {
  return page.evaluate(() => {
    const out = [];
    const W = window.innerWidth, H = window.innerHeight;
    for (const e of document.querySelectorAll('.cv h1, .cv .sub, .cv .pill, .mark, .win, .receipt, .stack')) {
      const r = e.getBoundingClientRect();
      if (r.left < 40 || r.right > W - 40 || r.top < 30 || r.bottom > H - 40) out.push(`${e.className || e.tagName} leaves the safe area`);
      if (e.scrollWidth > e.clientWidth + 1) out.push(`${e.className || e.tagName} overflows its box`);
    }
    const h1 = document.querySelector('.cv h1');
    const lines = Math.round(h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight));
    if (lines > 2) out.push(`headline wraps to ${lines} lines; keep it to 2`);
    const sub = document.querySelector('.cv .sub');
    if (Math.round(sub.getBoundingClientRect().height / parseFloat(getComputedStyle(sub).lineHeight)) > 2) out.push('sub line wraps past 2 lines');
    const left = document.querySelector('.cv .left').getBoundingClientRect();
    const glyph = document.querySelector('.cv > div:last-child').getBoundingClientRect();
    if (left.right > glyph.left + 1) out.push('text runs into the glyph');
    return out;
  });
}

export async function renderCover(browser, key, c, dir = COVER_DIR) {
  const doc = coverHtml(c);
  const page = await browser.newPage({ viewport: { width: COVER_SIZE[0], height: COVER_SIZE[1] }, deviceScaleFactor: 1 });
  try {
    await page.setContent(doc, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot();
    const problems = [...offBrandColours(doc).map((x) => `off-brand colour ${x}`), ...await fitProblems(page), ...await brandProblems(page, png)];
    if (problems.length) throw new Error(`cover ${key}: ${problems.join('; ')}`);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${key}.png`);
    writeFileSync(file, png);
    return file;
  } finally {
    await page.close();
  }
}

async function main(argv) {
  const reg = loadRegistry();
  const problems = playlistProblems(reg);
  for (const p of problems) console.error(`${p.where}: ${p.msg}`);
  if (problems.length) process.exit(1);
  if (argv.includes('--check')) { console.log(`${Object.keys(reg.playlists).length} playlists: covers spec ok`); return; }
  const keys = argv.length ? argv : Object.keys(reg.playlists);
  const require = createRequire(join(YT_DIR, '..', 'render', 'package.json'));
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch();
  try {
    for (const key of keys) {
      const pl = reg.playlists[key];
      if (!pl) throw new Error(`no playlist ${key}`);
      const file = await renderCover(browser, key, pl.cover);
      console.log(`${key}: ${file.slice(YT_DIR.length + 1)} (lead ${pl.lead}) brand check passed`);
    }
  } finally {
    await browser.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
