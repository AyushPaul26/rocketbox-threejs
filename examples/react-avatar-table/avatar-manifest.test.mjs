// node --test          (or: npm test)

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { MANIFEST_PLACES, avatarManifest, serveAvatars } from './avatar-manifest.js';

/** A temporary folder holding `files` ({ 'release/index.json': text, … }). */
function folderWith(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'avatar-manifest-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

const level = (file) => ({ file, bytes: 10 });
/** A release manifest: one avatar with every level listed, as each release zip carries it. */
const release = (id) =>
  JSON.stringify({
    version: '0.1.2',
    avatars: [{ id, levels: { high: level(`${id}.high.glb`), mid: level(`${id}.mid.glb`), low: level(`${id}.low.glb`) } }],
  });
const report = JSON.stringify({
  avatars: [
    {
      name: 'From_Report',
      gender: 'female',
      age: 'adult',
      profession: null,
      thumbnail: 'thumbs/From_Report.webp',
      lods: {
        mid: { file: 'From_Report.mid.glb', bytes: 10, gzipBytes: 9, triangles: 3, morphTargets: 67, bones: 80, textures: ['a', 'b'] },
        low: { file: 'From_Report.low.glb', bytes: 5, gzipBytes: 4, triangles: 2, morphTargets: 67, bones: 80, textures: ['a'] },
      },
    },
  ],
});
const glbs = (...names) => Object.fromEntries(names.map((name) => [name, 'glTF']));
const ids = (result) => JSON.parse(result.json).avatars.map((a) => a.id);
const levels = (result) => Object.keys(JSON.parse(result.json).avatars[0].levels);

test('release zips unzipped into out/: out/index.json is used', (t) => {
  const result = avatarManifest(folderWith(t, { 'index.json': release('From_Zip'), ...glbs('From_Zip.mid.glb') }));
  assert.equal(result.status, 'ok');
  assert.equal(result.place, 'index.json');
  assert.deepEqual(ids(result), ['From_Zip']);
  assert.equal(JSON.parse(result.json).version, '0.1.2', 'the other keys of the manifest are kept');
});

test('out/index.json wins over out/release/index.json and out/report.json', (t) => {
  const out = folderWith(t, { 'index.json': release('From_Zip'), 'release/index.json': release('From_Package'), 'report.json': report });
  assert.deepEqual(ids(avatarManifest(out)), ['From_Zip']);
});

test('out/release/index.json wins over out/report.json', (t) => {
  const out = folderWith(t, { 'release/index.json': release('From_Package'), 'report.json': report });
  assert.deepEqual(ids(avatarManifest(out)), ['From_Package']);
});

test('out/report.json alone is slimmed to the manifest shape', (t) => {
  const out = folderWith(t, { 'report.json': report, ...glbs('From_Report.mid.glb', 'From_Report.low.glb') });
  assert.deepEqual(JSON.parse(avatarManifest(out).json), {
    avatars: [
      {
        id: 'From_Report',
        gender: 'female',
        age: 'adult',
        profession: null,
        thumbnail: { file: 'thumbs/From_Report.webp' },
        bones: 80,
        levels: {
          mid: { file: 'From_Report.mid.glb', bytes: 10, gzipBytes: 9, triangles: 3, morphTargets: 67, textures: 2 },
          low: { file: 'From_Report.low.glb', bytes: 5, gzipBytes: 4, triangles: 2, morphTargets: 67, textures: 1 },
        },
      },
    ],
  });
});

test('only the levels whose .glb is on disk are listed', (t) => {
  // the mid zip alone: index.json still lists high and low
  const out = folderWith(t, { 'index.json': release('A'), ...glbs('A.mid.glb') });
  assert.deepEqual(levels(avatarManifest(out)), ['mid']);
  // a file copied into public/avatars/ counts
  const mine = folderWith(t, glbs('A.low.glb'));
  assert.deepEqual(levels(avatarManifest(out, [mine])), ['mid', 'low']);
  // no .glb at all: the avatar stays, with no level
  assert.deepEqual(levels(avatarManifest(folderWith(t, { 'index.json': release('A') }))), []);
});

test('none of the three: missing, not an exception', (t) => {
  assert.deepEqual(avatarManifest(folderWith(t, glbs('Some_Avatar.mid.glb'))), { status: 'missing' });
  assert.deepEqual(avatarManifest(join(folderWith(t, {}), 'no-such-folder')), { status: 'missing' });
});

test('a file that is cut short or of another shape is unreadable, and named', (t) => {
  const cut = avatarManifest(folderWith(t, { 'report.json': report.slice(0, 40) }));
  assert.equal(cut.status, 'unreadable');
  assert.equal(cut.place, 'report.json');
  assert.ok(cut.reason.length > 0);

  // the broken file is reported, not skipped for the next place
  const first = avatarManifest(folderWith(t, { 'index.json': '{"avatars": [', 'report.json': report }));
  assert.deepEqual([first.status, first.place], ['unreadable', 'index.json']);

  const other = avatarManifest(folderWith(t, { 'index.json': '{"name": "something else"}' }));
  assert.deepEqual([other.status, other.place], ['unreadable', 'index.json']);
  const shape = avatarManifest(folderWith(t, { 'report.json': '{"avatars": [{"name": "X"}]}' }));
  assert.deepEqual([shape.status, shape.place], ['unreadable', 'report.json']);
});

test('the places are listed in the order they are tried', () => {
  assert.deepEqual(MANIFEST_PLACES, ['index.json', 'release/index.json', 'report.json']);
});

// ---------- the dev server's handler ----------

/** GET `path` from a server that runs the handler; next() answers 299. */
async function get(t, out, publicAvatars, path) {
  const handler = serveAvatars(out, publicAvatars);
  const server = createServer((req, res) =>
    handler(req, res, () => {
      res.statusCode = 299;
      res.end('next');
    }),
  );
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
  return { status: response.status, type: response.headers.get('content-type'), text: await response.text() };
}

test('the handler serves out/ under /avatars/ and leaves the rest to Vite', async (t) => {
  const out = folderWith(t, { 'index.json': release('A'), ...glbs('A.mid.glb'), 'thumbs/A.webp': 'plain', 'thumbs-posed/A.webp': 'posed' });
  const mine = folderWith(t, glbs('A.low.glb'));

  const list = await get(t, out, mine, '/avatars/index.json');
  assert.deepEqual([list.status, list.type], [200, 'application/json']);
  assert.deepEqual(Object.keys(JSON.parse(list.text).avatars[0].levels), ['mid', 'low']);

  const glb = await get(t, out, mine, '/avatars/A.mid.glb?v=1');
  assert.deepEqual([glb.status, glb.type, glb.text], [200, 'model/gltf-binary', 'glTF']);
  assert.equal((await get(t, out, mine, '/avatars/thumbs/A.webp')).text, 'posed');

  // public/avatars/ and everything outside /avatars/ are Vite's
  assert.equal((await get(t, out, mine, '/avatars/A.low.glb')).status, 299);
  assert.equal((await get(t, out, mine, '/src/main.tsx')).status, 299);
});

test('a miss under /avatars/ answers 404, never next()', async (t) => {
  const out = folderWith(t, { 'index.json': release('A'), ...glbs('A.mid.glb'), 'notes.txt': 'x' });
  const mine = folderWith(t, {});
  for (const path of [
    '/avatars/A.high.glb', // listed in index.json, not unzipped
    '/avatars/animations/rocketbox-anims-female.glb',
    '/avatars/thumbs/A.webp',
    '/avatars/nope.json',
    '/avatars/notes.txt', // not a type it serves
    '/avatars/..%2F..%2Fpackage.json', // outside out/
    '/avatars/',
  ]) {
    const miss = await get(t, out, mine, path);
    assert.deepEqual([path, miss.status, miss.type], [path, 404, 'text/plain; charset=utf-8']);
  }
});

test('index.json: 404 naming the three places when none is there, 500 naming the broken file', async (t) => {
  const none = await get(t, folderWith(t, {}), folderWith(t, {}), '/avatars/index.json');
  assert.equal(none.status, 404);
  for (const place of MANIFEST_PLACES) assert.ok(none.text.includes(`out/${place}`), `${place} is not named`);

  const cut = await get(t, folderWith(t, { 'report.json': report.slice(0, 40) }), folderWith(t, {}), '/avatars/index.json');
  assert.deepEqual([cut.status, cut.type], [500, 'text/plain; charset=utf-8']);
  assert.match(cut.text, /^out\/report\.json cannot be read: /);
  assert.doesNotMatch(cut.text, /\n\s+at /, 'no stack trace');
});
