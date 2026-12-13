// node --test 'pipeline/*.test.mjs'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, win32 } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { findBlender } from './blender.mjs';

test('the report entry names each level file by its bare basename', () => {
  const source = readFileSync(new URL('./build.mjs', import.meta.url), 'utf8');
  assert.ok(source.includes('basename(file)'), 'build.mjs should use path.basename for the report file name');
  assert.ok(!source.includes("file.split('/')"), 'build.mjs should not split the level path on /');
});

test('basename yields a bare name on POSIX and Windows paths alike', () => {
  assert.equal(basename(join('out', 'A.mid.glb')), 'A.mid.glb');
  assert.equal(win32.basename(win32.join('C:\\repo\\out', 'A.mid.glb')), 'A.mid.glb');
});

// --------------------------------------------------------------------------- a build keeps what it cannot replace
//
// Each test runs build.mjs in a copy of the pipeline in a temporary folder
// (the script works on the cache/ and out/ next to it), with a stand-in for
// Blender given through $BLENDER.

const REPO = fileURLToPath(new URL('..', import.meta.url));
const CATALOGUE = JSON.parse(readFileSync(join(REPO, 'pipeline', 'avatars.json'), 'utf8'));
const LEVELS = ['high', 'mid', 'low', 'full'];
const A = 'Female_Adult_01';
const B = 'Male_Adult_01';
const C = 'Business_Female_01'; // not in the category `adults`

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'rocketbox-build-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(REPO, 'pipeline'), join(root, 'pipeline'), { recursive: true });
  for (const f of ['LICENSE-ROCKETBOX.md', 'CREDITS.md']) cpSync(join(REPO, f), join(root, f));
  symlinkSync(join(REPO, 'node_modules'), join(root, 'node_modules'), 'junction');
  return root;
}

// out/ as a release leaves it: four levels per avatar and report.json, no out/raw/.
function fillOut(root, names) {
  const out = join(root, 'out');
  mkdirSync(out, { recursive: true });
  const avatars = names.map((name) => {
    const lods = {};
    for (const lod of LEVELS) {
      const file = `${name}.${lod}.glb`;
      writeFileSync(join(out, file), `old ${file}`);
      lods[lod] = { file, bytes: `old ${file}`.length, gzipBytes: 1 };
    }
    return { name, morphs: ['arkit', 'visemes'], lods, buildSeconds: { blender: 30, optimise: 5 } };
  });
  writeFileSync(join(out, 'report.json'), `${JSON.stringify({ avatars, failed: [] }, null, 2)}\n`);
}

// The avatar's sources in cache/, as download.mjs lays them out. The files are
// empty but for the PNG preview, which the thumbnail is made from.
async function fillCache(root, name) {
  const avatar = CATALOGUE.avatars.find((a) => a.id === name);
  const folder = join(root, 'cache', avatar.path.replace(/^Assets\/Avatars\//, ''));
  const files = [avatar.body, avatar.facial].filter(Boolean).map((f) => f.path);
  for (const t of avatar.textures) files.push(join('Textures', t.file));
  for (const f of files) {
    mkdirSync(dirname(join(folder, f)), { recursive: true });
    writeFileSync(join(folder, f), '');
  }
  if (avatar.thumbnail) {
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } }).png().toFile(join(folder, avatar.thumbnail.path));
  }
}

// A stand-in for Blender: answers --version, then "converts" by copying
// $FAKE_GLB to --output and writing an empty --report, or fails when
// $FAKE_BLENDER_FAILS is set.
async function fakeBlender(root) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const position = doc.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])).setBuffer(buffer);
  const indices = doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2])).setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute('POSITION', position).setIndices(indices).setMaterial(doc.createMaterial('body'));
  doc.createScene().addChild(doc.createNode('avatar').setMesh(doc.createMesh('avatar').addPrimitive(prim)));
  const glb = join(root, 'fake.glb');
  writeFileSync(glb, await new NodeIO().writeBinary(doc));
  const script = join(root, 'fake-blender.mjs');
  writeFileSync(script, `#!${process.execPath}
import { copyFileSync, writeFileSync } from 'node:fs';
const argv = process.argv.slice(2);
if (argv.includes('--version')) { console.log('Blender 0.0.0 (stand-in)'); process.exit(0); }
if (process.env.FAKE_BLENDER_FAILS) { console.error('stand-in failure'); process.exit(1); }
copyFileSync(process.env.FAKE_GLB, argv[argv.indexOf('--output') + 1]);
writeFileSync(argv[argv.indexOf('--report') + 1], '{}');
`);
  chmodSync(script, 0o755);
  return { BLENDER: script, FAKE_GLB: glb };
}

function build(root, argv, env = {}) {
  return spawnSync(process.execPath, [join(root, 'pipeline', 'build.mjs'), ...argv], {
    encoding: 'utf8',
    env: { ...process.env, BLENDER: join(root, 'no-such-blender'), ...env },
  });
}

// Every file under out/, by content.
function snapshot(root) {
  const out = join(root, 'out');
  const files = {};
  for (const f of readdirSync(out, { recursive: true }).sort()) {
    if (statSync(join(out, f)).isFile()) files[f] = readFileSync(join(out, f), 'utf8');
  }
  return files;
}
const levelFiles = (root, name) => Object.fromEntries(
  LEVELS.map((lod) => [lod, existsSync(join(root, 'out', `${name}.${lod}.glb`)) ? readFileSync(join(root, 'out', `${name}.${lod}.glb`), 'utf8') : null]),
);
const oldLevels = (name) => Object.fromEntries(LEVELS.map((lod) => [lod, `old ${name}.${lod}.glb`]));
const report = (root) => JSON.parse(readFileSync(join(root, 'out', 'report.json'), 'utf8'));

