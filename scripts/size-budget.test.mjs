// node --test scripts/size-budget.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { BUNDLE, budgetFrom, bundle, compare, exitCode, gzipLimit, markdown, measureDist, problems, sizeOf } from './size-budget.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'size-budget-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('sizeOf gives the raw and the gzip size', () => {
  const text = 'export const a = 1;\n'.repeat(50);
  const size = sizeOf(text);
  assert.equal(size.raw, 1000);
  assert.equal(size.gzip, gzipSync(Buffer.from(text), { level: 9 }).length);
  assert.ok(size.gzip < 100);
});

test('measureDist measures the .js files only, sorted, under dist/, subdirectories included', () => {
  const made = mkdtempSync(path.join(dir, 'dist-'));
  const files = {
    'b.js': 'export const b = 2;\n',
    'a.js': 'export const a = 1;\n',
    'a.d.ts': 'export declare const a = 1;\n',
    'a.js.map': '{}',
    'loaders/gltf.js': 'export const g = 1;\n',
    'loaders/deep/x.js': 'export const x = 1;\n',
    'loaders/deep/x.d.ts': 'export declare const x = 1;\n',
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(made, name)), { recursive: true });
    writeFileSync(path.join(made, name), text);
  }
  const sizes = measureDist(made);
  assert.deepEqual(Object.keys(sizes), ['dist/a.js', 'dist/b.js', 'dist/loaders/deep/x.js', 'dist/loaders/gltf.js']);
  assert.equal(sizes['dist/a.js'].raw, 20);
});

