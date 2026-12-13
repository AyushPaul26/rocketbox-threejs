// Headless leak check for the viewer: switch avatars and levels 10 times
// (plus a burst of superseded loads) and check that three.js's
// renderer.info.memory and the live WebGL textures and buffers come back to
// where they were.
//
//   node demo/leak-test.mjs            starts Vite on a free port itself
//   DEMO_URL=http://localhost:5173/ node demo/leak-test.mjs
//   node demo/leak-test.mjs --fixture  the built demo (dist/) with the fixture avatars
//
// Exits 1 when something grew. Needs out/ from `npm run build`; with
// --fixture, dist/ from `npm run demo:build` instead (demo/test-site.mjs).
// DEMO_GL picks the WebGL backend: the GPU on macOS, SwiftShader elsewhere.

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { browserArgs, serveFixtureSite } from './test-site.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.some((a) => a !== '--fixture')) {
  console.error(`unknown argument ${args.find((a) => a !== '--fixture')}`);
  process.exit(1);
}
const site = args.includes('--fixture') ? await serveFixtureSite() : null;
const report = site ? site.report : JSON.parse(readFileSync(join(ROOT, 'out', 'report.json'), 'utf8'));
const LODS = ['high', 'mid', 'low', 'full'];
const steps = [];
for (const a of report.avatars) for (const lod of LODS) if (a.lods[lod]) steps.push({ id: a.name, lod });
if (steps.length < 2) {
  console.error('Need at least two avatar files in out/ to switch between.');
  process.exit(1);
}
const start = steps.find((s) => s.lod === 'mid') ?? steps[0];

let server = site;
let base = site ? site.url : process.env.DEMO_URL;
if (!base) {
  const { createServer } = await import('vite');
  server = await createServer({ configFile: join(ROOT, 'demo', 'vite.config.js'), server: { port: 0 }, logLevel: 'warn' });
  await server.listen();
  base = server.resolvedUrls.local[0];
}

// Counts live WebGL objects by wrapping create/delete on the context.
function countGl() {
  const live = { textures: 0, buffers: 0, createdTextures: 0, deletedTextures: 0 };
  window.__gl = live;
  for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    const wrap = (name, fn) => {
      const orig = proto[name];
      proto[name] = function (...args) {
        const result = orig.apply(this, args);
        fn(args, result);
        return result;
      };
    };
    wrap('createTexture', () => { live.textures += 1; live.createdTextures += 1; });
    wrap('deleteTexture', ([t]) => { if (t) { live.textures -= 1; live.deletedTextures += 1; } });
    wrap('createBuffer', () => { live.buffers += 1; });
    wrap('deleteBuffer', ([b]) => { if (b) live.buffers -= 1; });
  }
}

const browser = await chromium.launch({
  headless: true,
  args: browserArgs(),
});
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (e) => {
    console.error('page error:', e.message);
    failed = true;
  });
  await page.addInitScript(countGl);

  const open = async ({ id, lod }) => {
    await page.evaluate((href) => {
      history.pushState(null, '', href);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `?avatar=${id}&lod=${lod}`);
    await page.waitForFunction((n) => document.body.dataset.ready === n, id, { timeout: 60_000 });
    await page.waitForTimeout(150);
  };
  const sample = () =>
    page.evaluate(() => ({ ...window.rocketboxDemo.memory(), glTextures: window.__gl.textures, glBuffers: window.__gl.buffers }));

  await page.goto(`${base}?avatar=${start.id}&lod=${start.lod}`);
  await page.waitForFunction((n) => document.body.dataset.ready === n, start.id, { timeout: 60_000 });
  await page.waitForTimeout(300);
  const before = await sample();
  console.log('start ', start.id, start.lod, JSON.stringify(before));

  // 10 switches over every avatar and level.
  let i = steps.indexOf(start);
  for (let n = 1; n <= 10; n += 1) {
    i = (i + 1) % steps.length;
    if (steps[i].id === start.id && steps[i].lod === start.lod) i = (i + 1) % steps.length;
    await open(steps[i]);
    console.log(`switch ${String(n).padStart(2)}`, steps[i].id, steps[i].lod, JSON.stringify(await sample()));
  }

  // A burst: three loads in a row without waiting; the first two are superseded.
  await page.evaluate((list) => {
    for (const href of list) {
      history.pushState(null, '', href);
      dispatchEvent(new PopStateEvent('popstate'));
    }
  }, steps.slice(0, 3).map((s) => `?avatar=${s.id}&lod=${s.lod}`));
  await page.waitForTimeout(4000);

  await open(start);
  await page.waitForTimeout(300);
  const after = await sample();
  console.log('back  ', start.id, start.lod, JSON.stringify(after));

  for (const key of ['geometries', 'textures', 'glTextures', 'glBuffers']) {
    const grew = after[key] - before[key];
    console.log(`${key.padEnd(11)} ${before[key]} -> ${after[key]}${grew > 0 ? `  GREW by ${grew}` : '  ok'}`);
    if (grew > 0) failed = true;
  }
  const gl = await page.evaluate(() => window.__gl);
  console.log(`WebGL textures created ${gl.createdTextures}, deleted ${gl.deletedTextures}`);
} finally {
  await browser.close();
  await server?.close();
}
console.log(failed ? 'LEAK CHECK FAILED' : 'Leak check passed');
process.exit(failed ? 1 : 0);
