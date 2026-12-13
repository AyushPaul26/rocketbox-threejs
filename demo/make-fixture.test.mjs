// node --test 'demo/*.test.mjs'
//
// The fixture builder's own parts, and the committed fixture (demo/fixture/):
// that it is what its manifests say, small, and loadable.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { AVATARS, CLIPS, KEY_STEP, LEVELS, decimateKeys, floats, keepsShape, manifest, parseArgs } from './make-fixture.mjs';
import { FIXTURE } from './test-site.mjs';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const json = (file, dir = FIXTURE) => JSON.parse(readFileSync(join(dir, file), 'utf8'));

function walk(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path, base) : [path.slice(base.length + 1).split('\\').join('/')];
  });
}

async function reader() {
  await MeshoptDecoder.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
}

/**
 * Everything wrong with a fixture folder: files against the sizes and hashes
 * in report.json, index.json and animations/index.json, strays, the total size.
 */
function fixtureProblems(dir, { maxBytes = 600_000 } = {}) {
  const problems = [];
  const report = json('report.json', dir);
  const index = json('index.json', dir);
  const clips = json('animations/index.json', dir);
  const listed = new Set(['report.json', 'index.json', 'README.md']);
  const same = (file, want, what) => {
    listed.add(file);
    if (!existsSync(join(dir, file))) return problems.push(`${what} lists ${file}, which is not there`);
    const data = readFileSync(join(dir, file));
    if (want.bytes !== undefined && data.byteLength !== want.bytes) problems.push(`${file} is ${data.byteLength} bytes, ${what} says ${want.bytes}`);
    if (want.sha256 !== undefined && sha256(data) !== want.sha256) problems.push(`${file} does not match its sha256 in ${what}`);
  };
  for (const a of report.avatars) {
    same(a.thumbnail, {}, 'report.json');
    for (const s of Object.values(a.lods)) same(s.file, { bytes: s.bytes }, 'report.json');
  }
  for (const a of index.avatars) {
    same(a.thumbnail.file, a.thumbnail, 'index.json');
    for (const s of Object.values(a.levels)) same(s.file, s, 'index.json');
  }
  for (const f of index.animations.files) same(`animations/${f.file}`, f, 'index.json');
  for (const s of Object.values(clips.skeletons)) same(`animations/${s.file}`, { bytes: s.bytes }, 'animations/index.json');
  const files = walk(dir);
  for (const file of files) if (!listed.has(file)) problems.push(`${file} is in no manifest`);
  const total = files.reduce((n, file) => n + statSync(join(dir, file)).size, 0);
  if (total > maxBytes) problems.push(`the fixture is ${total} bytes, over ${maxBytes}`);
  return problems;
}

// ---------- the builder's parts ----------

test('decimateKeys keeps every nth key and the last one', () => {
  const times = Float32Array.from({ length: 10 }, (_, i) => i / 30);
  const values = Float32Array.from({ length: 30 }, (_, i) => i);
  const thin = decimateKeys(times, values, 3, 4);
  assert.deepEqual([...thin.times], [times[0], times[4], times[8], times[9]]);
  assert.deepEqual([...thin.values], [0, 1, 2, 12, 13, 14, 24, 25, 26, 27, 28, 29]);
  // the last key is not doubled when the step lands on it
  assert.equal(decimateKeys(times.slice(0, 9), values.slice(0, 27), 3, 4).times.length, 3);
  assert.equal(decimateKeys(times, values, 3, 1).times.length, 10);
  assert.equal(decimateKeys(new Float32Array(0), new Float32Array(0), 4, 6).times.length, 0);
  assert.throws(() => decimateKeys(times, values, 4, 4), RangeError);
  assert.throws(() => decimateKeys(times, values, 3, 0), RangeError);
});

test('floats turns normalised integers into floats and copies the rest', () => {
  assert.deepEqual([...floats(Int16Array.of(32767, 0, -32767, -32768), true)], [1, 0, -1, -1]);
  assert.deepEqual([...floats(Uint8Array.of(255, 0), true)], [1, 0]);
  const source = Float32Array.of(0.5, 2);
  const copy = floats(source, false);
  assert.deepEqual([...copy], [0.5, 2]);
  assert.notEqual(copy, source);
});

