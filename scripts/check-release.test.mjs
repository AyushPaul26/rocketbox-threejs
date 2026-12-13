// node --test scripts/check-release.test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { changelogLinks, changelogVersions, checkRelease, dependencyShape, failed, parseArgs, publishedVersions, readRepo, report } from './check-release.mjs';

const SCRIPT = fileURLToPath(new URL('./check-release.mjs', import.meta.url));
const tmp = mkdtempSync(path.join(tmpdir(), 'check-release-test-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const CHANGELOG = `# Changelog

## [Unreleased]

## [1.2.3] - 2026-12-13

### Fixed

- Something.

## [1.2.2] - 2026-12-01

[Unreleased]: https://github.com/o/r/compare/v1.2.3...HEAD
[1.2.3]: https://github.com/o/r/compare/v1.2.2...v1.2.3
[1.2.2]: https://github.com/o/r/releases/tag/v1.2.2
`;

/**
 * A fixture repository at 1.2.3, written to a new directory. `examples` maps
 * an example's name to the rocketbox-threejs spec in its package.json (null:
 * no such dependency); `edit` changes the files before they are written.
 */
function fixture({ examples = { pinned: '1.2.2' }, edit = () => {} } = {}) {
  const files = {
    'package.json': { name: 'rocketbox-threejs-repo', version: '1.2.3', workspaces: ['src'] },
    'src/package.json': { name: 'rocketbox-threejs', version: '1.2.3' },
    'package-lock.json': {
      name: 'rocketbox-threejs-repo',
      version: '1.2.3',
      lockfileVersion: 3,
      packages: {
        '': { name: 'rocketbox-threejs-repo', version: '1.2.3' },
        'node_modules/rocketbox-threejs': { resolved: 'src', link: true },
        src: { name: 'rocketbox-threejs', version: '1.2.3' },
      },
    },
    'CHANGELOG.md': CHANGELOG,
    'examples/README.md': 'The examples.\n',
    'examples/plain-html/index.html': '<!doctype html>\n',
  };
  for (const [name, spec] of Object.entries(examples)) {
    files[`examples/${name}/package.json`] = { name, private: true, dependencies: { three: '0.187.0', ...(spec === null ? {} : { 'rocketbox-threejs': spec }) } };
    if (spec === null) continue;
    const local = spec.startsWith('file:');
    files[`examples/${name}/package-lock.json`] = {
      name,
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { 'rocketbox-threejs': spec } },
        'node_modules/rocketbox-threejs': local ? { resolved: '../../src', link: true } : { version: spec, resolved: `https://registry.npmjs.org/rocketbox-threejs/-/rocketbox-threejs-${spec}.tgz` },
      },
    };
  }
  edit(files);
  const root = mkdtempSync(path.join(tmp, 'repo-'));
  for (const [file, content] of Object.entries(files)) {
    if (content === undefined) continue;
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n');
  }
  return root;
}

const PUBLISHED = ['1.2.0', '1.2.2'];
const check = (options, given = { tag: 'v1.2.3', published: PUBLISHED }) => checkRelease(readRepo(fixture(options)), given);
const failures = (options, given) => failed(check(options, given)).map((line) => line.text);

test('changelogVersions lists the headings, newest first, without Unreleased', () => {
  assert.deepEqual(changelogVersions(CHANGELOG), ['1.2.3', '1.2.2']);
  assert.deepEqual(changelogVersions('# Changelog\n\n## [Unreleased]\n\n### [9.9.9]\n'), []);
});

test('changelogLinks reads the link definitions', () => {
  assert.deepEqual(Object.keys(changelogLinks(CHANGELOG)), ['Unreleased', '1.2.3', '1.2.2']);
  assert.equal(changelogLinks(CHANGELOG)['1.2.3'], 'https://github.com/o/r/compare/v1.2.2...v1.2.3');
  assert.deepEqual(changelogLinks('See [1.2.3]: it is good.\n'), {}, 'only at the start of a line');
});

