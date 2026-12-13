// Tests of scripts/check-live.mjs against a local stub of the site and of
// the GitHub API: node --test 'scripts/*.test.mjs'

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { exampleLinks, main, summary } from './check-live.mjs';

const GLB = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(60, 1)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(20, 2)]);
const CLIPS_INDEX = Buffer.from(JSON.stringify({ clips: [{ name: 'idle' }] }));

/** A healthy site and release; each test breaks one thing. */
function healthy() {
  const index = {
    version: '1.2.3',
    levels: { mid: {}, low: {} },
    archives: {
      mid: { file: 'pack-mid.zip', bytes: 1000 },
      low: { file: 'pack-low.zip', bytes: 500 },
      thumbs: { file: 'pack-thumbs.zip', bytes: 50 },
      animations: { file: 'pack-animations.zip', bytes: 70 },
    },
    animations: {
      files: [
        { file: 'anims-female.glb', bytes: GLB.length },
        { file: 'anims-male.glb', bytes: GLB.length },
        { file: 'index.json', bytes: CLIPS_INDEX.length },
      ],
    },
    avatars: [{ id: 'Person_01', thumbnail: { file: 'thumbs/Person_01.webp', bytes: WEBP.length }, levels: { mid: { file: 'Person_01.mid.glb', bytes: GLB.length } } }],
  };
  const html = (body = '') => ({ type: 'text/html; charset=utf-8', body: `<!doctype html><title>x</title>${body}` });
  return {
    index,
    site: {
      '/': html('<a href="./examples/plain/?base=../../">Open live</a> <a href="./examples/react/">Open live</a> <a href="https://github.com/o/r/tree/main/examples/plain">Source</a>'),
      '/index.json': { type: 'application/json; charset=utf-8', json: () => index },
      '/Person_01.mid.glb': { type: 'model/gltf-binary', body: GLB },
      '/thumbs/Person_01.webp': { type: 'image/webp', body: WEBP },
      '/animations/anims-female.glb': { type: 'model/gltf-binary', body: GLB },
      '/animations/anims-male.glb': { type: 'model/gltf-binary', body: GLB },
      '/animations/index.json': { type: 'application/json; charset=utf-8', body: CLIPS_INDEX },
      '/examples/plain/': html(),
      '/examples/react/': html(),
      '/examples/extra/': html(),
    },
    release: {
      tag_name: 'v1.2.3',
      published_at: '2026-01-01T00:00:00Z',
      html_url: 'https://github.example/o/r/releases/tag/v1.2.3',
      assets: [
        { name: 'index.json', size: 9, state: 'uploaded' },
        { name: 'report.json', size: 9, state: 'uploaded' },
        { name: 'pack-mid.zip', size: 1000, state: 'uploaded' },
        { name: 'pack-low.zip', size: 500, state: 'uploaded' },
        { name: 'pack-thumbs.zip', size: 50, state: 'uploaded' },
        { name: 'pack-animations.zip', size: 70, state: 'uploaded' },
      ],
    },
    releaseStatus: 200,
    // examples/ at the release's tag, and the runs of the Pages workflow
    examplesAtTag: [
      { name: 'README.md', type: 'file' },
      { name: 'plain', type: 'dir' },
      { name: 'react', type: 'dir' },
    ],
    pagesRuns: [{ status: 'completed', conclusion: 'success', html_url: 'https://github.example/o/r/actions/runs/1' }],
  };
}

