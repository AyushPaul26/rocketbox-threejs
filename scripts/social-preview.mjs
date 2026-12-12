#!/usr/bin/env node
// Render the repository's social preview image (1280 x 640 PNG) from the
// avatar thumbnails in out/thumbs/ (written by `npm run build`).
//
//   node scripts/social-preview.mjs     writes docs/social/social-preview.png
//
// Headless Chromium (Playwright) renders a small HTML page; nothing opens on
// screen. Upload the result under Settings > General > Social preview.

import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = join(ROOT, 'docs', 'social', 'social-preview.png');
const AVATARS = [
  'Female_Adult_01',
  'Business_Male_04',
  'Medical_Female_01',
  'Fire_Male_01',
  'Pilot_Female_01',
  'Construction_Male_01',
  'Chef_Female_01',
  'Police_Male_01',
];

const thumb = (id) => `data:image/webp;base64,${readFileSync(join(ROOT, 'out', 'thumbs', `${id}.webp`)).toString('base64')}`;

const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: 1280px; height: 640px; overflow: hidden; }
  body {
    background: radial-gradient(ellipse 900px 360px at 50% 100%, #222a33 0%, #0f1216 70%);
    color: #e8edf2;
    font-family: -apple-system, system-ui, "Helvetica Neue", sans-serif;
    position: relative;
  }
  .text { position: absolute; left: 80px; top: 70px; right: 80px; }
  .mark { display: inline-flex; width: 56px; height: 56px; padding: 9px; border-radius: 15px; background: #f3b04a; vertical-align: middle; margin-right: 22px; }
  .mark svg { width: 100%; height: 100%; fill: #1b1305; }
  h1 { display: inline-block; vertical-align: middle; font-size: 64px; font-weight: 750; letter-spacing: -0.025em; }
  p { margin-top: 22px; font-size: 30px; line-height: 1.35; color: #a7b1bc; }
  p b { color: #e8edf2; font-weight: 600; }
  .row { position: absolute; left: 0; right: 0; bottom: 34px; height: 260px; }
  .row img { position: absolute; bottom: 0; width: 288px; height: 162px; object-fit: cover; transform-origin: 50% 100%; transform: scale(1.6); }
  .floor { position: absolute; left: 60px; right: 60px; bottom: 33px; height: 1px; background: linear-gradient(90deg, transparent, #323b46 15%, #323b46 85%, transparent); }
  .foot { position: absolute; right: 80px; bottom: 10px; font-size: 15px; color: #7d8894; }
</style></head><body>
  <div class="text">
    <span class="mark"><svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="3.2"/><path d="M5 21c0-4.4 3.1-8 7-8s7 3.6 7 8z"/></svg></span><h1>rocketbox-threejs</h1>
    <p>The <b>115 Microsoft Rocketbox avatars</b> as optimised glTF for three.js,<br>with ARKit and viseme face shapes and a small loader.</p>
  </div>
  <div class="floor"></div>
  <div class="row">${AVATARS.map((id, i) => `<img src="${thumb(id)}" alt="" style="left:${640 + (i - 3.5) * 150 - 144}px">`).join('')}</div>
  <div class="foot">Avatars: Microsoft Rocketbox, MIT License. Not affiliated with Microsoft.</div>
</body></html>`;

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  mkdirSync(dirname(OUT_FILE), { recursive: true });
  await page.screenshot({ path: OUT_FILE, type: 'png' });
} finally {
  await browser.close();
}
const bytes = statSync(OUT_FILE).size;
console.log(`wrote ${OUT_FILE} (${(bytes / 1024).toFixed(0)} KB)`);
if (bytes > 1024 * 1024) throw new Error('over 1 MB: GitHub refuses social previews above 1 MB');
