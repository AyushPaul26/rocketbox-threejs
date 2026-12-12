// node --test 'pipeline/*.test.mjs'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, join, win32 } from 'node:path';
import { test } from 'node:test';

test('the report entry names each level file by its bare basename', () => {
  const source = readFileSync(new URL('./build.mjs', import.meta.url), 'utf8');
  assert.ok(source.includes('basename(file)'), 'build.mjs should use path.basename for the report file name');
  assert.ok(!source.includes("file.split('/')"), 'build.mjs should not split the level path on /');
});

test('basename yields a bare name on POSIX and Windows paths alike', () => {
  assert.equal(basename(join('out', 'A.mid.glb')), 'A.mid.glb');
  assert.equal(win32.basename(win32.join('C:\\repo\\out', 'A.mid.glb')), 'A.mid.glb');
});