test('keepsShape keeps the visemes and a few ARKit shapes', () => {
  assert.equal(keepsShape('AA_VI_10_aa'), true);
  assert.equal(keepsShape('AK_25_JawOpen'), true);
  assert.equal(keepsShape('AK_52_TongueOut'), false);
  assert.equal(keepsShape('AU_26_JawDrop'), false);
});

test('parseArgs takes --from and --to', () => {
  const args = parseArgs(['--from', 'a', '--to', 'b']);
  assert.equal(args.from, resolve('a'));
  assert.equal(args.to, resolve('b'));
  assert.ok(parseArgs([]).from.endsWith('out'));
  assert.ok(parseArgs([]).to.endsWith(join('demo', 'fixture')));
  assert.throws(() => parseArgs(['--force']), /unknown argument/);
});

test('manifest rebuilds the committed index.json from the committed report', () => {
  const report = json('report.json');
  const index = json('index.json');
  const files = {};
  for (const a of report.avatars) for (const s of Object.values(a.lods)) files[s.file] = sha256(readFileSync(join(FIXTURE, s.file)));
  const thumbnails = Object.fromEntries(index.avatars.map((a) => [a.id, a.thumbnail]));
  const rebuilt = manifest({
    version: index.version,
    report,
    files,
    thumbnails,
    animations: { index: json('animations/index.json'), files: index.animations.files },
  });
  assert.deepEqual(rebuilt, index);
});

// ---------- the committed fixture ----------

test('the fixture matches its manifests and is well under 1 MB', () => {
  assert.deepEqual(fixtureProblems(FIXTURE), []);
});

