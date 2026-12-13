#!/usr/bin/env node
// Size budget for the library.
//
//   npm run build:lib
//   node scripts/size-budget.mjs             measure, compare with scripts/size-budget.json
//   node scripts/size-budget.mjs --update    rewrite the budget from the measured sizes
//   node scripts/size-budget.mjs --enforce   exit 1 when something is over its budget
//
// It measures the raw and the gzip size (level 9) of every .js file in
// src/dist, the files a browser or bundler loads, and of one minified bundle
// that imports only `loadAvatar`, with three left external: what tree shaking
// leaves of the library. The bundle is built with the Vite of the root's
// devDependencies, so the check adds no dependency.
//
// scripts/size-budget.json holds the sizes at the last --update and how much
// growth is allowed from there ("allow"): a file may grow by 10% or by 500
// gzip bytes, whichever is more; the bundle by 10%. Growth within that is
// shown as a difference and nothing more. A file that is not in the budget
// yet is listed as new.
//
// Without --enforce (or SIZE_BUDGET_ENFORCE=true) it only reports: the exit
// code is 0 whatever the sizes. In GitHub Actions the table also goes to the
// job summary.

import { appendFileSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'src', 'dist');
const BUDGET = path.join(ROOT, 'scripts', 'size-budget.json');
export const BUNDLE = 'bundle: import { loadAvatar }';

/** Raw and gzip bytes of a buffer or string. */
export function sizeOf(content) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return { raw: buffer.length, gzip: gzipSync(buffer, { level: 9 }).length };
}

/** `{ 'dist/<path>.js': { raw, gzip } }` for the .js files under a directory, subdirectories included, sorted. */
export function measureDist(dir) {
  const sizes = {};
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
  for (const file of entries) sizes[`dist/${file}`] = sizeOf(readFileSync(path.join(dir, file)));
  return sizes;
}

