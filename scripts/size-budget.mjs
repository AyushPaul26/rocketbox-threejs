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
// Without --enforce (or SIZE_BUDGET_ENFORCE=true) it only reports: the exit
// code is 0 whatever the sizes. In GitHub Actions the table also goes to the
// job summary.

import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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

/** `{ 'dist/<name>.js': { raw, gzip } }` for the .js files of a directory, sorted by name. */
export function measureDist(dir) {
  const sizes = {};
  for (const name of readdirSync(dir).sort()) {
    if (name.endsWith('.js')) sizes[`dist/${name}`] = sizeOf(readFileSync(path.join(dir, name)));
  }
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

/** The budget for a set of measured sizes: each number plus `headroomPercent`, rounded up to 10 bytes. */
export function budgetFrom(measured, headroomPercent) {
  const up = (n) => Math.ceil((n * (1 + headroomPercent / 100)) / 10) * 10;
  const sizes = {};
  for (const [name, { raw, gzip }] of Object.entries(measured)) sizes[name] = { raw: up(raw), gzip: up(gzip) };
  return { headroomPercent, sizes };
}

/**
 * One row per entry of either side. `status` is `ok`, `over` (raw or gzip
 * above the budget), `no budget` (measured, not in the file) or `gone` (in
 * the file, not measured). Every status but `ok` counts as a problem.
 */
export function compare(measured, budget) {
  const names = [...new Set([...Object.keys(measured), ...Object.keys(budget.sizes)])];
  return names.map((name) => {
    const got = measured[name];
    const max = budget.sizes[name];
    if (!max) return { name, ...got, status: 'no budget' };
    if (!got) return { name, maxRaw: max.raw, maxGzip: max.gzip, status: 'gone' };
    const over = got.raw > max.raw || got.gzip > max.gzip;
    return { name, ...got, maxRaw: max.raw, maxGzip: max.gzip, status: over ? 'over' : 'ok' };
  });
}

export const problems = (rows) => rows.filter((row) => row.status !== 'ok');

const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const cell = (value, max) => (value === undefined ? '' : max === undefined ? `${value}` : `${value} / ${max} (${signed(value - max)})`);

/** The comparison as a Markdown table: bytes, `measured / budget (difference)`. */
export function markdown(rows, enforce) {
  const bad = problems(rows);
  const lines = [
    '### Library size budget',
    '',
    '| File | Raw: bytes / budget (difference) | Gzip: bytes / budget (difference) | |',
    '| --- | ---: | ---: | --- |',
    ...rows.map((r) => `| \`${r.name}\` | ${cell(r.raw, r.maxRaw) || `/ ${r.maxRaw}`} | ${cell(r.gzip, r.maxGzip) || `/ ${r.maxGzip}`} | ${r.status} |`),
    '',
  ];
  if (!bad.length) lines.push('Everything is within `scripts/size-budget.json`.');
  else {
    lines.push(`${bad.length} of ${rows.length} outside \`scripts/size-budget.json\`: ${bad.map((r) => `\`${r.name}\` (${r.status})`).join(', ')}.`);
    lines.push('', enforce ? 'The budget is enforced: this fails the job.' : 'Report only: the job does not fail.');
    lines.push('If the growth is meant, run `npm run build:lib && node scripts/size-budget.mjs --update` and commit the budget.');
  }
  return lines.join('\n') + '\n';
}

/** 1 only when the budget is enforced and something is outside it. */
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
    budget = budgetFrom(measured, budget.headroomPercent);
    writeFileSync(BUDGET, JSON.stringify(budget, null, 2) + '\n');
    console.log(`wrote scripts/size-budget.json (measured sizes + ${budget.headroomPercent}%)\n`);
  }

  const rows = compare(measured, budget);
  const text = markdown(rows, enforce);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  if (process.env.GITHUB_ACTIONS) {
    for (const r of problems(rows)) {
      const what = r.status === 'over' ? `raw ${cell(r.raw, r.maxRaw)}, gzip ${cell(r.gzip, r.maxGzip)} bytes` : r.status;
      console.log(`::${enforce ? 'error' : 'warning'} title=Library size budget::${r.name}: ${what}`);
    }
  }
  return exitCode(rows, enforce);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
