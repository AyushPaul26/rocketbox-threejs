#!/usr/bin/env node
// Package the built avatars for a release.
//
//   node pipeline/package.mjs
//
// Reads out/report.json and out/<Name>.<lod>.glb (from `npm run build`) and
// writes out/release/:
//
//   rocketbox-three-<lod>.zip   one per level: every avatar's .glb at that
//                               level, index.json, LICENSE-ROCKETBOX.md, CREDITS.md
//   rocketbox-three-thumbs.zip  the 256 px WebP previews, with the same notices
//   index.json                  the manifest: each avatar's id, metadata and
//                               levels with file names, sizes and sha256
//
// The zips are deterministic (fixed timestamps, sorted entries), deflated;
// no dependencies beyond Node 22 (zlib.crc32).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'out');
const RELEASE = join(OUT, 'release');
const NOTICES = ['LICENSE-ROCKETBOX.md', 'CREDITS.md'];
const PREFIX = 'rocketbox-three';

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
      if (central) { h.writeUInt16LE(20, o); o += 2; } // version made by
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
        h.writeUInt32LE(offset, o); o += 4;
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

function main() {
  const reportFile = join(OUT, 'report.json');
  if (!existsSync(reportFile)) throw new Error('no out/report.json: run `npm run build` first');
  const report = JSON.parse(readFileSync(reportFile, 'utf8'));
  if (report.failed?.length) {
    console.warn(`warning: ${report.failed.length} avatars failed to build and are left out: ${report.failed.map((f) => f.name).join(', ')}`);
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
    if (a.thumbnail && existsSync(join(OUT, a.thumbnail))) {
      const data = readFileSync(join(OUT, a.thumbnail));
      entry.thumbnail = { file: a.thumbnail, bytes: data.length, sha256: sha256(data) };
      thumbs.push({ name: a.thumbnail, data });
    }
    for (const lod of levels) {
      const s = a.lods[lod];
      const data = readFileSync(join(OUT, s.file));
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
