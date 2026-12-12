// Headless screenshots of the showcase (gallery and viewer, desktop and
// phone), saved to docs/demo/ as JPEG.
//
//   node demo/showcase-screenshots.mjs            starts Vite on a free port itself
//   DEMO_URL=http://localhost:5173/ node demo/showcase-screenshots.mjs
//   AVATAR=Business_Female_01 node demo/showcase-screenshots.mjs
//
// Needs out/ from `npm run build` and Playwright's Chromium.

import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS_DIR ?? join(ROOT, 'docs', 'demo');
const report = JSON.parse(readFileSync(join(ROOT, 'out', 'report.json'), 'utf8'));
const avatar = process.env.AVATAR ?? report.avatars.find((a) => a.name === 'Business_Female_01')?.name ?? report.avatars[0].name;
const FACE = 'AK_44_MouthSmileLeft=0.7&AK_45_MouthSmileRight=0.7&AK_03_BrowInnerUp=0.3';

const DEVICES = [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
];

let server = null;
let base = process.env.DEMO_URL;
if (!base) {
  server = await createServer({ configFile: join(ROOT, 'demo', 'vite.config.js'), server: { port: 0 }, logLevel: 'warn' });
  await server.listen();
  base = server.resolvedUrls.local[0];
}

const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
mkdirSync(SHOTS, { recursive: true });

async function save(page, file) {
  const path = join(SHOTS, file);
  for (const quality of [82, 74, 66, 58]) {
    await page.screenshot({ path, type: 'jpeg', quality });
    if (statSync(path).size < 300 * 1024) break;
  }
  console.log(`docs/demo/${file}  ${(statSync(path).size / 1024).toFixed(0)} KB`);
}

try {
  for (const { name, ...options } of DEVICES) {
    const page = await browser.newPage({ ...options, reducedMotion: 'reduce' });
    page.on('pageerror', (e) => console.error('page error:', e.message));

    await page.goto(base);
    await page.waitForFunction(() => document.body.dataset.app === 'ready');
    // Wait for the thumbnails in view.
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.thumb img')]
        .filter((img) => img.getBoundingClientRect().top < innerHeight)
        .every((img) => img.complete),
    );
    await page.waitForTimeout(300);
    await save(page, `gallery-${name}.jpg`);

    await page.goto(`${base}?shot&avatar=${avatar}&${FACE}`);
    await page.waitForFunction((n) => document.body.dataset.ready === n, avatar, { timeout: 60_000 });
    await page.waitForTimeout(500);
    await save(page, `viewer-${name}.jpg`);

    if (name === 'phone') {
      // The controls below the 3D view.
      await page.evaluate(() => document.querySelector('.panel').scrollIntoView());
      await page.waitForTimeout(200);
      await save(page, `viewer-${name}-controls.jpg`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  await server?.close();
}