test('the bundle holds only what the import needs, and leaves three out', async () => {
  const lib = mkdtempSync(path.join(dir, 'lib-'));
  writeFileSync(
    path.join(lib, 'index.js'),
    [
      "import { Object3D } from 'three';",
      "import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';",
      "export function loadAvatar() { return [new GLTFLoader(), new Object3D(), 'kept-marker']; }",
      // 200 lines of plain source: nothing is built from a value
      'export function heavy() {',
      '  return [',
      "    'dropped-marker',\n".repeat(200) + '  ];',
      '}',
      '',
    ].join('\n'),
  );
  const one = await bundle(path.join(lib, 'index.js'));
  assert.match(one, /kept-marker/);
  assert.doesNotMatch(one, /dropped-marker/, 'the unused export is shaken out');
  assert.match(one, /from\s*["']three["']/, 'three stays an import');
  assert.match(one, /from\s*["']three\/examples\/jsm\/loaders\/GLTFLoader\.js["']/, 'and so do its subpaths');
  assert.ok(one.length < 400, `${one.length} bytes: three is not bundled`);

  const both = await bundle(path.join(lib, 'index.js'), ['loadAvatar', 'heavy']);
  assert.match(both, /dropped-marker/);
  assert.ok(sizeOf(both).raw > sizeOf(one).raw + 2000);
});

test('budgetFrom records the sizes as measured, with the allowed growth', () => {
  const measured = { 'dist/a.js': { raw: 1000, gzip: 401 } };
  assert.deepEqual(budgetFrom(measured), { allow: { filePercent: 10, fileBytes: 500, bundlePercent: 10 }, sizes: measured });
  assert.deepEqual(budgetFrom(measured, { filePercent: 5, fileBytes: 0, bundlePercent: 5 }).allow.filePercent, 5);
});

test('gzipLimit: a file may grow by 10% or 500 bytes, whichever is more; the bundle by 10%', () => {
  assert.equal(gzipLimit('dist/index.js', 176), 676, 'a small file gets the 500 bytes');
  assert.equal(gzipLimit('dist/animator.js', 3616), 4116);
  assert.equal(gzipLimit('dist/big.js', 20000), 22000, 'a large file gets the 10%');
  assert.equal(gzipLimit(BUNDLE, 2218), 2439, 'the bundle gets 10%, not 500 bytes');
  assert.equal(gzipLimit('dist/a.js', 1000, { filePercent: 1, fileBytes: 20, bundlePercent: 1 }), 1020);
});

const budget = { sizes: { 'dist/a.js': { raw: 3000, gzip: 1000 }, [BUNDLE]: { raw: 6000, gzip: 2000 } } };

test('unchanged and smaller sizes are ok', () => {
  const rows = compare({ 'dist/a.js': { raw: 3000, gzip: 1000 }, [BUNDLE]: { raw: 5000, gzip: 1800 } }, budget);
  assert.deepEqual(rows.map((r) => r.status), ['ok', 'ok']);
  assert.equal(exitCode(rows, true), 0);
  const text = markdown(rows, true);
  assert.match(text, /\| `dist\/a\.js` \| 3000 \(=\) \| 1000 \(=\) \| 1500 \| \|/);
  assert.match(text, /\| `bundle: import \{ loadAvatar \}` \| 5000 \(-1000, -16\.7%\) \| 1800 \(-200, -10%\) \| 2200 \| \|/);
  assert.match(text, /Nothing is over its limit\./);
});

test('small growth shows as a difference, not as a problem: 75 gzip bytes on a file, 9% on the bundle', () => {
  const rows = compare({ 'dist/a.js': { raw: 3200, gzip: 1075 }, [BUNDLE]: { raw: 6500, gzip: 2180 } }, budget);
  assert.deepEqual(rows.map((r) => r.status), ['ok', 'ok']);
  assert.deepEqual(problems(rows), []);
  assert.equal(exitCode(rows, true), 0);
  const text = markdown(rows, false);
  assert.match(text, /\| `dist\/a\.js` \| 3200 \(\+200, \+6\.7%\) \| 1075 \(\+75, \+7\.5%\) \| 1500 \| \|/);
  assert.match(text, /Nothing is over its limit\./);
  assert.doesNotMatch(text, /Report only|over the limit/);
});

test('growth is over only above the limit: at it is still ok', () => {
  const at = compare({ 'dist/a.js': { raw: 9000, gzip: 1500 }, [BUNDLE]: { raw: 9000, gzip: 2200 } }, budget);
  assert.deepEqual(at.map((r) => r.status), ['ok', 'ok']);
  const above = compare({ 'dist/a.js': { raw: 9000, gzip: 1501 }, [BUNDLE]: { raw: 6000, gzip: 2201 } }, budget);
  assert.deepEqual(above.map((r) => r.status), ['over', 'over']);
  const text = markdown(above, false);
  assert.match(text, /\| `dist\/a\.js` \| 9000 \(\+6000, \+200%\) \| 1501 \(\+501, \+50\.1%\) \| 1500 \| over the limit \|/);
  assert.match(text, /Over the limit: `dist\/a\.js` \(1501 gzip bytes, limit 1500\), `bundle: import \{ loadAvatar \}` \(2201 gzip bytes, limit 2200\)\./);
});

test('the limits come from the budget file when it sets them', () => {
  const strict = { ...budget, allow: { filePercent: 1, fileBytes: 0, bundlePercent: 1 } };
  const rows = compare({ 'dist/a.js': { raw: 3000, gzip: 1011 }, [BUNDLE]: { raw: 6000, gzip: 2020 } }, strict);
  assert.deepEqual(rows.map((r) => [r.status, r.limit]), [['over', 1010], ['ok', 2020]]);
});

test('report-only exits 0 on a problem, enforced exits 1', () => {
  const rows = compare({ 'dist/a.js': { raw: 9000, gzip: 3000 }, [BUNDLE]: { raw: 6000, gzip: 2000 } }, budget);
  assert.equal(exitCode(rows, false), 0);
  assert.equal(exitCode(rows, true), 1);
  assert.match(markdown(rows, false), /Report only: the job does not fail\./);
  assert.match(markdown(rows, true), /The budget is enforced: this fails the job\./);
  assert.match(markdown(rows, true), /size-budget\.mjs --update/);
});

test('a file without a budget is new and a budget without a file is gone: listed, neither a failure', () => {
  const rows = compare({ 'dist/new.js': { raw: 50000, gzip: 20000 }, [BUNDLE]: { raw: 6000, gzip: 2000 } }, budget);
  assert.deepEqual(
    rows.map((r) => [r.name, r.status]),
    [
      ['dist/new.js', 'new'],
      [BUNDLE, 'ok'],
      ['dist/a.js', 'gone'],
    ],
  );
  assert.deepEqual(problems(rows), []);
  assert.equal(exitCode(rows, true), 0);
  const text = markdown(rows, true);
  assert.match(text, /\| `dist\/new\.js` \| 50000 \| 20000 \| {2}\| new \|/);
  assert.match(text, /\| `dist\/a\.js` \| \(was 3000\) \| \(was 1000\) \| {2}\| gone \|/);
  assert.match(text, /Nothing is over its limit\./);
  assert.match(text, /`dist\/new\.js` \(new\), `dist\/a\.js` \(gone\)\. This is not a failure/);
});

test('the command runs when started through a symlinked path', () => {
  const linked = path.join(dir, 'scripts');
  symlinkSync(path.dirname(fileURLToPath(import.meta.url)), linked, 'dir');
  const res = spawnSync(process.execPath, [path.join(linked, 'size-budget.mjs'), '--no-such-option'], { encoding: 'utf8' });
  assert.equal(res.status, 2, 'a silent exit 0 would mean nothing was measured');
  assert.match(res.stderr, /unknown option: --no-such-option/);
});
