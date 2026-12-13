// Headless check of the page's layout at phone, tablet and desktop sizes,
// with screenshots on request.
//
//   node screenshots.mjs                 checks only; exits 1 when one fails
//   node screenshots.mjs --out shots     also writes shots/<width>x<height>.jpg
//   node screenshots.mjs --readme        also rewrites screenshot.jpg (1440 × 900)
//   node screenshots.mjs --base https://ch-bas.github.io/rocketbox-threejs/
//                                        the avatars of the project's site (no out/ needed)
//   EXAMPLE_URL=http://localhost:5173/ node screenshots.mjs
//   CHROMIUM=/path/to/chrome-headless-shell node screenshots.mjs
//
// Starts this folder's Vite server on a free port unless EXAMPLE_URL is set.
// Needs the avatars (out/, see the README, or --base), `npm install` in this
// folder, and Playwright's Chromium, which the repository root installs.

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const here = import.meta.dirname;

// Up to 999 px the page is one column; then table | viewer over panel; from
// 1280 px table | viewer | panel. 601, 999, 1000 and 1280 are the first or
// last width of a layout.
const SIZES = [
  { width: 390, height: 844 },
  { width: 601, height: 900 },
  { width: 768, height: 1024 },
  { width: 900, height: 1024 },
  { width: 999, height: 800 },
  { width: 1000, height: 800 },
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
];
const ONE_COLUMN_MAX = 999;
// Up to 600 px the table is wider than the screen and scrolls sideways in its
// own box; above, every column must be in view.
const TABLE_SCROLLS_MAX = 600;
// A search that brings up the longest names ("Construction Female 01"), so the widest table.
const WIDEST_ROWS = 'Construction';

/**
 * What is wrong with the measured layout, as a list of sentences (empty when
 * nothing is). `m` is what measure() returns in the page.
 */
function layoutProblems(m) {
  const problems = [];
  if (m.canvas.width < 1 || m.canvas.height < 1) problems.push(`the canvas is ${m.canvas.width} × ${m.canvas.height} px`);
  if (m.stage.width !== m.canvas.width) problems.push(`the stage is ${m.stage.width} px wide, its canvas ${m.canvas.width} px`);
  if (m.viewport <= ONE_COLUMN_MAX && m.stage.width < m.content - 2) {
    problems.push(`the stage is ${m.stage.width} px wide; the column is ${m.content} px`);
  }
  if (m.scrollWidth > m.viewport) problems.push(`the page scrolls sideways: ${m.scrollWidth} px in a ${m.viewport} px window`);
  if (m.viewport > TABLE_SCROLLS_MAX) {
    if (m.table.scrollWidth > m.table.clientWidth) {
      problems.push(`the table is ${m.table.scrollWidth} px wide in a ${m.table.clientWidth} px box`);
    }
    if (m.lastHeader.right > m.table.right + 0.5) problems.push(`the "${m.lastHeader.text}" column is cut off`);
  }
  return problems;
}

/** Runs in the page. */
function measure() {
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { width: Math.round(r.width), height: Math.round(r.height), right: r.right };
  };
  const layout = document.querySelector('.layout');
  const style = getComputedStyle(layout);
  const scroller = document.querySelector('.table-pane table').parentElement;
  const headers = document.querySelectorAll('.table-pane th');
  const last = headers[headers.length - 1];
  return {
    viewport: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    // the width a child of .layout can have
    content: Math.round(layout.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
    stage: box(document.querySelector('.stage')),
    canvas: box(document.querySelector('.stage-canvas')),
    table: { scrollWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth, right: scroller.getBoundingClientRect().right },
    lastHeader: { text: last.textContent.replace(/[↑↓]/g, '').trim(), right: last.getBoundingClientRect().right },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const outAt = args.indexOf('--out');
  const outDir = outAt >= 0 ? resolve(args[outAt + 1] ?? 'shots') : null;
  const readme = args.includes('--readme');
  const baseAt = args.indexOf('--base');
  const query = baseAt >= 0 ? `?base=${encodeURIComponent(args[baseAt + 1])}` : '';

  let server = null;
  let url = process.env.EXAMPLE_URL;
  if (!url) {
    server = await createServer({ root: here, configFile: join(here, 'vite.config.js'), server: { port: 0 }, logLevel: 'warn' });
    await server.listen();
    url = server.resolvedUrls.local[0];
  }

  const browser = await chromium.launch({
    headless: true,
    // CHROMIUM=<path> runs another build than the one this Playwright expects.
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  let failed = false;
  try {
    if (outDir) mkdirSync(outDir, { recursive: true });
    for (const size of SIZES) {
      const page = await browser.newPage({ viewport: size });
      page.on('pageerror', (e) => console.error('page error:', e.message));
      await page.goto(url + query);
      // the table has its rows, and the first avatar has loaded
      await page.waitForSelector('.table-pane tbody tr[data-id]', { timeout: 60_000 });
      await page.waitForTimeout(500);
      await page.waitForFunction(() => !document.querySelector('.loading'), null, { timeout: 60_000 });
      await page.waitForTimeout(500);

      const name = `${size.width}x${size.height}`;
      const check = async (label) => {
        const m = await page.evaluate(measure);
        const problems = layoutProblems(m);
        console.log(`${name}${label}: stage ${m.stage.width} × ${m.stage.height} px, table ${m.table.scrollWidth} px in ${m.table.clientWidth} px, page ${m.scrollWidth} px wide`);
        for (const p of problems) console.error(`  FAIL ${p}`);
        failed ||= problems.length > 0;
      };
      await check('');
      if (outDir) await page.screenshot({ path: join(outDir, `${name}.jpg`), type: 'jpeg', quality: 85 });
      if (readme && size.width === 1440) await page.screenshot({ path: join(here, 'screenshot.jpg'), type: 'jpeg', quality: 85 });

      await page.fill('.table-pane input[type=search]', WIDEST_ROWS);
      await page.waitForFunction((q) => document.querySelector('.table-pane tbody tr[data-id]')?.dataset.id.startsWith(q), WIDEST_ROWS);
      await check(`, "${WIDEST_ROWS}"`);
      await page.close();
    }
  } finally {
    await browser.close();
    await server?.close();
  }
  if (failed) process.exitCode = 1;
}

await main();
