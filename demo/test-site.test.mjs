// node --test 'demo/*.test.mjs'
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { SITE_PATH, browserArgs, canvasVerdict, resolveFile, serveFixtureSite, serveStatic, upperRows } from './test-site.mjs';

const dirs = [];
const closers = [];
after(async () => {
  for (const close of closers) await close();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A folder with `files` (relative path -> text). */
function folder(files) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'demo-site-')));
  dirs.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

async function serve(options) {
  const site = await serveStatic(options);
  closers.push(site.close);
  return site;
}

test('resolveFile finds a file in the first root that has it, and a folder as its index.html', () => {
  const first = folder({ 'report.json': '{"from":"first"}', 'thumbs/A.webp': 'a' });
  const second = folder({ 'report.json': '{"from":"second"}', 'index.html': '<p>site</p>', 'assets/app.js': '1' });
  const roots = [first, second];
  assert.equal(resolveFile(roots, '/site/', '/site/report.json'), join(first, 'report.json'));
  assert.equal(resolveFile(roots, '/site/', '/site/thumbs/A.webp?x=1'), join(first, 'thumbs', 'A.webp'));
  assert.equal(resolveFile(roots, '/site/', '/site/assets/app.js'), join(second, 'assets', 'app.js'));
  assert.equal(resolveFile(roots, '/site/', '/site/'), join(second, 'index.html'));
  assert.equal(resolveFile(roots, '/site/', '/site/?avatar=A&lod=mid'), join(second, 'index.html'));
  assert.equal(resolveFile(roots, '/site/', '/site/thumbs/'), null, 'a folder without index.html');
  assert.equal(resolveFile(roots, '/site/', '/site/gone.glb'), null);
});

test('resolveFile gives nothing outside the prefix or the roots', () => {
  const root = folder({ 'site/index.html': 'x', 'secret.txt': 's' });
  const roots = [join(root, 'site')];
  assert.equal(resolveFile(roots, '/site/', '/index.html'), null, 'outside the prefix');
  assert.equal(resolveFile(roots, '/site/', '/site/../secret.txt'), null);
  assert.equal(resolveFile(roots, '/site/', '/site/%2e%2e/secret.txt'), null);
  assert.equal(resolveFile(roots, '/site/', '/site/..%2fsecret.txt'), null);
  assert.equal(resolveFile(roots, '/site/', '/site/%E0%A4%A'), null, 'a path that does not decode');
  assert.equal(resolveFile(roots, '/site/', '/site/index.html%00.glb'), null);
});