test('dependencyShape tells a link, an exact pin and a range apart', () => {
  assert.equal(dependencyShape(undefined), 'none');
  assert.equal(dependencyShape('file:../../src'), 'local');
  assert.equal(dependencyShape('link:../../src'), 'local');
  assert.equal(dependencyShape('workspace:*'), 'local');
  assert.equal(dependencyShape('0.1.2'), 'pinned');
  assert.equal(dependencyShape('1.0.0-rc.1'), 'pinned');
  for (const range of ['^0.1.2', '~0.1.2', '>=0.1.0', 'latest', '*', '0.1', '0.1.x']) assert.equal(dependencyShape(range), 'range', range);
});

test('a consistent repository passes, with the tag and without', () => {
  assert.deepEqual(failures(), []);
  const untagged = check({}, { tag: null, published: PUBLISHED });
  assert.deepEqual(failed(untagged), []);
  assert.ok(untagged.some((line) => line.ok === 'skip' && /no tag given/.test(line.text)));
  assert.match(report(check()), /^ {2}ok {4}the tag v1\.2\.3 is v1\.2\.3$/m);
});

test('the tag must be v<version>: the v0.1.1 case, tag ahead of the files', () => {
  assert.deepEqual(failures({}, { tag: 'v1.2.4', published: PUBLISHED }), ['the tag is v1.2.4, the files say v1.2.3']);
});

test('src/package.json left behind is reported', () => {
  const texts = failures({ edit: (f) => (f['src/package.json'].version = '1.2.2') });
  assert.deepEqual(texts, ['src/package.json says 1.2.2, package.json 1.2.3']);
});

test('a stale lockfile is reported, part by part', () => {
  assert.deepEqual(failures({ edit: (f) => (f['package-lock.json'].version = '1.2.2') }), ['package-lock.json says 1.2.2, package.json 1.2.3']);
  assert.deepEqual(failures({ edit: (f) => (f['package-lock.json'].packages[''].version = '1.2.2') }), [
    'package-lock.json, the root package, says 1.2.2, package.json 1.2.3',
  ]);
  assert.deepEqual(failures({ edit: (f) => (f['package-lock.json'].packages.src.version = '1.2.2') }), [
    'package-lock.json, the src workspace, says 1.2.2, package.json 1.2.3',
  ]);
});

test('a changelog without the new heading is reported', () => {
  const texts = failures({ edit: (f) => (f['CHANGELOG.md'] = f['CHANGELOG.md'].replace('## [1.2.3] - 2026-12-13\n', '')) });
  assert.deepEqual(texts, [
    'CHANGELOG.md: the newest heading is [1.2.2], package.json says 1.2.3',
    'CHANGELOG.md: the [Unreleased] link must end in /compare/v1.2.2...HEAD: https://github.com/o/r/compare/v1.2.3...HEAD',
  ]);
});

test('a heading without a link definition is reported, and a link to another tag too', () => {
  const noLink = failures({ edit: (f) => (f['CHANGELOG.md'] = f['CHANGELOG.md'].replace(/^\[1\.2\.3\]: .*\n/m, '')) });
  assert.deepEqual(noLink, ['CHANGELOG.md: [1.2.3] has no link definition (a line "[1.2.3]: <url>" at the end)']);
  const wrong = failures({ edit: (f) => (f['CHANGELOG.md'] = f['CHANGELOG.md'].replace('v1.2.2...v1.2.3', 'v1.2.1...v1.2.2')) });
  assert.equal(wrong.length, 1);
  assert.match(wrong[0], /the link of \[1\.2\.3\] does not end in v1\.2\.3/);
});

