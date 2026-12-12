// Headless screenshots of each avatar in the demo, saved to docs/phase1/.
//
//   node demo/screenshots.mjs            starts Vite on a free port itself
//   DEMO_URL=http://localhost:5173 node demo/screenshots.mjs
//
// Needs out/ from `npm run build` and Playwright's Chromium.

import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'docs', 'phase1');
const report = JSON.parse(readFileSync(join(ROOT, 'out', 'report.json'), 'utf8'));
const lods = (process.env.LODS ?? 'mid').split(',');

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
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  mkdirSync(SHOTS, { recursive: true });
  for (const a of report.avatars) {
    for (const lod of lods) {
      for (const [suffix, query] of [['', ''], ['-face', '&view=face&AK_44_MouthSmileLeft=1&AK_45_MouthSmileRight=1&AK_25_JawOpen=0.12&AK_03_BrowInnerUp=0.5'], ['-back', '&view=back']]) {
        await page.goto(`${base}?shot&avatar=${a.name}&lod=${lod}${query}`);
        await page.waitForFunction((n) => document.body.dataset.ready === n, a.name, { timeout: 60_000 });
        await page.waitForTimeout(300);
        const file = join(SHOTS, `${a.name}.${lod}${suffix}.jpg`);
        await page.screenshot({ path: file, type: 'jpeg', quality: 80 });
        console.log(`${file.slice(ROOT.length + 1)}  ${(statSync(file).size / 1024).toFixed(0)} KB`);
      }
    }
  }
} finally {
  await browser.close();
  await server?.close();
}
