#!/usr/bin/env node
// What the demo's browser checks share when they run without out/: a static
// server for the built demo (dist/) with the fixture avatars (demo/fixture/)
// where the page looks for its avatars, the browser flags for a machine with
// or without a GPU, and the reading of a canvas's pixels.
//
//   node demo/test-site.mjs                      serves until Ctrl-C, prints the URL
//   node demo/test-site.mjs -- <command> [args]  serves, runs the command with DEMO_URL
//                                                set to the site, exits with its code
//
// The second form runs a check that takes DEMO_URL and finds its avatars on
// the page on the fixture, as it is:
//
//   node demo/test-site.mjs -- node demo/some-check.mjs
//
// Needs dist/ from `npm run demo:build`.

import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

/** The committed avatar set (demo/make-fixture.mjs): the layout of out/. */
export const FIXTURE = join(HERE, 'fixture');
/** Where `npm run demo:build` writes the site. */
export const DIST = join(ROOT, 'dist');
/** The path GitHub Pages serves the demo under: the site is served there too, not at the root. */
export const SITE_PATH = '/rocketbox-threejs/';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

/**
 * The file a request path names under the first of `roots` that has it, or
 * null: nothing outside the roots, no folders (a folder gives its index.html).
 */
export function resolveFile(roots, prefix, urlPath) {
  let path;
  try {
    path = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (!path.startsWith(prefix) || path.includes('\0')) return null;
  const rel = path.slice(prefix.length);
  for (const root of roots) {
    const base = resolve(root);
    let file = resolve(base, rel);
    if (file !== base && !file.startsWith(base + sep)) return null;
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

/**
 * Serves static files on a free local port. `roots` are folders, searched in
 * order; `prefix` is the path they are served under. Resolves with
 * `{ url, requests, close }`: `requests` lists every answer as `{ path, status }`.
 */
export function serveStatic({ roots, prefix = '/', port = 0, host = '127.0.0.1' }) {
  if (!prefix.startsWith('/') || !prefix.endsWith('/')) throw new Error(`prefix must start and end with /, got ${prefix}`);
  const requests = [];
  const server = createServer((req, res) => {
    const answer = (status, headers, body) => {
      requests.push({ path: req.url, status });
      res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
      if (body === undefined || req.method === 'HEAD') res.end();
      else if (typeof body === 'string') res.end(body);
      else body.pipe(res);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return answer(405, { Allow: 'GET, HEAD' });
    const file = resolveFile(roots, prefix, req.url ?? '/');
    if (!file) return answer(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not found\n');
    answer(
      200,
      { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': statSync(file).size },
      createReadStream(file),
    );
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => {
      const address = server.address();
      done({
        url: `http://${host}:${address.port}${prefix}`,
        requests,
        close: () =>
          new Promise((closed) => {
            server.close(() => closed());
            server.closeAllConnections();
          }),
      });
    });
  });
}

/** The fixture's report.json: the avatars and levels the fixture site has. */
export function fixtureReport(fixture = FIXTURE) {
  return JSON.parse(readFileSync(join(fixture, 'report.json'), 'utf8'));
}

/**
 * The built demo with the fixture avatars, as a deploy lays it out: the
 * fixture's files answer first (report.json, the .glb files, thumbs/,
 * animations/), dist/ gives the rest. Nothing is copied and out/ is not read.
 */
export async function serveFixtureSite({ dist = DIST, fixture = FIXTURE, port = 0 } = {}) {
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`no ${join(dist, 'index.html')}: run \`npm run demo:build\` first`);
  if (!existsSync(join(fixture, 'report.json'))) throw new Error(`no ${join(fixture, 'report.json')}: the fixture is missing`);
  const site = await serveStatic({ roots: [fixture, dist], prefix: SITE_PATH, port });
  return { ...site, report: fixtureReport(fixture) };
}

/**
 * Chromium's flags for WebGL: `DEMO_GL` when set (`metal`, `swiftshader`, or
 * any other ANGLE backend), else the GPU on macOS and SwiftShader, the
 * software renderer, elsewhere (a CI runner has no GPU).
 */
export function browserArgs(env = process.env, platform = process.platform) {
  const gl = env.DEMO_GL || (platform === 'darwin' ? 'metal' : 'swiftshader');
  if (!/^[a-z0-9-]+$/.test(gl)) throw new Error(`DEMO_GL must be an ANGLE backend name, got ${gl}`);
  if (gl === 'swiftshader') return ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  return [`--use-angle=${gl}`, '--enable-gpu', '--ignore-gpu-blocklist'];
}

/**
 * What a canvas shows, from RGBA pixels (any sampling of it): `colours` it
 * has, the `drawn` share of pixels that differ from the commonest colour, and
 * `empty`: true when it is transparent, one flat colour, or nearly so (under
 * `minColours` colours or under `minDrawn` of the pixels drawn on).
 */
export function canvasVerdict(rgba, { minColours = 16, minDrawn = 0.01 } = {}) {
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return { pixels: 0, colours: 0, drawn: 0, opaque: 0, empty: true };
  const counts = new Map();
  let opaque = 0;
  for (let i = 0; i < pixels * 4; i += 4) {
    const key = ((rgba[i] << 24) | (rgba[i + 1] << 16) | (rgba[i + 2] << 8) | rgba[i + 3]) >>> 0;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (rgba[i + 3] > 0) opaque += 1;
  }
  const commonest = Math.max(...counts.values());
  const drawn = (pixels - commonest) / pixels;
  return {
    pixels,
    colours: counts.size,
    drawn,
    opaque: opaque / pixels,
    empty: opaque === 0 || counts.size < minColours || drawn < minDrawn,
  };
}

/**
 * The upper `share` of a pixel grid as WebGL reads it, bottom row first:
 * `cols` x `rows` RGBA pixels in, the top rows out.
 */
export function upperRows(rgba, cols, rows, share) {
  if (rgba.length !== cols * rows * 4) throw new RangeError(`${rgba.length} values for ${cols} x ${rows} pixels`);
  const keep = Math.max(0, Math.min(rows, Math.round(rows * share)));
  return rgba.slice((rows - keep) * cols * 4);
}

function parseArgs(argv) {
  const split = argv.indexOf('--');
  const own = split < 0 ? argv : argv.slice(0, split);
  const args = { port: 0, command: split < 0 ? [] : argv.slice(split + 1) };
  for (let i = 0; i < own.length; i++) {
    if (own[i] === '--port' && own[i + 1]) args.port = Number(own[++i]);
    else throw new Error(`unknown argument ${own[i]}`);
  }
  return args;
}

async function main() {
  const { port, command } = parseArgs(process.argv.slice(2));
  const site = await serveFixtureSite({ port });
  if (!command.length) {
    console.log(`The built demo with the fixture avatars: ${site.url}  (Ctrl-C stops it)`);
    return;
  }
  const child = spawn(command[0], command.slice(1), { stdio: 'inherit', env: { ...process.env, DEMO_URL: site.url } });
  const code = await new Promise((done) => {
    child.on('error', (err) => {
      console.error(err.message);
      done(1);
    });
    child.on('close', (status) => done(status ?? 1));
  });
  await site.close();
  process.exit(code);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err.message ?? err);
    process.exit(1);
  });
}
