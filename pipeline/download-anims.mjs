#!/usr/bin/env node
// Download the shortlisted Rocketbox animation FBX files (pipeline/clips.json,
// the shortlist of docs/catalog.md), the female and the male clip of each, at
// the commit pinned in pipeline/animations.json.
//
//   node pipeline/download-anims.mjs [--only walk] [--jobs 4]
//   node pipeline/download-anims.mjs --check   # verify cache/Animations, download nothing
//
// Output: cache/Animations/<variant>/<f|m>_<clip>.max.fbx (variant is static,
// xy or xyz). Resumable: a file whose size and content hash match
// animations.json is skipped, and downloaded again when they do not. The hash
// is the git blob sha1 (sha1 of "blob <size>\0" + content), as for the
// avatars. Each file is written to `<file>.part`, its size and hash checked,
// then renamed; failed requests are retried with backoff, first from
// raw.githubusercontent.com, then from media.githubusercontent.com. Ids,
// variants and file names from animations.json are checked, so nothing is
// written outside cache/Animations.

import { createWriteStream, readFileSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { hashFile } from './download.mjs';
import { checkId, inside } from './paths.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'cache', 'Animations');
const catalogue = JSON.parse(readFileSync(join(ROOT, 'pipeline', 'animations.json'), 'utf8'));
const shortlist = JSON.parse(readFileSync(join(ROOT, 'pipeline', 'clips.json'), 'utf8'));
const { repository, commit } = catalogue;
const HOSTS = [
  `https://raw.githubusercontent.com/${repository}/${commit}/`,
  `https://media.githubusercontent.com/media/${repository}/${commit}/`,
];
const ATTEMPTS = 6;
export const SKELETONS = { female: 'f', male: 'm' };

function parseArgs(argv) {
  const args = { only: null, jobs: 4, check: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') args.only = argv[++i];
    else if (argv[i] === '--check') args.check = true;
    else if (argv[i] === '--jobs') args.jobs = Math.max(1, Number(argv[++i]) || 1);
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

/** Every catalogue entry by id (f_walk_neutral_01), with its variant and folder. */
function catalogueById(cat) {
  const byId = new Map();
  for (const v of cat.variants) {
    for (const f of v.files) byId.set(f.id, { ...f, variant: v.variant, folder: v.folder });
  }
  return byId;
}

/**
 * The FBX files of the shortlist: one per clip and skeleton, as
 * { clip, skeleton, variant, remote, local, size, hash }. Throws when a clip
 * is not in the catalogue, so a typo in clips.json fails loudly, and when an
 * id, variant, folder or file name would lead outside cache/Animations.
 */
export function animationFiles(clips = shortlist.clips, cat = catalogue) {
  const byId = catalogueById(cat);
  const files = [];
  for (const clip of clips) {
    for (const [skeleton, prefix] of Object.entries(SKELETONS)) {
      const id = checkId(`${prefix}_${clip.source}`, 'animation id');
      const entry = byId.get(id);
      if (!entry) throw new Error(`${id} is not in animations.json`);
      checkId(entry.variant, 'animation variant');
      if (entry.file !== `${id}.max.fbx` && entry.file !== `${id}.fbx`) {
        throw new Error(`unexpected file name ${JSON.stringify(entry.file)} for ${id}`);
      }
      if (!/^Assets\/Animations\/[\w-]+$/.test(entry.folder)) {
        throw new Error(`unexpected animation folder ${JSON.stringify(entry.folder)}`);
      }
      files.push({
        clip,
        skeleton,
        variant: entry.variant,
        remote: `${entry.folder}/${entry.file}`,
        local: inside(CACHE, entry.variant, entry.file),
        size: entry.size,
        hash: entry.sha ? { algorithm: 'sha1', expected: entry.sha, git: true } : null,
      });
    }
  }
  return files;
}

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

// Throws unless the file at `path` has the catalogue's size and content hash.
export async function verify(path, file) {
  const got = await sizeOf(path);
  if (got !== file.size) throw new Error(`size ${got}, expected ${file.size}: ${file.remote}`);
  if (!file.hash) throw new Error(`no content hash in animations.json for ${file.remote}: node pipeline/catalog.mjs`);
  const hash = await hashFile(path, file);
  if (hash !== file.hash.expected) {
    throw new Error(`${file.hash.algorithm} ${hash}, expected ${file.hash.expected}: ${file.remote}`);
  }
}

const isValid = (path, file) => verify(path, file).then(() => true, () => false);

async function download(file) {
  if ((await sizeOf(file.local)) === file.size && (await isValid(file.local, file))) return 'skipped';
  await mkdir(dirname(file.local), { recursive: true });
  const part = `${file.local}.part`;
  let lastError;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const clips = shortlist.clips.filter((c) => !args.only || c.name === args.only || c.source === args.only);
  if (!clips.length) throw new Error('no clip matches --only');
  const files = animationFiles(clips);
  const total = files.reduce((s, f) => s + f.size, 0);
  console.log(`${clips.length} clips, ${files.length} files, ${(total / 1e6).toFixed(1)} MB`);

  if (args.check) {
    const bad = [];
    for (const file of files) {
      try {
        await verify(file.local, file);
      } catch (err) {
        bad.push(String(err.message ?? err));
      }
    }
    console.log(`checked ${files.length} files: ${files.length - bad.length} match, ${bad.length} do not`);
    for (const b of bad) console.error(`  ${b}`);
    if (bad.length) process.exit(1);
    return;
  }

  const counts = { skipped: 0, downloaded: 0 };
  const failed = [];
  let done = 0;
  await mapLimit(files, args.jobs, async (file) => {
    try {
      counts[await download(file)]++;
    } catch (err) {
      failed.push({ file: file.remote, error: String(err.message ?? err) });
    }
    done++;
    if (done % 10 === 0 || done === files.length) console.log(`${done}/${files.length} files`);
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
