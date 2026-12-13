// node --test          (or: npm test)

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { MANIFEST_PLACES, avatarManifest } from './avatar-manifest.js';

/** A temporary out/ folder holding `files` ({ 'release/index.json': text, … }). */
function outWith(t, files) {
  const out = mkdtempSync(join(tmpdir(), 'avatar-manifest-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), text);
  }
  return out;
}

const zip = JSON.stringify({ avatars: [{ id: 'From_Zip' }] });
const packaged = JSON.stringify({ avatars: [{ id: 'From_Package' }] });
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
      },
    },
  ],
});

test('release zips unzipped into out/: out/index.json is used as it is', (t) => {
  assert.equal(avatarManifest(outWith(t, { 'index.json': zip })), zip);
});

test('out/index.json wins over out/release/index.json and out/report.json', (t) => {
  assert.equal(avatarManifest(outWith(t, { 'index.json': zip, 'release/index.json': packaged, 'report.json': report })), zip);
});

test('out/release/index.json wins over out/report.json', (t) => {
  assert.equal(avatarManifest(outWith(t, { 'release/index.json': packaged, 'report.json': report })), packaged);
});

test('out/report.json alone is slimmed to the manifest shape', (t) => {
  assert.deepEqual(JSON.parse(avatarManifest(outWith(t, { 'report.json': report }))), {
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
        },
      },
    ],
  });
});

test('none of the three: null, not an exception', (t) => {
  assert.equal(avatarManifest(outWith(t, { 'Some_Avatar.mid.glb': '' })), null);
  assert.equal(avatarManifest(join(outWith(t, {}), 'missing')), null);
});

test('the places are listed in the order they are tried', () => {
  assert.deepEqual(MANIFEST_PLACES, ['index.json', 'release/index.json', 'report.json']);
});
