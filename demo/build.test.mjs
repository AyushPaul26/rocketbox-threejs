// node --test 'demo/*.test.mjs'
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { annotation, breaksTheBuild, parseArgs, strictBuild } from './build.mjs';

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
  const { warnings, broken, advisory } = await strictBuild(config);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /IMPORT_IS_UNDEFINED/);
  assert.match(warnings[0], /`gone`/);
  assert.ok(!warnings[0].includes('\u001b'), 'no colour codes in the collected text');
  assert.deepEqual(broken, warnings);
  assert.deepEqual(advisory, []);
});

test('a file a stylesheet points at and Vite cannot find is reported', async () => {
  const config = project({ 'style.css': 'body { background: url(./gone.png); }', 'main.js': 'console.log(1);\n' });
  const { warnings, broken } = await strictBuild(config);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /gone\.png.*didn't resolve at build time/);
  assert.deepEqual(broken, warnings);
});

test('a named import the module does not export fails the build', async () => {
  const config = project({ 'lib.js': LIB, 'main.js': "import { gone } from './lib.js';\nconsole.log(gone);\n" });
  await assert.rejects(strictBuild(config), /MISSING_EXPORT/);
});

test('a module that is not there fails the build', async () => {
  const config = project({ 'main.js': "import { here } from './gone.js';\nconsole.log(here);\n" });
  await assert.rejects(strictBuild(config), /gone\.js/);
});

test('a chunk over the size limit is advice, not a broken build', async () => {
  const config = project({ 'lib.js': LIB, 'main.js': "import * as lib from './lib.js';\nconsole.log(lib.here);\n" });
  config.build.chunkSizeWarningLimit = 0.00001;
  const { warnings, broken, advisory } = await strictBuild(config);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Some chunks are larger than/);
  assert.deepEqual(broken, []);
  assert.deepEqual(advisory, warnings);
});

test('both kinds in one build: only the missing member breaks it', async () => {
  const config = project({ 'lib.js': LIB, 'main.js': "import * as lib from './lib.js';\nconsole.log(lib.gone);\n" });
  config.build.chunkSizeWarningLimit = 0.00001;
  const { broken, advisory } = await strictBuild(config);
  assert.equal(broken.length, 1);
  assert.match(broken[0], /IMPORT_IS_UNDEFINED/);
  assert.equal(advisory.length, 1);
  assert.match(advisory[0], /Some chunks are larger than/);
});

test('breaksTheBuild: something missing does, advice does not', () => {
  assert.equal(breaksTheBuild('[IMPORT_IS_UNDEFINED] Import `Gone` will always be undefined because there is no matching export'), true);
  assert.equal(breaksTheBuild('[MISSING_EXPORT] "Gone" is not exported by "demo/avatars.js".'), true);
  assert.equal(breaksTheBuild('[UNRESOLVED_IMPORT] Could not resolve \'./gone.js\' in demo/main.js'), true);
  assert.equal(breaksTheBuild("./gone.png referenced in ./gone.png didn't resolve at build time, it will remain unchanged to be resolved at runtime"), true);
  assert.equal(breaksTheBuild('[plugin builtin:vite-reporter] \n(!) Some chunks are larger than 800 kB after minification. Consider:'), false);
  assert.equal(breaksTheBuild('[EVAL] Use of direct `eval` function is strongly discouraged'), false);
  assert.equal(breaksTheBuild('a new kind of warning nobody has seen yet'), false);
});

test('annotation writes one GitHub warning line, whatever the text holds', () => {
  assert.equal(annotation('(!) Some chunks are larger than 800 kB.\n- Consider: 100% of them\r\n'), '::warning title=Demo build::(!) Some chunks are larger than 800 kB.%0A- Consider: 100%25 of them');
  assert.ok(!annotation('a\nb').includes('\n'));
});

test('parseArgs takes --base and refuses anything else', () => {
  assert.deepEqual(parseArgs(['--base=/rocketbox-threejs/']), { base: '/rocketbox-threejs/' });
  assert.deepEqual(parseArgs(['--base=']), { base: '' });
  assert.deepEqual(parseArgs([]), { base: null });
  assert.deepEqual(parseArgs(['--base', '/rocketbox-threejs/']), { base: '/rocketbox-threejs/' });
  assert.throws(() => parseArgs(['--watch']), /unknown argument --watch/);
  assert.throws(() => parseArgs(['--base']), /unknown argument --base/);
});