test('serveStatic answers with the file, its type and its size, and 404 for the rest', async () => {
  const fixture = folder({ 'report.json': '{"avatars":[]}', 'A.mid.glb': 'glTF' });
  const dist = folder({ 'index.html': '<p>demo</p>', 'report.json': '{"stale":true}' });
  const site = await serve({ roots: [fixture, dist], prefix: '/demo/' });
  assert.match(site.url, /^http:\/\/127\.0\.0\.1:\d+\/demo\/$/);

  const page = await fetch(site.url);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await page.text(), '<p>demo</p>');

  const report = await fetch(new URL('report.json', site.url));
  assert.deepEqual(await report.json(), { avatars: [] }, 'the first root wins');

  const glb = await fetch(new URL('A.mid.glb', site.url));
  assert.equal(glb.headers.get('content-type'), 'model/gltf-binary');
  assert.equal(glb.headers.get('content-length'), '4');
  await glb.arrayBuffer();

  const head = await fetch(new URL('A.mid.glb', site.url), { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  assert.equal((await fetch(new URL('B.mid.glb', site.url))).status, 404);
  assert.equal((await fetch(new URL('/report.json', site.url))).status, 404, 'outside the prefix');
  assert.equal((await fetch(site.url, { method: 'POST' })).status, 405);
  assert.deepEqual(
    site.requests.map((r) => r.status),
    [200, 200, 200, 200, 404, 404, 405],
  );
});

test('serveStatic refuses a prefix that is not a folder path', () => {
  assert.throws(() => serveStatic({ roots: [], prefix: 'demo/' }), /prefix must start and end with \//);
  assert.throws(() => serveStatic({ roots: [], prefix: '/demo' }), /prefix must start and end with \//);
});

test('serveFixtureSite serves a built site with the fixture in front, and says what is missing', async () => {
  const dist = folder({ 'index.html': '<p>demo</p>' });
  const site = await serveFixtureSite({ dist });
  closers.push(site.close);
  assert.ok(site.url.endsWith(SITE_PATH));
  assert.ok(site.report.avatars.length >= 1);
  const first = site.report.avatars[0];
  const level = Object.values(first.lods)[0];
  const glb = await fetch(new URL(level.file, site.url));
  assert.equal(glb.status, 200);
  assert.equal((await glb.arrayBuffer()).byteLength, level.bytes);
  assert.equal((await fetch(new URL(first.thumbnail, site.url))).headers.get('content-type'), 'image/webp');
  assert.equal((await fetch(new URL('animations/index.json', site.url))).status, 200);
  assert.equal(await (await fetch(site.url)).text(), '<p>demo</p>');

  await assert.rejects(serveFixtureSite({ dist: folder({}) }), /npm run demo:build/);
  await assert.rejects(serveFixtureSite({ dist, fixture: folder({}) }), /the fixture is missing/);
});

test('browserArgs: the GPU on macOS, SwiftShader elsewhere, DEMO_GL over both', () => {
  assert.deepEqual(browserArgs({}, 'darwin'), ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']);
  assert.deepEqual(browserArgs({}, 'linux'), ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']);
  assert.deepEqual(browserArgs({ DEMO_GL: 'swiftshader' }, 'darwin'), browserArgs({}, 'linux'));
  assert.deepEqual(browserArgs({ DEMO_GL: 'vulkan' }, 'linux'), ['--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist']);
  assert.throws(() => browserArgs({ DEMO_GL: 'metal --no-sandbox' }, 'linux'), /DEMO_GL/);
});

/** `n` pixels of one colour. */
const flat = (n, colour) => Array.from({ length: n }, () => colour).flat();

test('canvasVerdict: transparent, flat and nearly flat canvases are empty', () => {
  assert.equal(canvasVerdict([]).empty, true);
  assert.equal(canvasVerdict(flat(1000, [0, 0, 0, 0])).empty, true, 'never drawn on');
  const background = canvasVerdict(flat(1000, [35, 39, 44, 255]));
  assert.deepEqual(background, { pixels: 1000, colours: 1, drawn: 0, opaque: 1, empty: true });
  // five stray pixels on a flat background
  const stray = [...flat(995, [35, 39, 44, 255]), ...Array.from({ length: 5 }, (_, i) => [200, i, 0, 255]).flat()];
  assert.equal(canvasVerdict(stray).empty, true);
  // many pixels drawn, but in two colours only
  assert.equal(canvasVerdict([...flat(600, [35, 39, 44, 255]), ...flat(400, [54, 59, 66, 255])]).empty, true);
});

test('canvasVerdict: a shaded shape on a background is not empty', () => {
  const shape = Array.from({ length: 200 }, (_, i) => [100 + (i % 50), 80 + (i % 40), 60, 255]).flat();
  const verdict = canvasVerdict([...flat(800, [35, 39, 44, 255]), ...shape]);
  assert.equal(verdict.empty, false);
  assert.equal(verdict.pixels, 1000);
  assert.equal(verdict.drawn, 0.2);
  assert.ok(verdict.colours >= 16);
  assert.equal(canvasVerdict([...flat(800, [35, 39, 44, 255]), ...shape], { minDrawn: 0.25 }).empty, true);
});

test('upperRows takes the top of a grid read bottom row first', () => {
  // 2 columns x 5 rows; row r holds the value r, the bottom row first
  const grid = Array.from({ length: 5 }, (_, r) => flat(2, [r, r, r, 255])).flat();
  const top = upperRows(grid, 2, 5, 0.4);
  assert.deepEqual(top, [...flat(2, [3, 3, 3, 255]), ...flat(2, [4, 4, 4, 255])]);
  assert.deepEqual(upperRows(grid, 2, 5, 0), []);
  assert.deepEqual(upperRows(grid, 2, 5, 1), grid);
  assert.throws(() => upperRows(grid, 3, 5, 0.4), RangeError);
});
