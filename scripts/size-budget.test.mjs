// node --test scripts/size-budget.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { budgetFrom, bundle, compare, exitCode, markdown, measureDist, problems, sizeOf } from './size-budget.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'size-budget-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('sizeOf gives the raw and the gzip size', () => {
  const text = 'export const a = 1;\n'.repeat(50);
  const size = sizeOf(text);
  assert.equal(size.raw, 1000);
  assert.equal(size.gzip, gzipSync(Buffer.from(text), { level: 9 }).length);
  assert.ok(size.gzip < 100);
});

test('measureDist measures the .js files only, sorted, under dist/', () => {
  const files = { 'b.js': 'export const b = 2;\n', 'a.js': 'export const a = 1;\n', 'a.d.ts': 'export declare const a = 1;\n', 'a.js.map': '{}' };
  const made = mkdtempSync(path.join(dir, 'dist-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(made, name), text);
  const sizes = measureDist(made);
  assert.deepEqual(Object.keys(sizes), ['dist/a.js', 'dist/b.js']);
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
      `export function heavy() { return ${JSON.stringify('dropped-marker '.repeat(200))}; }`,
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

test('budgetFrom adds the headroom and rounds up to 10 bytes', () => {
  const budget = budgetFrom({ 'dist/a.js': { raw: 1000, gzip: 401 } }, 2);
  assert.deepEqual(budget, { headroomPercent: 2, sizes: { 'dist/a.js': { raw: 1020, gzip: 410 } } });
  assert.deepEqual(budgetFrom({ x: { raw: 284, gzip: 176 } }, 0).sizes.x, { raw: 290, gzip: 180 });
});

const budget = { headroomPercent: 2, sizes: { 'dist/a.js': { raw: 1000, gzip: 400 }, 'dist/b.js': { raw: 500, gzip: 200 } } };

test('sizes within the budget are ok, at the limit too', () => {
  const rows = compare({ 'dist/a.js': { raw: 1000, gzip: 400 }, 'dist/b.js': { raw: 10, gzip: 10 } }, budget);
  assert.deepEqual(rows.map((r) => r.status), ['ok', 'ok']);
  assert.deepEqual(problems(rows), []);
  assert.equal(exitCode(rows, true), 0);
  assert.match(markdown(rows, true), /Everything is within/);
});

test('over in gzip alone or in raw alone is over', () => {
  const rows = compare({ 'dist/a.js': { raw: 900, gzip: 401 }, 'dist/b.js': { raw: 501, gzip: 100 } }, budget);
  assert.deepEqual(rows.map((r) => r.status), ['over', 'over']);
  const text = markdown(rows, false);
  assert.match(text, /\| `dist\/a\.js` \| 900 \/ 1000 \(-100\) \| 401 \/ 400 \(\+1\) \| over \|/);
  assert.match(text, /\| `dist\/b\.js` \| 501 \/ 500 \(\+1\) \| 100 \/ 200 \(-100\) \| over \|/);
  assert.match(text, /2 of 2 outside/);
});

test('report-only exits 0 on a problem, enforced exits 1', () => {
  const rows = compare({ 'dist/a.js': { raw: 2000, gzip: 800 }, 'dist/b.js': { raw: 10, gzip: 10 } }, budget);
  assert.equal(exitCode(rows, false), 0);
  assert.equal(exitCode(rows, true), 1);
  assert.match(markdown(rows, false), /Report only: the job does not fail\./);
  assert.match(markdown(rows, true), /The budget is enforced: this fails the job\./);
  assert.match(markdown(rows, true), /size-budget\.mjs --update/);
});

test('a new file without a budget and a budget without a file are both problems', () => {
  const rows = compare({ 'dist/a.js': { raw: 1, gzip: 1 }, 'dist/new.js': { raw: 5, gzip: 5 } }, budget);
  assert.deepEqual(
    rows.map((r) => [r.name, r.status]),
    [
      ['dist/a.js', 'ok'],
      ['dist/new.js', 'no budget'],
      ['dist/b.js', 'gone'],
    ],
  );
  assert.equal(exitCode(rows, true), 1);
  const text = markdown(rows, true);
  assert.match(text, /\| `dist\/new\.js` \| 5 \| 5 \| no budget \|/);
  assert.match(text, /\| `dist\/b\.js` \| \/ 500 \| \/ 200 \| gone \|/);
});