test('the [Unreleased] link must compare from the newest version tag', () => {
  assert.ok(check().some((line) => line.ok === true && line.text === 'CHANGELOG.md: [Unreleased] compares from v1.2.3'));
  // The defect of 0.1.2: the release was added, the Unreleased link still started at the one before.
  const stale = failures({ edit: (f) => (f['CHANGELOG.md'] = f['CHANGELOG.md'].replace('compare/v1.2.3...HEAD', 'compare/v1.2.2...HEAD')) });
  assert.deepEqual(stale, ['CHANGELOG.md: the [Unreleased] link must end in /compare/v1.2.3...HEAD: https://github.com/o/r/compare/v1.2.2...HEAD']);
  const none = failures({ edit: (f) => (f['CHANGELOG.md'] = f['CHANGELOG.md'].replace(/^\[Unreleased\]: .*\n/m, '')) });
  assert.deepEqual(none, ['CHANGELOG.md: [Unreleased] has no link definition']);
  const noHeading = check({ edit: (f) => (f['CHANGELOG.md'] = f['CHANGELOG.md'].replace('## [Unreleased]\n', '').replace(/^\[Unreleased\]: .*\n/m, '')) });
  assert.deepEqual(failed(noHeading), [], 'a changelog without the heading needs no link');
  assert.ok(!noHeading.some((line) => /Unreleased/.test(line.text)));
});

test('--files-only: src/package.json may lag, and the output says it was not compared', () => {
  const behind = (f) => {
    f['src/package.json'].version = '1.2.2';
    f['package-lock.json'].packages.src.version = '1.2.2';
  };
  assert.deepEqual(failures({ edit: behind }), ['src/package.json says 1.2.2, package.json 1.2.3', 'package-lock.json, the src workspace, says 1.2.2, package.json 1.2.3']);
  const lines = check({ edit: behind }, { tag: 'v1.2.3', published: PUBLISHED, filesOnly: true });
  assert.deepEqual(failed(lines), []);
  const note = lines.find((line) => /files-only release/.test(line.text));
  assert.equal(note.ok, 'skip');
  assert.equal(note.text, 'files-only release: src/package.json is 1.2.2, not compared with 1.2.3; no npm package 1.2.3 comes of this release');
  assert.ok(lines.some((line) => line.text === 'package-lock.json, the src workspace, 1.2.2'));
});

test('--files-only still wants the root version, the tag and a lockfile in step with src/package.json', () => {
  const given = { tag: 'v1.2.3', published: PUBLISHED, filesOnly: true };
  assert.deepEqual(failures({ edit: (f) => (f['src/package.json'].version = '1.2.2') }, given), ['package-lock.json, the src workspace, says 1.2.3, src/package.json 1.2.2']);
  assert.deepEqual(failures({ edit: (f) => (f['package-lock.json'].version = '1.2.2') }, given), ['package-lock.json says 1.2.2, package.json 1.2.3']);
  assert.deepEqual(failures({}, { ...given, tag: 'v1.2.4' }), ['the tag is v1.2.4, the files say v1.2.3']);
  assert.deepEqual(failures({}, given), [], 'equal versions pass with the flag too');
});

test('missing files are failures, not crashes', () => {
  const texts = failures({
    edit: (f) => {
      f['CHANGELOG.md'] = undefined;
      f['package-lock.json'] = undefined;
      f['src/package.json'] = undefined;
    },
  });
  assert.deepEqual(texts, ['src/package.json is missing', 'package-lock.json is missing', 'CHANGELOG.md is missing']);
});

