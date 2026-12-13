#!/usr/bin/env node
// Checks the public demo site and the release it is built from.
//
//   node scripts/check-live.mjs
//
// Options:
//   --site <url>        default: https://ch-bas.github.io/rocketbox-threejs/
//   --repo <owner/name> default: ch-bas/rocketbox-threejs
//   --api <url>         the GitHub API, default: https://api.github.com
//   --examples <a,b>    the example pages to expect, default: the folders of
//                       examples/ in this checkout; the examples the home
//                       page links to are always checked
//   --summary <file>    append the result there as Markdown, default:
//                       $GITHUB_STEP_SUMMARY when it is set
//
// It requests the home page, index.json, the first avatar's file at the first
// level, its thumbnail, the clip set (animations/index.json and each clip
// file it lists) and each example page, and fails on anything but a 200 with
// the expected content type (and, for a file index.json describes, its size
// and file signature). It then compares index.json's version with the tag of
// the latest release and checks that the release holds every archive
// index.json lists, index.json and report.json, each fully uploaded and of
// the listed size.
//
// A GITHUB_TOKEN or GH_TOKEN in the environment is sent to the API (not to
// the site), which lifts the rate limit of anonymous requests.
// Exit code 1 when a check fails, 2 for a wrong option.

import { appendFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULTS = {
  site: 'https://ch-bas.github.io/rocketbox-threejs/',
  repo: 'ch-bas/rocketbox-threejs',
  api: 'https://api.github.com',
};

const TYPES = {
  html: 'text/html',
  json: 'application/json',
  glb: 'model/gltf-binary',
  webp: 'image/webp',
};

/** Whether the bytes start like a file of this kind. */
function hasSignature(kind, bytes) {
  const ascii = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
  if (kind === 'glb') return ascii(0, 4) === 'glTF';
  if (kind === 'webp') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  return true;
}

/**
 * Requests `url` and returns { ok, status, type, bytes, problem }.
 * A network error or a 5xx is tried again; `problem` says what is wrong.
 */
export async function request(url, { kind, bytes: wantBytes, headers = {}, timeoutMs = 30000, retries = 2, retryDelayMs = 5000 } = {}) {
  let result = { ok: false, problem: 'not requested' };
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    try {
      const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'rocketbox-threejs-live-check', ...headers } });
      const body = new Uint8Array(await response.arrayBuffer());
      const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      result = { ok: true, status: response.status, type, body };
      if (response.status !== 200) {
        result = { ...result, ok: false, problem: `HTTP ${response.status}` };
        if (response.status >= 500) continue;
      } else if (kind && type !== TYPES[kind]) {
        result = { ...result, ok: false, problem: `content type "${type || 'none'}", expected ${TYPES[kind]}` };
      } else if (wantBytes !== undefined && body.length !== wantBytes) {
        result = { ...result, ok: false, problem: `${body.length} bytes, index.json says ${wantBytes}` };
      } else if (kind && !hasSignature(kind, body)) {
        result = { ...result, ok: false, problem: `not a ${kind} file (wrong signature)` };
      }
      return result;
    } catch (error) {
      const cause = error?.cause?.code ?? error?.cause?.message ?? error?.message ?? 'error';
      result = { ok: false, problem: error?.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} s` : `request failed (${cause})` };
    }
  }
  return result;
}

function parseJson(result) {
  try {
    return JSON.parse(new TextDecoder().decode(result.body));
  } catch {
    return null;
  }
}

/** The examples the home page links to: href="./examples/<name>/…". */
export function exampleLinks(html) {
  const names = new Set();
  for (const m of html.matchAll(/href\s*=\s*["'](?:\.\/)?examples\/([A-Za-z0-9_-]+)\/[^"']*["']/g)) names.add(m[1]);
  return [...names];
}

/**
 * Runs every check. Returns { checks: [{ name, url, ok, detail }], version, tag }.
 */
export async function checkLive({ site = DEFAULTS.site, repo = DEFAULTS.repo, api = DEFAULTS.api, examples = [], token, log = () => {}, ...requestOptions } = {}) {
  const base = site.endsWith('/') ? site : `${site}/`;
  const checks = [];
  const record = (name, url, ok, detail) => {
    checks.push({ name, url, ok, detail });
    log(`${ok ? 'ok   ' : 'FAIL '} ${name}: ${url}  ${detail}`);
  };
  const get = async (name, url, options = {}) => {
    const result = await request(url, { ...requestOptions, ...options });
    record(name, url, result.ok, result.ok ? `200 ${result.type}, ${result.body.length} bytes` : result.problem);
    return result;
  };

  // the site
  const home = await get('home page', base, { kind: 'html' });
  const indexUrl = new URL('index.json', base).href;
  const indexResult = await get('index.json', indexUrl, { kind: 'json' });
  let index = null;
  if (indexResult.ok) {
    index = parseJson(indexResult);
    const avatars = index?.avatars;
    if (!index || typeof index.version !== 'string' || !Array.isArray(avatars) || avatars.length === 0) {
      record('index.json content', indexUrl, false, index ? 'no version or no avatars' : 'not valid JSON');
      index = null;
    }
  }

  if (index) {
    const avatar = index.avatars[0];
    const level = Object.keys(index.levels ?? {}).find((l) => avatar.levels?.[l]) ?? Object.keys(avatar.levels ?? {})[0];
    const file = level ? avatar.levels[level] : undefined;
    if (file?.file) await get(`avatar file (${avatar.id}, ${level})`, new URL(file.file, base).href, { kind: 'glb', bytes: file.bytes });
    else record('avatar file', indexUrl, false, `index.json lists no file for its first avatar${avatar.id ? ` (${avatar.id})` : ''}`);

    if (avatar.thumbnail?.file) await get(`thumbnail (${avatar.id})`, new URL(avatar.thumbnail.file, base).href, { kind: 'webp', bytes: avatar.thumbnail.bytes });
    else record('thumbnail', indexUrl, false, `index.json lists no thumbnail for its first avatar${avatar.id ? ` (${avatar.id})` : ''}`);

    const clipFiles = index.animations?.files ?? [];
    if (!clipFiles.some((f) => /\.glb$/.test(f.file ?? ''))) record('clip set', indexUrl, false, 'index.json lists no clip files (animations.files)');
    for (const f of clipFiles) {
      if (typeof f.file !== 'string') continue;
      await get(`clip set (${f.file})`, new URL(`animations/${f.file}`, base).href, { kind: f.file.endsWith('.glb') ? 'glb' : 'json', bytes: f.bytes });
    }
  }

  const linked = home.ok ? exampleLinks(new TextDecoder().decode(home.body)) : [];
  const names = [...new Set([...examples, ...linked])].sort();
  if (home.ok && names.length === 0) record('example pages', base, false, 'the home page links to no example, and none is expected');
  for (const name of names) await get(`example page (${name})`, new URL(`examples/${name}/`, base).href, { kind: 'html' });

  // the release
  const releaseUrl = `${api.replace(/\/$/, '')}/repos/${repo}/releases/latest`;
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const releaseResult = await request(releaseUrl, { ...requestOptions, headers });
  const release = releaseResult.status === 200 ? parseJson(releaseResult) : null;
  let tag;
  if (!release || typeof release.tag_name !== 'string') {
    record('latest release', releaseUrl, false, releaseResult.problem ?? 'no tag_name in the answer');
  } else {
    tag = release.tag_name;
    record('latest release', releaseUrl, true, tag);
    if (index) {
      const same = tag === `v${index.version}` || tag === index.version;
      record('site version', indexUrl, same, same ? `index.json ${index.version} = release ${tag}` : `index.json says version ${index.version}, the latest release is ${tag}: run the Pages workflow`);
      const assets = new Map((release.assets ?? []).map((a) => [a.name, a]));
      const wanted = [...Object.values(index.archives ?? {}).map((a) => ({ name: a.file, bytes: a.bytes })), { name: 'index.json' }, { name: 'report.json' }];
      const htmlUrl = release.html_url ?? releaseUrl;
      const problems = [];
      for (const want of wanted) {
        const asset = assets.get(want.name);
        if (!asset) problems.push(`${want.name} is missing`);
        else if (asset.state !== undefined && asset.state !== 'uploaded') problems.push(`${want.name} is "${asset.state}", not uploaded`);
        else if (want.bytes !== undefined && asset.size !== want.bytes) problems.push(`${want.name} is ${asset.size} bytes, index.json says ${want.bytes}`);
      }
      if (Object.keys(index.archives ?? {}).length === 0) problems.push('index.json lists no archives');
      record('release assets', htmlUrl, problems.length === 0, problems.length === 0 ? `${wanted.length} assets of ${tag}, sizes match index.json` : problems.join('; '));
    }
  }

  return { checks, version: index?.version, tag };
}

/** The result as Markdown for the job summary: the failing URLs first. */
export function summary({ checks }, site) {
  const failed = checks.filter((c) => !c.ok);
  const cell = (s) => String(s).replace(/\|/g, '\\|');
  const lines = [];
  if (failed.length === 0) {
    lines.push(`### Live check: passed`, '', `${checks.length} checks of ${site} and its release passed.`, '');
  } else {
    lines.push(`### Live check: ${failed.length} of ${checks.length} checks failed`, '', '| Check | URL | Problem |', '| --- | --- | --- |');
    for (const c of failed) lines.push(`| ${cell(c.name)} | ${cell(c.url)} | ${cell(c.detail)} |`);
    lines.push('');
  }
  lines.push('<details><summary>Every check</summary>', '', '| | Check | URL | Result |', '| --- | --- | --- | --- |');
  for (const c of checks) lines.push(`| ${c.ok ? 'ok' : '**FAIL**'} | ${cell(c.name)} | ${cell(c.url)} | ${cell(c.detail)} |`);
  lines.push('', '</details>', '');
  return lines.join('\n');
}

