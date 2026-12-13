// node --test examples/examples.test.mjs
//
// The three Vite examples must run from a fresh clone (`npm install && npm
// run dev`, with rocketbox-threejs from npm), and must still build on the
// repository's own loader for the site (`--mode source`). Reads files only:
// no install, no network.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const here = import.meta.dirname;
const VITE_EXAMPLES = ['vite-library', 'react-three-fiber', 'react-avatar-table'];
const read = (...parts) => readFileSync(join(here, ...parts), 'utf8');

for (const name of VITE_EXAMPLES) {
  const pkg = JSON.parse(read(name, 'package.json'));
  const lock = JSON.parse(read(name, 'package-lock.json'));
  const wanted = pkg.dependencies['rocketbox-threejs'];

  test(`${name}: depends on a published rocketbox-threejs, not on a folder`, () => {
    assert.match(wanted, /^\d+\.\d+\.\d+$/, `package.json asks for "${wanted}"`);
  });

  test(`${name}: the lockfile installs that version from the npm registry`, () => {
    assert.equal(lock.packages[''].dependencies['rocketbox-threejs'], wanted);
    const entry = lock.packages['node_modules/rocketbox-threejs'];
    assert.ok(entry, 'no node_modules/rocketbox-threejs entry');
    assert.equal(entry.link, undefined, 'the lockfile links a folder');
    assert.equal(entry.version, wanted);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\/rocketbox-threejs\//);
    const folders = Object.keys(lock.packages).filter((key) => key !== '' && !key.startsWith('node_modules/'));
    assert.deepEqual(folders, [], 'the lockfile names folders outside node_modules');
  });

  test(`${name}: source mode points rocketbox-threejs at src/lib/index.ts`, async () => {
    assert.equal(pkg.scripts['dev:source'], 'vite --mode source');
    assert.match(pkg.scripts['build:source'], /vite build --mode source$/);
    const config = read(name, 'vite.config.js');
    assert.match(config, /mode !== 'source'/);
    assert.match(config, /'\.\.\/\.\.\/src\/lib\/index\.ts'/);
    // the file the alias names exists
    read('..', 'src', 'lib', 'index.ts');
  });
}

test('the Pages workflow builds every Vite example in source mode', () => {
  const workflow = read('..', '.github', 'workflows', 'pages.yml');
  const loop = workflow.match(/for name in ([a-z -]+); do\n\s+\(\n\s+cd "examples\/\$name"\n[\s\S]*?\n\s+\)\n/);
  assert.ok(loop, 'the loop over the Vite examples was not found');
  assert.deepEqual(loop[1].split(' ').sort(), [...VITE_EXAMPLES].sort());
  assert.match(loop[0], /npx vite build [^\n]*--mode source/);
});