test('the fixture check sees a changed file, a missing one, a stray one and a fat one', (t) => {
  const copy = (change) => {
    const dir = mkdtempSync(join(tmpdir(), 'demo-fixture-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    cpSync(FIXTURE, dir, { recursive: true });
    change(dir);
    return fixtureProblems(dir);
  };
  const glb = `${AVATARS[0]}.mid.glb`;
  // one byte changed: the size holds, the hash does not
  const flipped = copy((dir) => {
    const data = readFileSync(join(dir, glb));
    data[data.length - 1] ^= 1;
    writeFileSync(join(dir, glb), data);
  });
  assert.deepEqual(flipped, [`${glb} does not match its sha256 in index.json`]);
  const missing = copy((dir) => rmSync(join(dir, 'animations', 'rocketbox-anims-male.glb')));
  assert.ok(missing.some((p) => /rocketbox-anims-male\.glb, which is not there/.test(p)), missing.join('; '));
  assert.deepEqual(copy((dir) => writeFileSync(join(dir, 'Extra.mid.glb'), 'x')), ['Extra.mid.glb is in no manifest']);
  const fat = copy((dir) => writeFileSync(join(dir, 'README.md'), Buffer.alloc(700_000)));
  assert.equal(fat.length, 1);
  assert.match(fat[0], /over 600000/);
});

test('report.json has what the gallery and the viewer read', () => {
  const report = json('report.json');
  assert.deepEqual(report.avatars.map((a) => a.name), AVATARS);
  assert.deepEqual(Object.keys(report.lods), Object.keys(LEVELS));
  const catalogue = JSON.parse(readFileSync(new URL('../pipeline/avatars.json', import.meta.url), 'utf8')).avatars;
  for (const a of report.avatars) {
    assert.ok(catalogue.some((c) => c.id === a.name), `${a.name} is in pipeline/avatars.json`);
    assert.equal(a.thumbnail, `thumbs/${a.name}.webp`);
    for (const [lod, s] of Object.entries(a.lods)) {
      assert.equal(s.file, `${a.name}.${lod}.glb`);
      for (const key of ['bytes', 'gzipBytes', 'textureBytes', 'otherBytes', 'bones', 'morphTargets', 'triangles']) {
        assert.equal(typeof s[key], 'number', `${s.file} ${key}`);
      }
      assert.ok(s.textures.length > 0 && s.textures.every((t) => t.mimeType === 'image/webp' && t.width === LEVELS[lod].texture));
    }
  }
});

test('index.json has the keys of a release manifest', () => {
  const index = json('index.json');
  assert.deepEqual(Object.keys(index), ['name', 'version', 'upstream', 'copyright', 'license', 'textureFormat', 'extensions', 'levels', 'animations', 'avatars']);
  assert.deepEqual(index.extensions, ['EXT_meshopt_compression', 'EXT_texture_webp', 'KHR_mesh_quantization']);
  assert.deepEqual(Object.keys(index.animations), ['archive', 'fps', 'sourceBytes', 'clips', 'files']);
  assert.deepEqual(index.animations.clips, CLIPS);
  for (const a of index.avatars) {
    assert.deepEqual(Object.keys(a), ['id', 'category', 'gender', 'age', 'profession', 'bones', 'thumbnail', 'levels']);
    for (const level of Object.values(a.levels)) {
      assert.deepEqual(Object.keys(level), ['file', 'bytes', 'gzipBytes', 'sha256', 'triangles', 'vertices', 'morphTargets', 'textures']);
    }
  }
});

test('each avatar file is a tiny skinned Rocketbox avatar with its notice', async () => {
  const io = await reader();
  const report = json('report.json');
  for (const a of report.avatars) {
    for (const [lod, s] of Object.entries(a.lods)) {
      const doc = await io.read(join(FIXTURE, s.file));
      const root = doc.getRoot();
      assert.match(root.getAsset().copyright ?? '', /Microsoft Rocketbox, MIT License/, s.file);
      assert.deepEqual(root.listExtensionsRequired().map((e) => e.extensionName).sort(), ['EXT_meshopt_compression', 'EXT_texture_webp', 'KHR_mesh_quantization'], s.file);
      let triangles = 0;
      for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) triangles += prim.getIndices().getCount() / 3;
      assert.equal(triangles, s.triangles, s.file);
      assert.ok(triangles > 100 && triangles < 600, `${s.file}: ${triangles} triangles`);
      assert.ok(root.listSkins().length > 0 && root.listSkins().every((skin) => skin.listJoints().length === s.bones), s.file);
      const names = root.listNodes().map((n) => n.getName());
      for (const bone of ['Bip01 Pelvis', 'Bip01 L Foot', 'Bip01 L Toe0']) assert.ok(names.includes(bone), `${s.file} has ${bone}`);
      for (const texture of root.listTextures()) assert.deepEqual(texture.getSize(), [LEVELS[lod].texture, LEVELS[lod].texture], s.file);
      const shapes = root.listMeshes().flatMap((m) => m.getExtras().targetNames ?? []);
      assert.ok(shapes.length > 0 && shapes.every(keepsShape), s.file);
      assert.equal(s.morphTargets, new Set(shapes).size, s.file);
    }
  }
});

test('each clip set has its rig, its skeleton and the clips of its index.json', async () => {
  const io = await reader();
  const index = json('animations/index.json');
  assert.deepEqual(index.clips.map((c) => c.name), CLIPS);
  assert.equal(index.fps * KEY_STEP, 30);
  assert.deepEqual(Object.keys(index.skeletons), ['female', 'male']);
  for (const [skeleton, s] of Object.entries(index.skeletons)) {
    assert.equal(s.file, `rocketbox-anims-${skeleton}.glb`);
    const doc = await io.read(join(FIXTURE, 'animations', s.file));
    const root = doc.getRoot();
    const extras = root.listScenes()[0].getExtras().rocketbox;
    assert.equal(extras.skeleton, skeleton);
    assert.equal(extras.restPelvisHeight, s.restPelvisHeight);
    assert.ok(root.listNodes().some((n) => n.getName() === 'Bip01 Pelvis'));
    assert.deepEqual(root.listAnimations().map((a) => a.getName()), CLIPS);
    for (const anim of root.listAnimations()) {
      const clip = index.clips.find((c) => c.name === anim.getName());
      assert.equal(anim.getExtras().category, clip.category);
      assert.equal(anim.getExtras().loop, clip.loop);
      const times = anim.listSamplers()[0].getInput().getArray();
      const gaps = Array.from(times.slice(1), (t, i) => t - times[i]);
      assert.ok(times.length >= 2 && gaps.slice(0, -1).every((gap) => Math.abs(gap - KEY_STEP / 30) < 1e-3), `${skeleton} ${clip.name}: a key every ${KEY_STEP} frames`);
      assert.ok(Math.abs(times.at(-1) - clip.duration[skeleton]) < 0.05, `${skeleton} ${clip.name} keeps its length`);
      assert.equal(anim.listChannels().length, clip.tracks[skeleton].rotation + clip.tracks[skeleton].translation);
    }
  }
});
