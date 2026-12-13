// node --test scripts/check-package.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOOLS, compareFileLists, consumerFiles, describeDifference, parseFileList } from './check-package.mjs';

test('parseFileList drops comments, blank lines and trailing spaces', () => {
  assert.deepEqual(parseFileList('# the files\n\nLICENSE\r\ndist/index.js  \n  # more\npackage.json\n'), [
    'LICENSE',
    'dist/index.js',
    'package.json',
  ]);
});

test('equal lists give no difference, whatever the order', () => {
  const diff = compareFileLists(['a.js', 'b.js'], ['b.js', 'a.js']);
  assert.deepEqual(diff, { unexpected: [], missing: [] });
  assert.deepEqual(describeDifference(diff), []);
});

test('a stray file in the package is reported', () => {
  const diff = compareFileLists(['dist/index.js'], ['dist/index.js', 'test/fixture.ts', 'dist/a.test.js']);
  assert.deepEqual(diff, { unexpected: ['dist/a.test.js', 'test/fixture.ts'], missing: [] });
  assert.deepEqual(describeDifference(diff), [
    'in the package, not in scripts/package-files.txt: dist/a.test.js',
    'in the package, not in scripts/package-files.txt: test/fixture.ts',
  ]);
});

test('a file the package lost is reported', () => {
  const diff = compareFileLists(['dist/index.js', 'dist/index.d.ts'], ['dist/index.js']);
  assert.deepEqual(diff, { unexpected: [], missing: ['dist/index.d.ts'] });
  assert.match(describeDifference(diff)[0], /not in the package: dist\/index\.d\.ts$/);
});

test('the tools are pinned to exact versions', () => {
  for (const [name, version] of Object.entries(TOOLS)) assert.match(version, /^\d+\.\d+\.\d+$/, name);
});

test('the consumer project pins its dependencies and imports loadAvatar by the package name', () => {
  const files = consumerFiles({ three: '0.187.0', '@types/three': '0.187.0', typescript: '7.0.2' });
  const pkg = JSON.parse(files['package.json']);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.dependencies.three, '0.187.0');
  assert.deepEqual(Object.keys(pkg.devDependencies), ['@types/three', 'esbuild', 'typescript']);
  assert.equal(pkg.dependencies['rocketbox-threejs'], undefined, 'the tarball is installed, not a registry version');
  for (const name of ['run.mjs', 'types.ts']) assert.match(files[name], /import \{ loadAvatar.*\} from 'rocketbox-threejs';/);
  assert.match(files['types.ts'], /@ts-expect-error/);
  assert.equal(JSON.parse(files['tsconfig.node.json']).compilerOptions.moduleResolution, 'NodeNext');
  assert.equal(JSON.parse(files['tsconfig.bundler.json']).compilerOptions.moduleResolution, 'Bundler');
  assert.equal(JSON.parse(files['tsconfig.bundler.json']).compilerOptions.skipLibCheck, false);
});
