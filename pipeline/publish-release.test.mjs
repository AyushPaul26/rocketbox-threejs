// node --test 'pipeline/*.test.mjs'
//
// scripts/publish-release.sh --dry-run on a fixture: a throwaway git
// repository with a small out/release/, its own `origin`, and a stand-in for
// `gh` first on PATH. Nothing here reaches GitHub, and a `gh release create`
// would be recorded and fail the test.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/publish-release.sh', import.meta.url));
const VERSION = '9.9.9';

// What the stand-in `gh` answers to `gh release view`.
const GH = {
  notFound: 'echo "release not found" >&2; exit 1',
  exists: 'echo "title: rocketbox-threejs"; exit 0',
  signedOut: 'echo "To get started with GitHub CLI, please run:  gh auth login" >&2; exit 4',
  offline: 'echo "error connecting to api.github.com" >&2; exit 1',
};

// The throwaway repository reads no git settings of the developer or the
// machine (signing, hooks, templates, a default branch), nor the repository
// the tests are started from.
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
for (const name of Object.keys(ENV)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|CONFIG_COUNT|CONFIG_PARAMETERS)$/.test(name)) delete ENV[name];

function git(cwd, ...argv) {
  const res = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...argv], { cwd, encoding: 'utf8', env: ENV });
  assert.equal(res.status, 0, `git ${argv.join(' ')}: ${res.stderr}`);
}

// A release of one avatar at one level, complete unless `index` or `report` say otherwise.
function fixture(t, { index = {}, report = {}, changelogLink = true } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'rocketbox-release-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = join(tmp, 'repo');
  const release = join(root, 'out', 'release');
  mkdirSync(release, { recursive: true });
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'src'));
  cpSync(SCRIPT, join(root, 'scripts', 'publish-release.sh'));
  for (const dir of ['', 'src']) writeFileSync(join(root, dir, 'package.json'), JSON.stringify({ version: VERSION }));
  const link = changelogLink ? `\n[${VERSION}]: https://example.invalid/releases/tag/v${VERSION}\n` : '';
  writeFileSync(join(root, 'CHANGELOG.md'), `# Changelog\n\n## [${VERSION}] - 2026-01-01\n\n- A fixture.\n${link}`);
  writeFileSync(join(root, '.gitignore'), 'out/\n');

  const archive = (part, entries) => {
    const file = `rocketbox-threejs-${part}.zip`;
    const data = `not really a zip: ${part}`;
    writeFileSync(join(release, file), data);
    return { file, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), entries };
  };
  const full = {
    version: VERSION,
    levels: { mid: {} },
    archives: { mid: archive('mid', 1), thumbs: archive('thumbs', 1), animations: archive('animations', 2) },
    animations: { archive: 'rocketbox-threejs-animations.zip', clips: [{ name: 'idle' }], files: [{ file: 'rocketbox-anims-female.glb' }] },
    avatars: [{ id: 'Female_Adult_01', levels: { mid: { bytes: 100 } } }],
  };
  writeFileSync(join(release, 'index.json'), JSON.stringify({ ...full, ...index }));
  writeFileSync(join(root, 'out', 'report.json'), JSON.stringify({
    avatars: [{ name: 'Female_Adult_01', lods: { mid: { bytes: 100 } } }], failed: [], ...report,
  }));

  git(tmp, 'init', '--quiet', '--bare', 'origin.git');
  git(root, 'init', '--quiet', '--initial-branch', 'main');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'Fixture');
  git(root, 'remote', 'add', 'origin', join(tmp, 'origin.git'));
  git(root, 'push', '--quiet', 'origin', 'main');
  return { tmp, root };
}

function dryRun({ tmp, root }, gh = GH.notFound) {
  const bin = join(tmp, 'bin');
  const created = join(tmp, 'gh-release-create.txt');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash
if [[ "$1 $2" == "release view" ]]; then ${gh}; fi
echo "$*" >> ${JSON.stringify(created)}
exit 1
`);
  chmodSync(join(bin, 'gh'), 0o755);
  const res = spawnSync('bash', [join(root, 'scripts', 'publish-release.sh'), '--dry-run'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...ENV, PATH: `${bin}${delimiter}${ENV.PATH}` },
  });
  assert.ok(!existsSync(created), 'a dry run must not call gh for anything but `release view`');
  return { status: res.status, text: `${res.stdout}${res.stderr}` };
}

test('a dry run of a complete release passes and exits 0', (t) => {
  const res = dryRun(fixture(t));
  assert.equal(res.status, 0, res.text);
  assert.doesNotMatch(res.text, /FAIL/);
  assert.match(res.text, /ok {4}1 avatars in index\.json and report\.json/);
  assert.match(res.text, /ok {4}CHANGELOG\.md has a link for \[9\.9\.9\]/);
  assert.match(res.text, /ok {4}no release v9\.9\.9 yet/);
  assert.match(res.text, /Dry run: nothing created\./);
});

test('a newest changelog heading without a link definition fails the dry run', (t) => {
  const res = dryRun(fixture(t, { changelogLink: false }));
  assert.equal(res.status, 1, res.text);
  assert.match(res.text, /FAIL {2}CHANGELOG\.md has no link definition for \[9\.9\.9\]/);
});

test('a dry run with a failed check exits 1', (t) => {
  const res = dryRun(fixture(t, { index: { version: '0.0.1' } }));
  assert.equal(res.status, 1, res.text);
  assert.match(res.text, /FAIL {2}index\.json says 0\.0\.1, package\.json 9\.9\.9/);
  assert.match(res.text, /Dry run: nothing created\. Fix the \d+ failed check\(s\) first\./);
});

test('a release without archives or avatars fails the dry run', (t) => {
  const res = dryRun(fixture(t, { index: { levels: {}, archives: {}, animations: {}, avatars: [] }, report: { avatars: [] } }));
  assert.equal(res.status, 1, res.text);
  assert.match(res.text, /FAIL {2}index\.json lists no levels/);
  assert.match(res.text, /FAIL {2}index\.json lists no avatars/);
  assert.doesNotMatch(res.text, /ok {4}0 avatars/);
});

test('an avatar count of 0 fails even when index.json and report.json agree', (t) => {
  const res = dryRun(fixture(t, { index: { avatars: [] }, report: { avatars: [] } }));
  assert.equal(res.status, 1, res.text);
  assert.match(res.text, /FAIL {2}index\.json lists no avatars/);
});

test('an existing release fails the dry run', (t) => {
  const res = dryRun(fixture(t), GH.exists);
  assert.equal(res.status, 1, res.text);
  assert.match(res.text, /FAIL {2}release v9\.9\.9 already exists/);
});

test('a gh error other than "release not found" fails the check', (t) => {
  for (const gh of [GH.signedOut, GH.offline]) {
    const res = dryRun(fixture(t), gh);
    assert.equal(res.status, 1, res.text);
    assert.match(res.text, /FAIL {2}could not ask GitHub for release v9\.9\.9: /);
    assert.doesNotMatch(res.text, /no release v9\.9\.9 yet/);
  }
});
