// node --test 'pipeline/*.test.mjs'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { animationFiles, verify } from './download-anims.mjs';

const clip = { source: 'walk_neutral_01', name: 'walk', category: 'walk', loop: true };
const entry = (id, over = {}) => ({ id, file: `${id}.max.fbx`, size: 3, sha: 'x', ...over });
const catalogue = (variant = 'xy', folder = 'Assets/Animations/all_animations_max_motextr_xy', over = {}) => ({
  variants: [
    { variant, folder, files: [entry('f_walk_neutral_01', over), entry('m_walk_neutral_01', over)] },
  ],
});

test('animationFiles lays the files out under cache/Animations with their hashes', () => {
  const files = animationFiles([clip], catalogue());
  assert.equal(files.length, 2);
  assert.match(files[0].local, /cache[/\\]Animations[/\\]xy[/\\]f_walk_neutral_01\.max\.fbx$/);
  assert.deepEqual(files[0].hash, { algorithm: 'sha1', expected: 'x', git: true });
});

test('animationFiles refuses names that would leave cache/Animations', () => {
  assert.throws(() => animationFiles([clip], catalogue('../xy')), /invalid animation variant/);
  assert.throws(() => animationFiles([clip], catalogue('xy', 'Assets/Animations/../../etc')), /unexpected animation folder/);
  assert.throws(() => animationFiles([clip], catalogue('xy', undefined, { file: '../../evil.fbx' })), /unexpected file name/);
  assert.throws(() => animationFiles([{ ...clip, source: '../walk' }], catalogue()), /invalid animation id/);
});

test('verify checks the size and the git blob sha1', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'anims-'));
  try {
    const path = join(dir, 'a.fbx');
    const data = Buffer.from('FBX');
    writeFileSync(path, data);
    const sha = createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
    const file = { remote: 'a.fbx', size: 3, hash: { algorithm: 'sha1', expected: sha, git: true } };
    await verify(path, file);
    writeFileSync(path, Buffer.from('FBY'));
    await assert.rejects(verify(path, file), /sha1 .* expected/);
    await assert.rejects(verify(path, { ...file, size: 4 }), /size 3, expected 4/);
    await assert.rejects(verify(path, { ...file, hash: null }), /no content hash/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
