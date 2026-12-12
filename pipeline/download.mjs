#!/usr/bin/env node
// Download the upstream Rocketbox avatar sources listed in pipeline/avatars.json
// (body and facial FBX, TGA textures, PNG preview) at the pinned commit.
//
//   node pipeline/download.mjs [--only Female_Adult_01] [--category adults] [--jobs 6]
//   node pipeline/download.mjs --check     # verify what is in cache/, download nothing
//
// Output: cache/<Category>/<Name>/{Export/*.fbx, Textures/*.tga, <Name>.png},
// laid out as upstream. Each file is written to `<file>.part`, its size and
// content hash are checked against the catalogue, then it is renamed.
// Resumable: a file already in cache/ is skipped when its size and hash match,
// and downloaded again when they do not. The hash is the git blob sha1
// (sha1 of "blob <size>\0" + content) or, for a file in Git LFS, the sha256 of
// the content (`lfsOid`). Failed requests are retried with backoff, first
// from raw.githubusercontent.com, then from media.githubusercontent.com.
// The animations are not downloaded.

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, readFileSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { checkId, inside } from './paths.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'cache');
const catalogue = JSON.parse(readFileSync(join(ROOT, 'pipeline', 'avatars.json'), 'utf8'));
const { repository, commit } = catalogue;
const HOSTS = [
  `https://raw.githubusercontent.com/${repository}/${commit}/`,
  `https://media.githubusercontent.com/media/${repository}/${commit}/`,
];
const ATTEMPTS = 6;

function parseArgs(argv) {
  const args = { only: null, category: null, jobs: 6, check: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') args.only = checkId(argv[++i]);
    else if (argv[i] === '--check') args.check = true;
    else if (argv[i] === '--category') args.category = argv[++i]?.toLowerCase();
    else if (argv[i] === '--jobs') args.jobs = Math.max(1, Number(argv[++i]) || 1);
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

// Every file of an avatar, as { url path, local path, size, hash }. The id and
// every local path are checked: nothing outside cache/ is ever written.
export function avatarFiles(avatar) {
  checkId(avatar.id);
  if (!avatar.path.startsWith('Assets/Avatars/')) throw new Error(`unexpected avatar path ${avatar.path}`);
  const folder = avatar.path.slice('Assets/Avatars/'.length);
  const files = [avatar.body, avatar.facial, avatar.thumbnail].filter(Boolean)
    .map((f) => ({ rel: f.path, size: f.size, sha: f.sha, lfsOid: f.lfsOid }));
  for (const t of avatar.textures) files.push({ rel: `Textures/${t.file}`, size: t.size, sha: t.sha, lfsOid: t.lfsOid });
  return files.map((f) => ({
    remote: `${avatar.path}/${f.rel}`,
    local: inside(CACHE, folder, f.rel),
    size: f.size,
    hash: f.lfsOid ? { algorithm: 'sha256', expected: f.lfsOid, git: false }
      : f.sha ? { algorithm: 'sha1', expected: f.sha, git: true }
        : null,
  }));
}

// The file's content hash as the catalogue records it; null when the catalogue
// has none (an avatars.json written before hashes were added).
export async function hashFile(path, file) {
  if (!file.hash) return null;
  const h = createHash(file.hash.algorithm);
  if (file.hash.git) h.update(`blob ${file.size}\0`);
  for await (const chunk of createReadStream(path)) h.update(chunk);
  return h.digest('hex');
}

// Throws unless the file at `path` has the catalogue's size and hash.
async function verify(path, file) {
  const got = await sizeOf(path);
  if (got !== file.size) throw new Error(`size ${got}, expected ${file.size}: ${file.remote}`);
  const hash = await hashFile(path, file);
  if (hash !== null && hash !== file.hash.expected) {
    throw new Error(`${file.hash.algorithm} ${hash}, expected ${file.hash.expected}: ${file.remote}`);
  }
}

const isValid = (path, file) => verify(path, file).then(() => true, () => false);

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sizeOf(path) {
  try {
    return (await stat(path)).size;
  } catch {
    return -1;
  }
}

async function fetchTo(url, part) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
}

async function download(file) {
  if ((await sizeOf(file.local)) === file.size && (await isValid(file.local, file))) return 'skipped';
  await mkdir(dirname(file.local), { recursive: true });
  const part = `${file.local}.part`;
  let lastError;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    // Alternate hosts after the first failures on raw.githubusercontent.com.
    const host = HOSTS[attempt < 3 ? 0 : attempt % HOSTS.length];
    try {
      await fetchTo(host + encodePath(file.remote), part);
      await verify(part, file);
      await rename(part, file.local);
      return 'downloaded';
    } catch (err) {
      lastError = err;
      await rm(part, { force: true });
      if (err.status === 404 && host === HOSTS[HOSTS.length - 1]) break;
      await sleep(Math.min(60_000, 1000 * 2 ** attempt) + Math.random() * 500);
    }
  }
  throw lastError;
}

async function mapLimit(items, limit, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

// GB of 2^30 bytes, as the docs give them.
const gb = (n) => `${(n / 2 ** 30).toFixed(2)} GB`;

// --check: hash every selected file in cache/; download nothing.
async function check(files, jobs) {
  const counts = { ok: 0, missing: 0, bad: 0 };
  const t0 = Date.now();
  await mapLimit(files, jobs, async (file) => {
    if ((await sizeOf(file.local)) < 0) {
      counts.missing++;
      console.error(`  missing: ${file.remote}`);
      return;
    }
    try {
      await verify(file.local, file);
      counts.ok++;
    } catch (err) {
      counts.bad++;
      console.error(`  mismatch: ${err.message}`);
    }
  });
  console.log(`checked ${files.length} files in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${counts.ok} match, ${counts.bad} differ, ${counts.missing} missing`);
  if (counts.bad || counts.missing) process.exitCode = 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const avatars = catalogue.avatars
    .filter((a) => !args.only || a.id === args.only)
    .filter((a) => !args.category || a.category === args.category);
  if (!avatars.length) throw new Error('no avatar matches the filters');
  const files = avatars.flatMap(avatarFiles);
  const total = files.reduce((s, f) => s + f.size, 0);
  const unhashed = files.filter((f) => !f.hash).length;
  console.log(`${avatars.length} avatars, ${files.length} files, ${gb(total)}`);
  if (unhashed) console.warn(`warning: ${unhashed} files have no hash in avatars.json (run pipeline/catalog.mjs); only their size is checked`);
  if (args.check) return check(files, args.jobs);

  let done = 0;
  let bytes = 0;
  const counts = { skipped: 0, downloaded: 0 };
  const failed = [];
  const t0 = Date.now();
  await mapLimit(files, args.jobs, async (file) => {
    try {
      counts[await download(file)]++;
    } catch (err) {
      failed.push({ file: file.remote, error: String(err.message ?? err) });
    }
    done++;
    bytes += file.size;
    if (done % 25 === 0 || done === files.length) {
      const s = (Date.now() - t0) / 1000;
      console.log(`${done}/${files.length} files, ${gb(bytes)}, ${s.toFixed(0)} s`);
    }
  });
  console.log(`downloaded ${counts.downloaded}, already there ${counts.skipped}, failed ${failed.length}`);
  for (const f of failed) console.error(`  failed: ${f.file}: ${f.error}`);
  if (failed.length) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