test('examples: a link to src/ passes without the registry (the shape before the pin)', () => {
  const lines = check({ examples: { a: 'file:../../src', b: 'file:../../src' } }, { tag: 'v1.2.3', published: null });
  assert.deepEqual(failed(lines), []);
  assert.equal(lines.filter((line) => /uses the repository's own copy \(file:\.\.\/\.\.\/src\)/.test(line.text)).length, 2);
});

test('examples: a pinned published version passes, with its lockfile', () => {
  const lines = check({ examples: { a: '1.2.2', b: '1.2.0', plain: null } });
  assert.deepEqual(failed(lines), []);
  assert.ok(lines.some((line) => line.text === 'examples/a pins 1.2.2, which is published'));
  assert.ok(lines.some((line) => line.text === 'examples/b/package-lock.json has 1.2.0'));
  assert.ok(!lines.some((line) => /examples\/plain/.test(line.text)), 'an example without the dependency is left alone');
});

test('examples: a pin that is not on npm is reported (the version being released, say)', () => {
  assert.deepEqual(failures({ examples: { a: '1.2.2', b: '1.2.3' } }), ['examples/b pins 1.2.3, which is not on npm (published: 1.2.0, 1.2.2)']);
});

test('examples: a range is not a pin', () => {
  assert.deepEqual(failures({ examples: { a: '^1.2.2' } }), ['examples/a depends on rocketbox-threejs "^1.2.2": pin an exact published version']);
});

test('examples: a lockfile that still links src/ or holds another version is reported', () => {
  const linked = failures({ examples: { a: '1.2.2' }, edit: (f) => (f['examples/a/package-lock.json'].packages['node_modules/rocketbox-threejs'] = { resolved: '../../src', link: true }) });
  assert.deepEqual(linked, ['examples/a/package-lock.json has a link to ../../src, package.json pins 1.2.2']);
  const other = failures({ examples: { a: '1.2.2' }, edit: (f) => (f['examples/a/package-lock.json'].packages['node_modules/rocketbox-threejs'].version = '1.2.0') });
  assert.deepEqual(other, ['examples/a/package-lock.json has 1.2.0, package.json pins 1.2.2']);
});

test('examples: offline, a pin is skipped, not passed', () => {
  const lines = check({ examples: { a: '9.9.9' } }, { tag: null, published: null });
  assert.deepEqual(failed(lines), []);
  assert.ok(lines.some((line) => line.ok === 'skip' && /examples\/a pins 9\.9\.9: not looked up/.test(line.text)));
});

test('parseArgs reads the options and refuses a tag that is not v<version>', () => {
  assert.deepEqual(parseArgs([]), { tag: null, root: null, registry: 'https://registry.npmjs.org', offline: false, filesOnly: false, lines: false });
  assert.equal(parseArgs(['--files-only']).filesOnly, true);
  assert.equal(parseArgs(['--lines']).lines, true);
  assert.equal(parseArgs(['--tag', 'v1.2.3']).tag, 'v1.2.3');
  assert.equal(parseArgs(['--tag', 'v1.0.0-rc.1']).tag, 'v1.0.0-rc.1');
  assert.equal(parseArgs([], { RELEASE_TAG: 'v2.0.0' }).tag, 'v2.0.0');
  assert.equal(parseArgs([], { RELEASE_TAG: '' }).tag, null);
  assert.equal(parseArgs(['--offline', '--root', '/x']).offline, true);
  for (const tag of ['1.2.3', 'v1.2', 'vv1.2.3', 'v1.2.3; rm -rf /', 'release-1']) assert.match(parseArgs(['--tag', tag]).error, /is not a release tag/, tag);
  assert.match(parseArgs(['--tag']).error, /needs a value/);
  assert.match(parseArgs(['--nope']).error, /unknown option/);
});

// The command itself, against a registry on localhost.
let server;
let registry;
before(async () => {
  server = createServer((request, response) => {
    if (request.url === '/rocketbox-threejs') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ name: 'rocketbox-threejs', versions: { '1.2.0': {}, '1.2.2': {} } }));
    } else {
      response.statusCode = request.url === '/broken/rocketbox-threejs' ? 500 : 404;
      response.end('{}');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  registry = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

function cli(args, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { PATH: process.env.PATH, ...env } });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (out += chunk));
    child.on('close', (code) => resolve({ code, out }));
  });
}

test('publishedVersions reads the registry; an unknown package has none; an error throws', async () => {
  assert.deepEqual(await publishedVersions(registry), ['1.2.0', '1.2.2']);
  assert.deepEqual(await publishedVersions(`${registry}/missing/`), []);
  await assert.rejects(publishedVersions(`${registry}/broken`), /HTTP 500/);
});

test('command: exit 0 on a consistent repository with its tag', async () => {
  const { code, out } = await cli(['--root', fixture(), '--tag', 'v1.2.3', '--registry', registry]);
  assert.equal(code, 0, out);
  assert.match(out, /Release check for v1\.2\.3/);
  assert.match(out, /examples\/pinned pins 1\.2\.2, which is published/);
  assert.match(out, /Everything agrees\./);
});