describe('the live check', () => {
  let server;
  let origin;
  let world;
  let requests;
  let dir;

  before(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'check-live-'));
    server = createServer((req, res) => {
      requests.push({ url: req.url, authorization: req.headers.authorization });
      if (req.url === '/api/repos/o/r/releases/latest') {
        res.writeHead(world.releaseStatus, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(world.release));
        return;
      }
      if (req.url === '/api/repos/o/r/contents/examples?ref=v1.2.3' || req.url === '/api/repos/o/r/contents/examples?ref=v1.3.0') {
        const found = world.examplesAtTag !== null;
        res.writeHead(found ? 200 : 404, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(found ? world.examplesAtTag : { message: 'Not Found' }));
        return;
      }
      if (req.url === '/api/repos/o/r/actions/workflows/pages.yml/runs?per_page=10') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ workflow_runs: world.pagesRuns }));
        return;
      }
      const entry = req.url.startsWith('/site') ? world.site[req.url.slice('/site'.length)] : undefined;
      if (!entry) {
        // like GitHub Pages: a 404 page
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end('<h1>404</h1>');
        return;
      }
      res.writeHead(entry.status ?? 200, { 'content-type': entry.type }).end(entry.json ? JSON.stringify(entry.json()) : entry.body);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    world = healthy();
    requests = [];
  });

  let runs = 0;
  /** Runs the command line against the stub; returns the exit code, the output and the job summary. */
  async function run({ examples = 'plain,react', env = {}, site = `${origin}/site/`, now = Date.parse('2026-02-01T00:00:00Z') } = {}) {
    runs += 1;
    const file = path.join(dir, `summary-${runs}.md`);
    let out = '';
    let err = '';
    const code = await main(['--site', site, '--api', `${origin}/api`, '--repo', 'o/r', ...(examples === null ? [] : ['--examples', examples]), '--summary', file], {
      stdout: { write: (s) => (out += s) },
      stderr: { write: (s) => (err += s) },
      env,
      now,
      retryDelayMs: 1,
      timeoutMs: 2000,
    });
    let text = '';
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      // no summary written
    }
    return { code, out, err, summary: text };
  }
  /** The failing rows of the summary, as "check | URL without the origin | problem". */
  const failures = (result) =>
    result.summary
      .split('<details>')[0]
      .split('\n')
      .filter((l) => l.startsWith('| ') && !l.startsWith('| Check') && !l.startsWith('| ---'))
      .map((l) => l.slice(2, -2).replaceAll(origin, ''));

  test('a healthy site and release pass, and every file is requested', async () => {
    const result = await run();
    assert.equal(result.code, 0, result.err);
    assert.match(result.summary, /^### Live check: passed/);
    assert.deepEqual(requests.map((r) => r.url).sort(), ['/api/repos/o/r/releases/latest', '/site/', '/site/Person_01.mid.glb', '/site/animations/anims-female.glb', '/site/animations/anims-male.glb', '/site/animations/index.json', '/site/examples/plain/', '/site/examples/react/', '/site/index.json', '/site/thumbs/Person_01.webp']);
    assert.match(result.out, /12 checks passed/);
  });

  test('an example the home page links to is checked even when it is not expected, and the other way round', async () => {
    assert.equal((await run({ examples: 'extra' })).code, 0);
    assert.ok(requests.some((r) => r.url === '/site/examples/extra/') && requests.some((r) => r.url === '/site/examples/plain/'));
    const result = await run({ examples: 'plain,gone' });
    assert.equal(result.code, 1);
    assert.deepEqual(failures(result), ['example page (gone) | /site/examples/gone/ | HTTP 404']);
  });

  test('a missing avatar file fails, with its URL in the summary', async () => {
    delete world.site['/Person_01.mid.glb'];
    const result = await run();
    assert.equal(result.code, 1);
    assert.match(result.summary, /^### Live check: 1 of 12 checks failed/);
    assert.deepEqual(failures(result), ['avatar file (Person_01, mid) | /site/Person_01.mid.glb | HTTP 404']);
    assert.ok(result.err.includes(`FAIL avatar file (Person_01, mid): ${origin}/site/Person_01.mid.glb: HTTP 404`));
  });

  test('a 200 with the wrong content type fails: a page served in place of a file', async () => {
    world.site['/thumbs/Person_01.webp'] = { type: 'text/html; charset=utf-8', body: '<h1>soft 404</h1>' };
    world.site['/animations/anims-male.glb'] = { type: 'application/octet-stream', body: GLB };
    world.site['/index.json'].type = 'text/plain';
    const result = await run();
    assert.equal(result.code, 1);
    assert.deepEqual(failures(result), ['index.json | /site/index.json | content type "text/plain", expected application/json']);
    world.site['/index.json'].type = 'application/json';
    assert.deepEqual(failures(await run()), ['thumbnail (Person_01) | /site/thumbs/Person_01.webp | content type "text/html", expected image/webp', 'clip set (anims-male.glb) | /site/animations/anims-male.glb | content type "application/octet-stream", expected model/gltf-binary']);
  });

  test('a truncated file and a file that is not what its name says fail', async () => {
    world.site['/Person_01.mid.glb'].body = GLB.subarray(0, 40);
    world.site['/animations/anims-female.glb'].body = Buffer.alloc(GLB.length, 7);
    assert.deepEqual(failures(await run()), ['avatar file (Person_01, mid) | /site/Person_01.mid.glb | 40 bytes, index.json says 64', 'clip set (anims-female.glb) | /site/animations/anims-female.glb | not a glb file (wrong signature)']);
  });

  test('a home page that answers 500, and a missing example page', async () => {
    world.site['/'].status = 500;
    delete world.site['/examples/react/'];
    const result = await run();
    assert.equal(result.code, 1);
    assert.deepEqual(failures(result), ['home page | /site/ | HTTP 500', 'example page (react) | /site/examples/react/ | HTTP 404']);
    assert.equal(requests.filter((r) => r.url === '/site/').length, 3, 'a 500 is asked again');
  });

  test('an index.json that is not JSON, or lists nothing', async () => {
    world.site['/index.json'] = { type: 'application/json', body: '<html>' };
    assert.deepEqual(failures(await run()), ['index.json content | /site/index.json | not valid JSON']);
    world = healthy();
    world.index.avatars = [];
    assert.deepEqual(failures(await run()), ['index.json content | /site/index.json | no version or no avatars']);
    world = healthy();
    world.index.animations.files = [];
    assert.deepEqual(failures(await run()), ['clip set | /site/index.json | index.json lists no clip files (animations.files)']);
  });

  test('a site built from an older release', async () => {
    world.release.tag_name = 'v1.3.0';
    const result = await run();
    assert.equal(result.code, 1);
    assert.deepEqual(failures(result), ['site version | /site/index.json | index.json says version 1.2.3, the latest release is v1.3.0: run the Pages workflow']);
  });

  test('a site one release behind is tolerated while the release is younger than 30 minutes', async () => {
    world.release.tag_name = 'v1.3.0';
    world.release.published_at = '2026-02-01T00:00:00Z';
    // the new release's archives have other sizes than the ones the site still lists
    for (const a of world.release.assets) a.size += 1;
    const young = await run({ now: Date.parse('2026-02-01T00:29:00Z') });
    assert.equal(young.code, 0, young.err);
    assert.match(young.summary, /^### Live check: passed, the site is being rebuilt/);
    assert.ok(young.summary.includes('Not a failure yet: index.json says version 1.2.3, the latest release is v1.3.0; tolerated: the release is 29 min old, so the site is not rebuilt yet.'));
    assert.match(young.out, /^wait {2}site version: /m);
    const old = await run({ now: Date.parse('2026-02-01T00:31:00Z') });
    assert.equal(old.code, 1);
    assert.equal(failures(old)[0], 'site version | /site/index.json | index.json says version 1.2.3, the latest release is v1.3.0: run the Pages workflow');
  });

  test('a site one release behind is tolerated while the Pages workflow runs', async () => {
    world.release.tag_name = 'v1.3.0';
    for (const status of ['queued', 'in_progress']) {
      world.pagesRuns = [{ status, conclusion: null, html_url: 'https://github.example/o/r/actions/runs/7' }, ...healthy().pagesRuns];
      const result = await run();
      assert.equal(result.code, 0, result.err);
      assert.ok(result.summary.includes(`tolerated: a run of pages.yml is ${status.replace('_', ' ')} (https://github.example/o/r/actions/runs/7), so the site is not rebuilt yet.`), result.summary);
    }
    // a missing asset still fails while the site is rebuilt
    world.release.assets = world.release.assets.filter((a) => a.name !== 'pack-low.zip');
    assert.deepEqual(failures(await run()), ['release assets | https://github.example/o/r/releases/tag/v1.2.3 | pack-low.zip is missing']);
    // the runs are only asked for when the versions differ
    world = healthy();
    requests = [];
    await run();
    assert.equal(requests.some((r) => r.url.includes('/actions/')), false);
  });

  test('the examples expected are those at the release tag and those the home page links to', async () => {
    // "extra" is live and linked nowhere: not expected. "newer" is at the tag but not live: fails.
    assert.equal((await run({ examples: null })).code, 0);
    assert.deepEqual(requests.filter((r) => r.url.startsWith('/site/examples/')).map((r) => r.url), ['/site/examples/plain/', '/site/examples/react/']);
    world.examplesAtTag.push({ name: 'newer', type: 'dir' });
    assert.deepEqual(failures(await run({ examples: null })), ['example page (newer) | /site/examples/newer/ | HTTP 404']);
    // no examples/ at the tag: the home page's links alone
    world.examplesAtTag = null;
    requests = [];
    assert.equal((await run({ examples: null })).code, 0);
    assert.deepEqual(requests.filter((r) => r.url.startsWith('/site/examples/')).map((r) => r.url), ['/site/examples/plain/', '/site/examples/react/']);
  });

  test('a release that lacks an asset, holds a half-uploaded one or one of another size', async () => {
    world.release.assets = world.release.assets.filter((a) => a.name !== 'pack-low.zip' && a.name !== 'report.json');
    world.release.assets.find((a) => a.name === 'pack-mid.zip').size = 999;
    world.release.assets.find((a) => a.name === 'pack-thumbs.zip').state = 'starter';
    const result = await run();
    assert.equal(result.code, 1);
    assert.deepEqual(failures(result), ['release assets | https://github.example/o/r/releases/tag/v1.2.3 | pack-mid.zip is 999 bytes, index.json says 1000; pack-low.zip is missing; pack-thumbs.zip is "starter", not uploaded; report.json is missing']);
  });

  test('no release, or an API that refuses', async () => {
    world.releaseStatus = 404;
    world.release = { message: 'Not Found' };
    assert.deepEqual(failures(await run()), ['latest release | /api/repos/o/r/releases/latest | HTTP 404']);
    world.releaseStatus = 403;
    assert.deepEqual(failures(await run()), ['latest release | /api/repos/o/r/releases/latest | HTTP 403']);
  });

  test('the token goes to the API only', async () => {
    assert.equal((await run({ env: { GITHUB_TOKEN: 'secret-token' } })).code, 0);
    for (const r of requests) assert.equal(r.authorization, r.url.startsWith('/api/') ? 'Bearer secret-token' : undefined, r.url);
  });

  test('a site that does not answer at all', async () => {
    const result = await run({ site: 'http://127.0.0.1:1/site/' });
    assert.equal(result.code, 1);
    assert.match(failures(result)[0], /^home page \| http:\/\/127\.0\.0\.1:1\/site\/ \| request failed/);
    assert.match(failures(result)[1], /^index\.json \| http:\/\/127\.0\.0\.1:1\/site\/index\.json \| request failed/);
  });

  test('a wrong option is exit code 2', async () => {
    const quiet = { stdout: { write() {} }, stderr: { write() {} }, env: {} };
    assert.equal(await main(['--nope'], quiet), 2);
    assert.equal(await main(['--site'], quiet), 2);
  });
});

describe('helpers', () => {
  test('the examples a home page links to', () => {
    assert.deepEqual(exampleLinks('<a href="./examples/a-b/?base=../../">x</a><a href=\'examples/c_d/\'>y</a><a href="https://github.com/o/r/tree/main/examples/zzz">s</a><img src="../examples/a-b/screenshot.jpg">'), ['a-b', 'c_d']);
  });

  test('the summary escapes "|" and lists every check', () => {
    const text = summary(
      {
        checks: [
          { name: 'a', url: 'http://x/a|b', ok: false, detail: 'HTTP 404' },
          { name: 'b', url: 'http://x/b', ok: true, detail: '200' },
        ],
      },
      'http://x/',
    );
    assert.ok(text.includes('| a | http://x/a\\|b | HTTP 404 |'));
    assert.ok(text.includes('| ok | b | http://x/b | 200 |'));
  });

  test('the summary escapes a backslash before it escapes "|"', () => {
    const text = summary({ checks: [{ name: 'a\\b', url: 'http://x/a\\|b', ok: false, detail: 'ends in \\' }] }, 'http://x/');
    assert.ok(text.includes('| a\\\\b | http://x/a\\\\\\|b | ends in \\\\ |'), text);
    const passed = summary({ checks: [{ name: 'a', url: 'http://x/', ok: true, tolerated: true, detail: 'old\\|new' }] }, 'http://x/');
    assert.ok(passed.includes('Not a failure yet: old\\\\\\|new.'), passed);
  });
});
