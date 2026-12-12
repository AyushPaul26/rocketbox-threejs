#!/usr/bin/env node
// Package the built avatars for a release.
//
//   node pipeline/package.mjs [--allow-partial]
//
// Reads out/report.json and out/<Name>.<lod>.glb (from `npm run build`) and
// writes out/release/:
//
//   rocketbox-threejs-<lod>.zip   one per level: every avatar's .glb at that
//                               level, index.json, LICENSE-ROCKETBOX.md, CREDITS.md
//   rocketbox-threejs-thumbs.zip  the 256 px WebP previews, with the same notices
//   index.json                  the manifest: each avatar's id, metadata and
//                               levels with file names, sizes and sha256
//
// The zips are deterministic (fixed timestamps, sorted entries), deflated;
// no dependencies beyond Node 22 (zlib.crc32).
//
// A release must be complete: the script refuses (exit 1) when report.json
// lists failures, when its avatars differ from pipeline/avatars.json, or when
// they were built with different face-shape sets. `--allow-partial` packages
// anyway, with warnings.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { checkId, inside } from './paths.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'out');
const RELEASE = join(OUT, 'release');
const NOTICES = ['LICENSE-ROCKETBOX.md', 'CREDITS.md'];
const PREFIX = 'rocketbox-threejs';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// A minimal zip writer: deflate (or store when that is not smaller), no zip64
// (each archive must stay under 4 GB), DOS time fixed at 1980-01-01.
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    const nameBuf = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const crc = crc32(data);
    const header = (central) => {
      const h = Buffer.alloc(central ? 46 : 30);
      let o = 0;
      h.writeUInt32LE(central ? 0x02014b50 : 0x04034b50, o); o += 4;
      // version made by: 0x03 = Unix in the high byte, so unzip applies the
      // file mode in the external attributes; spec version 2.0 in the low byte
      if (central) { h.writeUInt16LE(0x0314, o); o += 2; }
      h.writeUInt16LE(20, o); o += 2; // version needed
      h.writeUInt16LE(0x0800, o); o += 2; // UTF-8 names
      h.writeUInt16LE(stored ? 0 : 8, o); o += 2;
      h.writeUInt16LE(0, o); o += 2; // time
      h.writeUInt16LE(0x21, o); o += 2; // date 1980-01-01
      h.writeUInt32LE(crc, o); o += 4;
      h.writeUInt32LE(body.length, o); o += 4;
      h.writeUInt32LE(data.length, o); o += 4;
      h.writeUInt16LE(nameBuf.length, o); o += 2;
      h.writeUInt16LE(0, o); o += 2; // extra
      if (central) {
        h.writeUInt16LE(0, o); o += 2; // comment
        h.writeUInt16LE(0, o); o += 2; // disk
        h.writeUInt16LE(0, o); o += 2; // internal attributes
        h.writeUInt32LE((0o100644 << 16) >>> 0, o); o += 4; // external: a regular file
        h.writeUInt32LE(offset, o);
      }
      return h;
    };
    const local = Buffer.concat([header(false), nameBuf, body]);
    centrals.push(Buffer.concat([header(true), nameBuf]));
    locals.push(local);
    offset += local.length;
    if (offset > 0xffffffff) throw new Error('zip over 4 GB: needs zip64');
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length, 8);
  end.writeUInt16LE(centrals.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

// Reasons the report is not a complete release; empty when it is.
function incomplete(report, catalogue) {
  const problems = [];
  if (report.failed?.length) {
    problems.push(`${report.failed.length} avatar(s) failed to build: ${report.failed.map((f) => f.name).join(', ')}`);
  }
  const built = new Set(report.avatars.map((a) => a.name));
  const listed = new Set(catalogue.avatars.map((a) => a.id));
  const missing = [...listed].filter((id) => !built.has(id));
  const extra = [...built].filter((id) => !listed.has(id));
  if (report.avatars.length !== catalogue.avatars.length || missing.length || extra.length) {
    problems.push(
      `report.json has ${report.avatars.length} avatars, pipeline/avatars.json ${catalogue.avatars.length}` +
        (missing.length ? `; not built: ${missing.join(', ')}` : '') +
        (extra.length ? `; not in the catalogue: ${extra.join(', ')}` : ''),
    );
  }
  const sets = new Set(report.avatars.map((a) => JSON.stringify(a.morphs)));
  if (report.morphs === 'mixed' || sets.size > 1) {
    problems.push(`the avatars were built with different --morphs sets: ${[...sets].join(' ')}`);
  }
  return problems;
}

function main() {
  const allowPartial = process.argv.slice(2).includes('--allow-partial');
  const unknown = process.argv.slice(2).filter((a) => a !== '--allow-partial');
  if (unknown.length) throw new Error(`unknown argument ${unknown[0]}`);
  const reportFile = join(OUT, 'report.json');
  if (!existsSync(reportFile)) throw new Error('no out/report.json: run `npm run build` first');
  const report = JSON.parse(readFileSync(reportFile, 'utf8'));
  const catalogue = JSON.parse(readFileSync(join(ROOT, 'pipeline', 'avatars.json'), 'utf8'));
  const problems = incomplete(report, catalogue);
  if (problems.length) {
    for (const p of problems) console.error(`${allowPartial ? 'warning' : 'error'}: ${p}`);
    if (!allowPartial) {
      console.error('Not packaging an incomplete release. Rebuild, or pass --allow-partial to package what is there.');
      process.exit(1);
    }
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const notices = NOTICES.map((name) => ({ name, data: readFileSync(join(ROOT, name)) }));
  const levels = Object.keys(report.lods);

  const index = {
    name: PREFIX,
    version: pkg.version,
    upstream: { repository: report.upstream.repository, commit: report.upstream.commit },
    copyright: report.copyright,
    license: 'MIT (see LICENSE-ROCKETBOX.md)',
    textureFormat: report.textureFormat,
    extensions: [...new Set(report.avatars.flatMap((a) => Object.values(a.lods).flatMap((l) => l.extensions)))].sort(),
    levels: Object.fromEntries(levels.map((lod) => [lod, {
      ...report.lods[lod],
      morphs: report.lods[lod].morphs ?? report.morphs,
      archive: `${PREFIX}-${lod}.zip`,
    }])),
    avatars: [],
  };

  const files = Object.fromEntries(levels.map((lod) => [lod, []]));
  const thumbs = [];
  for (const a of report.avatars) {
    checkId(a.name);
    const entry = {
      id: a.name,
      category: a.category,
      gender: a.gender,
      age: a.age,
      profession: a.profession,
      bones: a.raw.bones,
      thumbnail: null,
      levels: {},
    };
    if (a.thumbnail && existsSync(inside(OUT, a.thumbnail))) {
      const data = readFileSync(inside(OUT, a.thumbnail));
      entry.thumbnail = { file: a.thumbnail, bytes: data.length, sha256: sha256(data) };
      thumbs.push({ name: a.thumbnail, data });
    }
    for (const lod of levels) {
      const s = a.lods[lod];
      const data = readFileSync(inside(OUT, s.file));
      if (data.length !== s.bytes) throw new Error(`${s.file} changed since the build (${data.length} bytes, report says ${s.bytes})`);
      entry.levels[lod] = {
        file: s.file,
        bytes: s.bytes,
        gzipBytes: s.gzipBytes,
        sha256: sha256(data),
        triangles: s.triangles,
        vertices: s.vertices,
        morphTargets: s.morphTargets,
        textures: s.textures.length,
      };
      files[lod].push({ name: s.file, data });
    }
    index.avatars.push(entry);
  }

  rmSync(RELEASE, { recursive: true, force: true });
  mkdirSync(RELEASE, { recursive: true });
  // The manifest inside each zip lists the avatars; archive sizes and hashes
  // are only in the copy next to the zips (a zip can't hash itself).
  const inner = Buffer.from(`${JSON.stringify(index, null, 2)}\n`);
  const archives = {};
  for (const [lod, entries] of [...Object.entries(files), ['thumbs', thumbs]]) {
    const name = `${PREFIX}-${lod}.zip`;
    const t0 = Date.now();
    const data = zip([...entries, ...notices, { name: 'index.json', data: inner }]);
    writeFileSync(join(RELEASE, name), data);
    archives[lod] = { file: name, bytes: data.length, sha256: sha256(data), entries: entries.length };
    console.log(`${name.padEnd(30)} ${(data.length / 2 ** 20).toFixed(1).padStart(7)} MB  ${entries.length} files  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  index.archives = archives;
  writeFileSync(join(RELEASE, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  for (const n of notices) writeFileSync(join(RELEASE, n.name), n.data);
  console.log(`wrote out/release/ (${index.avatars.length} avatars, levels ${levels.join(', ')})`);
}

main();