test('command: exit 1 when the tag is ahead of src/package.json, with the tag from RELEASE_TAG', async () => {
  const root = fixture({
    edit: (f) => {
      f['src/package.json'].version = '1.2.2';
      f['package-lock.json'].packages.src.version = '1.2.2';
    },
  });
  const summary = path.join(root, 'summary.md');
  const { code, out } = await cli(['--root', root, '--registry', registry], { RELEASE_TAG: 'v1.2.3', GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary });
  assert.equal(code, 1, out);
  assert.match(out, /FAIL {2}src\/package\.json says 1\.2\.2, package\.json 1\.2\.3/);
  assert.match(out, /::error title=Release check for v1\.2\.3::src\/package\.json says 1\.2\.2/);
  assert.match(out, /2 check\(s\) failed\./);
  assert.match(readFileSync(summary, 'utf8'), /### Release check for v1\.2\.3[\s\S]*2 check\(s\) failed\./);
});

test('command: exit 1 on an unpublished pin and when the registry cannot be asked', async () => {
  const unpublished = await cli(['--root', fixture({ examples: { a: '1.2.3' } }), '--registry', registry]);
  assert.equal(unpublished.code, 1, unpublished.out);
  assert.match(unpublished.out, /examples\/a pins 1\.2\.3, which is not on npm/);
  const down = await cli(['--root', fixture(), '--registry', `${registry}/broken`]);
  assert.equal(down.code, 1, down.out);
  assert.match(down.out, /could not ask the registry for the published versions: .*HTTP 500/);
});

test('command: --offline skips the registry; linked examples never ask it', async () => {
  const offline = await cli(['--root', fixture(), '--offline', '--registry', 'http://127.0.0.1:9']);
  assert.equal(offline.code, 0, offline.out);
  assert.match(offline.out, /skip {2}examples\/pinned pins 1\.2\.2: not looked up on npm/);
  const linked = await cli(['--root', fixture({ examples: { a: 'file:../../src' } }), '--registry', 'http://127.0.0.1:9']);
  assert.equal(linked.code, 0, linked.out);
});

test('command: exit 2 on a bad tag or option', async () => {
  assert.equal((await cli(['--tag', '1.2.3'])).code, 2);
  assert.equal((await cli(['--frobnicate'])).code, 2);
});

test('command: --lines prints the check lines alone, with the same exit code', async () => {
  const good = await cli(['--root', fixture(), '--tag', 'v1.2.3', '--registry', registry, '--lines']);
  assert.equal(good.code, 0, good.out);
  assert.doesNotMatch(good.out, /Release check|Everything agrees/);
  for (const line of good.out.trimEnd().split('\n')) assert.match(line, /^ {2}(ok {4}|skip {2})/);
  const bad = await cli(['--root', fixture(), '--tag', 'v1.2.4', '--registry', registry, '--lines']);
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /^ {2}FAIL {2}the tag is v1\.2\.4, the files say v1\.2\.3$/m);
});

test('command: --files-only passes a lagging src/package.json and says so', async () => {
  const root = fixture({
    edit: (f) => {
      f['src/package.json'].version = '1.2.2';
      f['package-lock.json'].packages.src.version = '1.2.2';
    },
  });
  assert.equal((await cli(['--root', root, '--tag', 'v1.2.3', '--registry', registry])).code, 1);
  const { code, out } = await cli(['--root', root, '--tag', 'v1.2.3', '--registry', registry, '--files-only']);
  assert.equal(code, 0, out);
  assert.match(out, /skip {2}files-only release: src\/package\.json is 1\.2\.2, not compared with 1\.2\.3/);
});

test('command: it runs when started through a symlinked path', async () => {
  const link = path.join(tmp, 'linked-scripts');
  symlinkSync(path.dirname(SCRIPT), link, 'dir');
  const res = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(link, 'check-release.mjs'), '--root', fixture(), '--tag', 'v1.2.3', '--registry', registry]);
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.on('close', (code) => resolve({ code, out }));
  });
  assert.equal(res.code, 0, res.out);
  assert.match(res.out, /Everything agrees\./, 'a silent exit 0 would pass a release unchecked');
});
