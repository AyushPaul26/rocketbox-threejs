// Headless check of a failed load of the viewer script (a network blip, or a
// tab kept open across a deploy, after which the hashed file is gone):
//
// - the script answers 404 once: the first avatar shows the error, the next
//   avatar click asks for the script again and the viewer opens;
// - it answers 404 twice: the second error offers "Reload the page", with
//   focus on the button, and the button reloads.
//
// At a phone, a phone on its side, a tablet and a desktop size.
//
//   node demo/viewer-retry-test.mjs            starts Vite on a free port itself
//   DEMO_URL=http://localhost:5173/ node demo/viewer-retry-test.mjs
//   CHROMIUM_PATH=…                            another Chromium than Playwright's own
//
// Exits 1 when a check fails. Needs out/ from `npm run build`.

/* global document, window */

import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const ROOT = resolve(import.meta.dirname, '..');
const SIZES = [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];
// The viewer script: /viewer.js from Vite's server, assets/viewer-<hash>.js in a build.
const VIEWER_SCRIPT = /\/viewer(-[\w-]+)?\.js(\?.*)?$/;

let server = null;
let base = process.env.DEMO_URL;
if (!base) {
  const { createServer } = await import('vite');
  server = await createServer({ configFile: join(ROOT, 'demo', 'vite.config.js'), server: { port: 0 }, logLevel: 'warn' });
  await server.listen();
  base = server.resolvedUrls.local[0];
}

const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});

let failed = false;
function check(size, what, ok, detail) {
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${size.width}x${size.height} ${what}${ok ? '' : `: ${JSON.stringify(detail)}`}`);
}

// A page whose first `failures` requests for the viewer script answer 404.
async function open(size, failures) {
  const context = await browser.newContext({ viewport: size, hasTouch: size.width < 900, isMobile: size.width < 900 });
  const page = await context.newPage();
  const seen = { requests: 0 };
  await page.route(VIEWER_SCRIPT, (route) => {
    seen.requests += 1;
    return seen.requests <= failures ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }) : route.continue();
  });
  await page.goto(base);
  await page.waitForFunction(() => document.body.dataset.app === 'ready');
  const ids = await page.evaluate(() => [...document.querySelectorAll('#grid a.avatar-card')].slice(0, 2).map((a) => a.dataset.id));
  const click = (id) => page.locator(`#grid a.avatar-card[data-id="${id}"]`).click();
  const error = async () => {
    await page.waitForFunction(() => !document.getElementById('error').hidden, null, { timeout: 15_000 }).catch(() => {});
    return page.evaluate(() => {
      const box = document.getElementById('error');
      const button = box.querySelector('button');
      const at = button?.getBoundingClientRect();
      return {
        shown: !box.hidden,
        text: box.textContent,
        button: button?.textContent ?? null,
        buttonInView: !!at && at.top >= 0 && at.bottom <= window.innerHeight && at.left >= 0 && at.right <= window.innerWidth,
        focus: document.activeElement === button ? 'reload' : document.activeElement?.id,
      };
    });
  };
  const backToGallery = async () => {
    await page.goBack();
    await page.waitForFunction(() => document.body.dataset.view === 'gallery');
  };
  const loaded = (id) =>
    page
      .waitForFunction((n) => document.body.dataset.ready === n, id, { timeout: 30_000 })
      .then(() => true, () => false);
  return { context, page, seen, ids, click, error, backToGallery, loaded };
}

async function failsOnce(size) {
  const { context, page, seen, ids, click, error, backToGallery, loaded } = await open(size, 1);
  await click(ids[0]);
  let e = await error();
  check(size, 'a failed load of the viewer script shows the error', e.shown && e.text.startsWith('Could not open the viewer'), e);
  check(size, 'the first failure does not ask for a reload', e.button === null, e);
  await backToGallery();
  let focus = await page.evaluate(() => document.activeElement?.dataset?.id);
  check(size, 'back from the failed viewer lands on the card', focus === ids[0], { focus });
  await click(ids[1]);
  const ok = await loaded(ids[1]);
  e = await page.evaluate(() => ({ shown: !document.getElementById('error').hidden, focus: document.activeElement?.id }));
  check(size, 'the next avatar click asks for the script again', seen.requests === 2, seen);
  check(size, 'and the viewer opens, without the error', ok && !e.shown, { ok, ...e });
  check(size, 'with focus on the avatar name', e.focus === 'viewer-title', e);
  await backToGallery();
  focus = await page.evaluate(() => document.activeElement?.dataset?.id);
  check(size, 'back from the viewer lands on the card', focus === ids[1], { focus });
  await context.close();
}

async function failsTwice(size) {
  const { context, page, seen, ids, click, error, backToGallery, loaded } = await open(size, 2);
  await click(ids[0]);
  let e = await error();
  check(size, 'first of two failures: the error, no reload yet, focus on the avatar name', e.shown && e.button === null && e.focus === 'viewer-title', e);
  await backToGallery();
  await click(ids[1]);
  await page.waitForFunction(() => document.querySelector('#error button'), null, { timeout: 15_000 }).catch(() => {});
  e = await error();
  check(size, 'second failure: the script was asked for again', seen.requests === 2, seen);
  check(size, 'second failure: the error offers "Reload the page"', e.shown && e.button === 'Reload the page', e);
  check(size, 'the reload button is on screen and has focus', e.buttonInView && e.focus === 'reload', e);
  if (e.button) {
    await Promise.all([page.waitForEvent('load'), page.locator('#error button').click()]);
    const ok = await loaded(ids[1]);
    const shown = await page.evaluate(() => !document.getElementById('error').hidden);
    check(size, 'the button reloads the page, which opens the avatar', ok && !shown, { ok, shown, requests: seen.requests });
  }
  await context.close();
}

try {
  for (const size of SIZES) {
    await failsOnce(size);
    await failsTwice(size);
  }
} finally {
  await browser.close();
  await server?.close();
}
console.log(failed ? 'VIEWER RETRY CHECK FAILED' : 'Viewer retry check passed');
process.exit(failed ? 1 : 0);
