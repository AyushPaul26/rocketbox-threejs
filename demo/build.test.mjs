// node --test 'demo/*.test.mjs'
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { parseArgs, strictBuild } from './build.mjs';

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A throwaway Vite project: `files` by relative path, plus an index.html that loads main.js. */
function project(files) {
  // the real path: through macOS's /var link Vite takes dist/ for a folder outside the project and warns
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'demo-build-')));
  dirs.push(root);
  const all = { 'index.html': '<!doctype html><link rel="stylesheet" href="./style.css" /><script type="module" src="./main.js"></script>', 'style.css': 'body { margin: 0; }', ...files };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return { root, configFile: false, logLevel: 'silent', build: { outDir: join(root, 'dist') } };
}

const LIB = 'export const here = 1;\n';

test('a clean project builds without warnings', async () => {
  const config = project({ 'lib.js': LIB, 'main.js': "import * as lib from './lib.js';\nconsole.log(lib.here);\n" });
  const { warnings } = await strictBuild(config);
  assert.deepEqual(warnings, []);
  assert.ok(existsSync(join(config.build.outDir, 'index.html')));
});

test('a namespace member that is not exported is reported (Vite alone exits 0)', async () => {
  const config = project({ 'lib.js': LIB, 'main.js': "import * as lib from './lib.js';\nconsole.log(lib.here, lib.gone);\n" });
  const { warnings } = await strictBuild(config);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /IMPORT_IS_UNDEFINED/);
  assert.match(warnings[0], /`gone`/);
  assert.ok(!warnings[0].includes('\u001b'), 'no colour codes in the collected text');
});

test('a file a stylesheet points at and Vite cannot find is reported', async () => {
  const config = project({ 'style.css': 'body { background: url(./gone.png); }', 'main.js': 'console.log(1);\n' });
  const { warnings } = await strictBuild(config);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /gone\.png.*didn't resolve at build time/);
});

test('a named import the module does not export fails the build', async () => {
  const config = project({ 'lib.js': LIB, 'main.js': "import { gone } from './lib.js';\nconsole.log(gone);\n" });
  await assert.rejects(strictBuild(config), /MISSING_EXPORT/);
});

test('a module that is not there fails the build', async () => {
  const config = project({ 'main.js': "import { here } from './gone.js';\nconsole.log(here);\n" });
  await assert.rejects(strictBuild(config), /gone\.js/);
});

test('parseArgs takes --base and refuses anything else', () => {
  assert.deepEqual(parseArgs([]), { base: null });
  assert.deepEqual(parseArgs(['--base', '/rocketbox-threejs/']), { base: '/rocketbox-threejs/' });
  assert.throws(() => parseArgs(['--watch']), /unknown argument --watch/);
  assert.throws(() => parseArgs(['--base']), /unknown argument --base/);
});