/** A minified ES bundle of `export { <names> } from <entry>`, three external. Returns its code. */
export async function bundle(entry, names = ['loadAvatar']) {
  const { build } = await import('vite');
  const dir = mkdtempSync(path.join(tmpdir(), 'rocketbox-size-'));
  try {
    const file = path.join(dir, 'entry.js');
    writeFileSync(file, `export { ${names.join(', ')} } from ${JSON.stringify(entry)};\n`);
    const result = await build({
      configFile: false,
      logLevel: 'silent',
      root: dir,
      build: {
        write: false,
        minify: true,
        target: 'es2022',
        lib: { entry: file, formats: ['es'], fileName: 'bundle' },
        rollupOptions: { external: [/^three(\/|$)/] },
      },
    });
    const chunks = (Array.isArray(result) ? result[0] : result).output.filter((o) => o.type === 'chunk');
    if (chunks.length !== 1) throw new Error(`expected one chunk, got ${chunks.length}`);
    return chunks[0].code;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const DEFAULT_ALLOW = { filePercent: 10, fileBytes: 500, bundlePercent: 10 };

/** The budget file for a set of measured sizes: the sizes as they are, and the growth allowed from them. */
export function budgetFrom(measured, allow = DEFAULT_ALLOW) {
  return { allow, sizes: measured };
}

/** The largest gzip size an entry may have: its budget plus the allowed growth, in whole bytes. */
export function gzipLimit(name, gzip, allow = DEFAULT_ALLOW) {
  if (name === BUNDLE) return Math.floor(gzip * (1 + allow.bundlePercent / 100));
  return Math.max(Math.floor(gzip * (1 + allow.filePercent / 100)), gzip + allow.fileBytes);
}

/**
 * One row per entry of either side. `status` is `ok` (gzip within the limit,
 * grown or not), `over` (gzip above it), `new` (measured, not in the budget
 * yet) or `gone` (in the budget, not measured). Only `over` is a problem.
 */
export function compare(measured, budget) {
  const allow = { ...DEFAULT_ALLOW, ...budget.allow };
  const names = [...new Set([...Object.keys(measured), ...Object.keys(budget.sizes)])];
  return names.map((name) => {
    const got = measured[name];
    const was = budget.sizes[name];
    if (!was) return { name, ...got, status: 'new' };
    if (!got) return { name, budgetRaw: was.raw, budgetGzip: was.gzip, status: 'gone' };
    const limit = gzipLimit(name, was.gzip, allow);
    return { name, ...got, budgetRaw: was.raw, budgetGzip: was.gzip, limit, status: got.gzip > limit ? 'over' : 'ok' };
  });
}

export const problems = (rows) => rows.filter((row) => row.status === 'over');

const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const percent = (value, was) => (was ? ` ${signed(Math.round(((value - was) / was) * 1000) / 10)}%` : '');
/** `value (difference, percent)` against the budget; the bare value or the bare budget when one side is missing. */
const cell = (value, was) => {
  if (value === undefined) return `(was ${was})`;
  if (was === undefined) return `${value}`;
  return value === was ? `${value} (=)` : `${value} (${signed(value - was)},${percent(value, was)})`;
};
const NOTE = { ok: '', over: 'over the limit', new: 'new', gone: 'gone' };

/** The comparison as a Markdown table: bytes, with the difference from the budget. */
export function markdown(rows, enforce) {
  const bad = problems(rows);
  const stale = rows.filter((r) => r.status === 'new' || r.status === 'gone');
  const lines = [
    '### Library size budget',
    '',
    '| File | Raw bytes (change) | Gzip bytes (change) | Gzip limit | |',
    '| --- | ---: | ---: | ---: | --- |',
    ...rows.map((r) => `| \`${r.name}\` | ${cell(r.raw, r.budgetRaw)} | ${cell(r.gzip, r.budgetGzip)} | ${r.limit ?? ''} |${NOTE[r.status] && ` ${NOTE[r.status]}`} |`),
    '',
    'The change is against `scripts/size-budget.json`; the limit is that size plus the allowed growth.',
  ];
  if (!bad.length) lines.push('', 'Nothing is over its limit.');
  else {
    lines.push('', `Over the limit: ${bad.map((r) => `\`${r.name}\` (${r.gzip} gzip bytes, limit ${r.limit})`).join(', ')}.`);
    lines.push(enforce ? 'The budget is enforced: this fails the job.' : 'Report only: the job does not fail.');
    lines.push('If the growth is meant, run `npm run build:lib && node scripts/size-budget.mjs --update` and commit the budget.');
  }
  if (stale.length) {
    lines.push('', `Not in step with the budget file: ${stale.map((r) => `\`${r.name}\` (${r.status})`).join(', ')}. This is not a failure; \`node scripts/size-budget.mjs --update\` records it.`);
  }
  return lines.join('\n') + '\n';
}

/** 1 only when the budget is enforced and something is over its limit. */
export const exitCode = (rows, enforce) => (enforce && problems(rows).length ? 1 : 0);

async function main(argv) {
  const unknown = argv.filter((a) => !['--update', '--enforce'].includes(a));
  if (unknown.length) {
    console.error(`unknown option: ${unknown.join(' ')}`);
    return 2;
  }
  const enforce = argv.includes('--enforce') || /^(1|true)$/i.test(process.env.SIZE_BUDGET_ENFORCE ?? '');

  let measured;
  try {
    measured = measureDist(DIST);
  } catch {
    measured = {};
  }
  if (!measured['dist/index.js']) {
    console.error('no src/dist/index.js: run npm run build:lib first');
    return 2;
  }
  measured[BUNDLE] = sizeOf(await bundle(path.join(DIST, 'index.js')));

  let budget = JSON.parse(readFileSync(BUDGET, 'utf8'));
  if (argv.includes('--update')) {
    budget = budgetFrom(measured, { ...DEFAULT_ALLOW, ...budget.allow });
    writeFileSync(BUDGET, JSON.stringify(budget, null, 2) + '\n');
    console.log('wrote the measured sizes to scripts/size-budget.json\n');
  }

  const rows = compare(measured, budget);
  const text = markdown(rows, enforce);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  if (process.env.GITHUB_ACTIONS) {
    for (const r of problems(rows)) {
      console.log(`::${enforce ? 'error' : 'warning'} title=Library size budget::${r.name}: ${cell(r.gzip, r.budgetGzip)} gzip bytes, limit ${r.limit}`);
    }
  }
  return exitCode(rows, enforce);
}

// Run as a command, not imported. Both paths are resolved: a checkout may sit behind a symlink.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}