test('--skip-blender without out/raw/ leaves out/ as it was', (t) => {
  const root = sandbox(t);
  fillOut(root, [A, B]);
  const before = snapshot(root);
  const res = build(root, ['--skip-blender', '--category', 'adults']);
  assert.equal(res.status, 1, res.stderr);
  assert.deepEqual(snapshot(root), before);
  assert.match(res.stderr, new RegExp(`${A} skipped, missing out.raw.${A}\\.glb`));
  assert.match(res.stderr, /nothing to build/);
});

test('--only without the avatar in cache/ leaves out/ as it was', (t) => {
  const root = sandbox(t);
  fillOut(root, [A, B]);
  const before = snapshot(root);
  const res = build(root, ['--only', A]);
  assert.equal(res.status, 1, res.stderr);
  assert.deepEqual(snapshot(root), before);
  assert.match(res.stderr, new RegExp(`${A} skipped, missing cache.Adults.${A}.Export`));
  assert.match(res.stderr, new RegExp(`download\\.mjs --only ${A}`));
});

test('a build that cannot start Blender leaves out/ as it was', async (t) => {
  const root = sandbox(t);
  fillOut(root, [A, B]);
  await fillCache(root, A);
  await fillCache(root, B);
  const before = snapshot(root);
  for (const argv of [[], ['--resume'], ['--only', A]]) {
    const res = build(root, argv);
    assert.equal(res.status, 1, res.stderr);
    assert.match(res.stderr, /could not start Blender \(.*no-such-blender\)/);
    assert.deepEqual(snapshot(root), before, `after build ${argv.join(' ')}`);
  }
});

test('a Blender that fails --version leaves out/ as it was', async (t) => {
  const root = sandbox(t);
  fillOut(root, [A]);
  await fillCache(root, A);
  const before = snapshot(root);
  const failing = join(root, 'failing-blender.mjs');
  writeFileSync(failing, `#!${process.execPath}\nprocess.exit(3);\n`);
  chmodSync(failing, 0o755);
  const again = build(root, ['--only', A], { BLENDER: failing });
  assert.equal(again.status, 1, again.stderr);
  assert.match(again.stderr, /--version exited with 3/);
  assert.deepEqual(snapshot(root), before);
});

test('a failed conversion keeps the avatar\'s earlier files and its report entry', async (t) => {
  const root = sandbox(t);
  fillOut(root, [A, B]);
  await fillCache(root, A);
  const before = report(root);
  const res = build(root, ['--only', A], { ...(await fakeBlender(root)), FAKE_BLENDER_FAILS: '1' });
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, new RegExp(`${A} FAILED at blender \\(its earlier files are kept\\)`));
  assert.deepEqual(levelFiles(root, A), oldLevels(A));
  assert.deepEqual(levelFiles(root, B), oldLevels(B));
  assert.deepEqual(report(root).avatars, before.avatars);
  assert.deepEqual(report(root).failed, []);
  assert.deepEqual(readdirSync(join(root, 'out', 'raw')).filter((f) => f.includes('.new.')), []);
});

test('a build of some avatars keeps the files and report entries of the others', async (t) => {
  const root = sandbox(t);
  fillOut(root, [A, B, C]);
  await fillCache(root, A);
  const before = report(root);
  const entry = (r, name) => r.avatars.find((a) => a.name === name);
  // The category has 40 avatars: A is built, B has output but no sources, the
  // other 38 have neither. C is not selected.
  const res = build(root, ['--category', 'adults'], await fakeBlender(root));
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stdout, /this run: 1 built, 0 failed, 39 skipped/);

  const after = report(root);
  assert.deepEqual(after.avatars.map((a) => a.name).sort(), [A, B, C].sort());
  assert.deepEqual(entry(after, B), entry(before, B));
  assert.deepEqual(entry(after, C), entry(before, C));
  assert.deepEqual(levelFiles(root, B), oldLevels(B));
  assert.deepEqual(levelFiles(root, C), oldLevels(C));

  // A was rebuilt: new files, and an entry that describes them.
  for (const lod of LEVELS) {
    const file = join(root, 'out', `${A}.${lod}.glb`);
    assert.equal(readFileSync(file).subarray(0, 4).toString(), 'glTF');
    assert.equal(entry(after, A).lods[lod].bytes, statSync(file).size);
  }
  // Only the avatars without any output are failures.
  assert.equal(after.failed.length, 38);
  assert.ok(after.failed.every((f) => f.stage === 'inputs' && ![A, B, C].includes(f.name)));
});

test('findBlender takes $BLENDER as given, else the first install path that exists', () => {
  assert.equal(findBlender({ BLENDER: '/opt/typo/blender' }, () => false), '/opt/typo/blender');
  assert.equal(findBlender({}, (p) => p === '/usr/bin/blender'), '/usr/bin/blender');
  assert.throws(() => findBlender({}, () => false), /Blender not found/);
});

test('build.mjs and build-anims.mjs share one findBlender', () => {
  for (const script of ['build.mjs', 'build-anims.mjs']) {
    const source = readFileSync(new URL(`./${script}`, import.meta.url), 'utf8');
    assert.match(source, /import \{ findBlender, probeBlender \} from '\.\/blender\.mjs'/, script);
    assert.ok(!source.includes('function findBlender'), script);
    assert.ok(!source.includes('process.env.BLENDER'), script);
  }
});