function localExamples() {
  const dir = path.resolve(HERE, '../examples');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
}

export async function main(argv, { stdout = process.stdout, stderr = process.stderr, env = process.env, ...requestOptions } = {}) {
  const options = { ...DEFAULTS, examples: null, summary: env.GITHUB_STEP_SUMMARY };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      stdout.write('Usage: node scripts/check-live.mjs [--site <url>] [--repo <owner/name>] [--api <url>] [--examples <a,b>] [--summary <file>]\nSee the top of the script.\n');
      return 0;
    }
    const key = { '--site': 'site', '--repo': 'repo', '--api': 'api', '--examples': 'examples', '--summary': 'summary' }[arg];
    i += 1;
    if (!key || argv[i] === undefined) {
      stderr.write(key ? `${arg} needs a value\n` : `unknown option: ${arg} (see --help)\n`);
      return 2;
    }
    options[key] = argv[i];
  }
  const examples =
    options.examples === null
      ? localExamples()
      : options.examples
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

  const result = await checkLive({ site: options.site, repo: options.repo, api: options.api, examples, token: env.GITHUB_TOKEN || env.GH_TOKEN, log: (line) => stdout.write(`${line}\n`), ...requestOptions });
  if (options.summary) appendFileSync(options.summary, summary(result, options.site));
  const failed = result.checks.filter((c) => !c.ok);
  if (failed.length === 0) {
    stdout.write(`Live check: ${result.checks.length} checks passed (${options.site}, release ${result.tag}).\n`);
    return 0;
  }
  for (const c of failed) stderr.write(`FAIL ${c.name}: ${c.url}: ${c.detail}\n`);
  stderr.write(`Live check: ${failed.length} of ${result.checks.length} checks failed.\n`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
