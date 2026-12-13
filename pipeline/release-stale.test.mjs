// node --test 'pipeline/*.test.mjs'
//
// scripts/publish-release.sh --dry-run refuses a report with stale avatars.
// The fixture is a throwaway git repository without a remote; only the stale
// check's own line is asserted. No `gh` is called for more than `release view`
// in a dry run, and a stand-in on PATH answers that.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/publish-release.sh', import.meta.url));
// The developer's own git settings (signing, hooks, templates) stay out of it.
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
delete ENV.GIT_DIR;
delete ENV.GIT_WORK_TREE;

function dryRun(t, stale) {
  const root = mkdtempSync(join(tmpdir(), 'rocketbox-stale-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['scripts', 'src', 'bin', join('out', 'release')]) mkdirSync(join(root, dir), { recursive: true });
  cpSync(SCRIPT, join(root, 'scripts', 'publish-release.sh'));
  for (const dir of ['', 'src']) writeFileSync(join(root, dir, 'package.json'), JSON.stringify({ version: '9.9.9' }));
  writeFileSync(join(root, 'CHANGELOG.md'), '## [9.9.9]\n\n- A fixture.\n');
  writeFileSync(join(root, '.gitignore'), 'out/\nbin/\n');
  writeFileSync(join(root, 'out', 'release', 'index.json'), JSON.stringify({
    version: '9.9.9', levels: {}, archives: {}, avatars: [{ id: 'Female_Adult_01', levels: {} }],
  }));
  writeFileSync(join(root, 'out', 'report.json'), JSON.stringify({
    avatars: [{ name: 'Female_Adult_01', lods: {} }], failed: [], ...(stale ? { stale } : {}),
  }));
  writeFileSync(join(root, 'bin', 'gh'), '#!/usr/bin/env bash\necho "release not found" >&2\nexit 1\n');
  chmodSync(join(root, 'bin', 'gh'), 0o755);
  for (const argv of [['init', '--quiet', '--initial-branch', 'main'], ['add', '.'], ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '-m', 'Fixture']]) {
    const res = spawnSync('git', argv, { cwd: root, encoding: 'utf8', env: ENV });
    assert.equal(res.status, 0, res.stderr);
  }
  const res = spawnSync('bash', [join(root, 'scripts', 'publish-release.sh'), '--dry-run'], {
    cwd: root, encoding: 'utf8', env: { ...ENV, PATH: `${join(root, 'bin')}${delimiter}${ENV.PATH}` },
  });
  return `${res.stdout}${res.stderr}`;
}

test('the release dry run fails a report with stale avatars, and names them', (t) => {
  const text = dryRun(t, [
    { name: 'Female_Adult_01', stage: 'blender', reason: 'Blender exited with 1' },
    { name: 'Male_Adult_01', stage: 'optimise', reason: 'its levels are older than out/raw/Male_Adult_01.glb' },
  ]);
  assert.match(text, /FAIL {2}report\.json lists stale avatars .*: Female_Adult_01, Male_Adult_01/);
});

test('the release dry run accepts a report without stale avatars, also one written before the list existed', (t) => {
  for (const stale of [[], null]) {
    const text = dryRun(t, stale);
    assert.match(text, /ok {4}no stale avatars in report\.json/);
    assert.doesNotMatch(text, /stale avatars \(/);
  }
});
