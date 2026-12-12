// Convert the trial avatars with Blender, then optimise them for three.js.
//
//   node pipeline/build.mjs [--skip-blender] [--only Female_Adult_01]
//
// Input:  cache/<Category>/<Name>/Export/*.fbx and Textures/*.tga
// Output: out/raw/<Name>.glb        Blender's export (2048 PNG textures)
//         out/<Name>.<lod>.glb      optimised levels of detail
//         out/report.json           sizes, triangles, bones, morphs, textures
//
// Blender is found through $BLENDER, else the macOS app path.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import {
  dedup,
  prune,
  quantize,
  reorder,
  simplify,
  textureCompress,
  weld,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'cache');
const OUT = join(ROOT, 'out');
const RAW = join(OUT, 'raw');
const BLENDER = process.env.BLENDER ?? '/Applications/Blender.app/Contents/MacOS/Blender';

// Written into every .glb (asset.copyright) and shipped next to them.
const COPYRIGHT = 'Copyright (c) 2020 Microsoft. Microsoft Rocketbox, MIT License';
const NOTICES = ['LICENSE-ROCKETBOX.md', 'CREDITS.md'];

// Levels of detail. Upstream ships one mesh level (hipoly) in these FBX files,
// so the levels differ by texture size, and `low` also simplifies the mesh
// (meshoptimizer, half the triangles; skin weights and morph targets follow).
//
// Face shapes: the default files keep the ARKit set (52) and the visemes (15),
// what web face tracking and lip sync use. `full` keeps all 175 upstream
// shapes (also FACS, SRanipal and the Headbox extras) for research and VR.
const MORPH_SETS = {
  arkit: /^AK_/,
  visemes: /^AA_VI_/,
  facs: /^AU_/,
  sranipal: /^SR_/,
  extras: /^HB_/,
};
const DEFAULT_MORPHS = ['arkit', 'visemes'];
const LODS = {
  high: { texture: 2048, simplify: null },
  mid: { texture: 1024, simplify: null },
  low: { texture: 512, simplify: { ratio: 0.5, error: 0.002 } },
  full: { texture: 1024, simplify: null, morphs: 'all' },
};

// WebP: the smallest download, decoded by every browser three.js supports and
// by GLTFLoader without extra decoders. KTX2 would need the toktx binary and
// pays off in GPU memory, not in download size (see docs/phase1.md).
const TEXTURE_FORMAT = 'webp';
const QUALITY = { color: 85, normal: 90 };

function parseArgs(argv) {
  const args = { skipBlender: false, only: null, morphs: DEFAULT_MORPHS };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--skip-blender') args.skipBlender = true;
    else if (argv[i] === '--only') args.only = argv[++i];
    else if (argv[i] === '--morphs') args.morphs = parseMorphs(argv[++i]);
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

// `--morphs arkit,visemes` (the default) or `--morphs all`.
function parseMorphs(value) {
  if (value === 'all') return 'all';
  const sets = String(value ?? '').split(',').filter(Boolean);
  const unknown = sets.filter((set) => !Object.hasOwn(MORPH_SETS, set));
  if (!sets.length || unknown.length) {
    throw new Error(`--morphs takes "all" or a list of: ${Object.keys(MORPH_SETS).join(', ')}`);
  }
  return sets;
}

// Keep only the face shapes whose names match one of `sets`, on every
// primitive of every mesh, with the mesh's and nodes' weights and the
// targetNames in step.
function keepMorphs(sets) {
  return (doc) => {
    if (sets === 'all') return;
    const keep = (name) => sets.some((set) => MORPH_SETS[set].test(name));
    for (const mesh of doc.getRoot().listMeshes()) {
      const prims = mesh.listPrimitives();
      const count = prims[0]?.listTargets().length ?? 0;
      if (!count) continue;
      const names = mesh.getExtras()?.targetNames;
      if (!Array.isArray(names) || names.length !== count) {
        throw new Error(`mesh ${mesh.getName()}: ${count} targets but no matching targetNames`);
      }
      const kept = names.map((name, i) => (keep(name) ? i : -1)).filter((i) => i >= 0);
      if (!kept.length) throw new Error(`mesh ${mesh.getName()}: none of its ${count} face shapes is in ${sets.join(', ')}`);
      if (kept.length === count) continue;
      for (const prim of prims) {
        const targets = prim.listTargets();
        if (targets.length !== count) throw new Error(`mesh ${mesh.getName()}: primitives disagree on target count`);
        targets.forEach((t, i) => { if (!kept.includes(i)) prim.removeTarget(t); });
      }
      const pick = (weights) => (weights.length === count ? kept.map((i) => weights[i]) : []);
      mesh.setWeights(pick(mesh.getWeights()));
      for (const node of doc.getRoot().listNodes()) {
        if (node.getMesh() === mesh && node.getWeights().length) node.setWeights(pick(node.getWeights()));
      }
      mesh.setExtras({ ...mesh.getExtras(), targetNames: kept.map((i) => names[i]) });
    }
  };
}

function runBlender(path, name) {
  const exportDir = join(CACHE, path, 'Export');
  if (!existsSync(exportDir)) throw new Error(`missing ${exportDir}: download the avatar first`);
  const glb = join(RAW, `${name}.glb`);
  const report = join(RAW, `${name}.json`);
  // A stale export must never pass for a fresh one.
  for (const f of [glb, report]) rmSync(f, { force: true });
  const t0 = Date.now();
  // Without --python-exit-code, a Python exception still exits Blender with 0.
  const res = spawnSync(BLENDER, [
    '-b', '--factory-startup', '--python-exit-code', '1', '-P', join(ROOT, 'pipeline', 'convert.py'), '--',
    '--input', exportDir, '--name', name, '--output', glb, '--report', report,
  ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (res.error) throw new Error(`could not start Blender (${BLENDER}): ${res.error.message}`);
  const lines = `${res.stdout}\n${res.stderr}`.split('\n');
  for (const line of lines) if (line.startsWith('[convert]')) console.log(`  ${line}`);
  if (res.status !== 0 || !existsSync(glb) || !existsSync(report)) {
    console.error(lines.filter((l) => !l.includes('User property type')).slice(-40).join('\n'));
    throw new Error(`Blender failed for ${name}`);
  }
  console.log(`  blender: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// Below these a target delta is export noise: 0.01 mm, or a normal turned by 0.06 degrees.
const NOISE = { POSITION: 1e-5, NORMAL: 1e-3 };
const isStill = (target) => target.listSemantics().every((sem) => {
  const eps = NOISE[sem] ?? 1e-6;
  return target.getAttribute(sem).getArray().every((v) => Math.abs(v) < eps);
});

// Face shapes never move the body primitive, yet glTF gives every primitive of
// a mesh the same targets, and three.js would upload a morph texture for the
// body's ~3000 vertices x 175 targets (~16 MB of GPU memory). Move primitives
// whose targets are all zero into a second mesh on a node with the same skin.
function splitStaticMorphs() {
  return (doc) => {
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh();
      const prims = mesh?.listPrimitives() ?? [];
      if (!prims[0]?.listTargets().length) continue;
      const still = prims.filter((p) => p.listTargets().every(isStill));
      if (!still.length || still.length === prims.length) continue;
      const staticMesh = doc.createMesh(`${mesh.getName()}_static`);
      for (const p of still) {
        mesh.removePrimitive(p);
        for (const t of p.listTargets()) p.removeTarget(t);
        staticMesh.addPrimitive(p);
      }
      const twin = doc.createNode(`${node.getName()}_static`)
        .setMesh(staticMesh)
        .setSkin(node.getSkin())
        .setTranslation(node.getTranslation())
        .setRotation(node.getRotation())
        .setScale(node.getScale());
      const parent = node.getParentNode();
      if (parent) parent.addChild(twin);
      else for (const scene of doc.getRoot().listScenes()) if (scene.listChildren().includes(node)) scene.addChild(twin);
    }
  };
}

// meshopt() at level 'medium' quantizes every attribute of the morph targets
// too, and morph NORMAL deltas are stored as normalized integers there, so
// they are clamped to [-1, 1]; the raw deltas reach about 2 (a normal that
// flips), which bent jaw and eyelid normals by up to 60 degrees. So this is
// meshopt() with the morph normals left as float (meshopt still compresses
// them): reorder, quantize (positions 14 bits, normals 10, UVs 12, weights 8;
// morph positions too), EXT_meshopt_compression.
//
// Float data compresses poorly unless its low mantissa bits are zero, so the
// morph normal deltas are first rounded to a grid of 2^-10 (about the step of
// 10-bit normals, without the clamp), and vertex deltas shorter than 1e-3
// (0.06 degrees, export noise) are zeroed.
const MORPH_NORMAL_STEP = 2 ** -10;
function roundMorphNormals() {
  return (doc) => {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        for (const target of prim.listTargets()) {
          const normal = target.getAttribute('NORMAL');
          if (!normal) continue;
          const a = normal.getArray().slice();
          for (let i = 0; i < a.length; i += 3) {
            if (Math.hypot(a[i], a[i + 1], a[i + 2]) < NOISE.NORMAL) a[i] = a[i + 1] = a[i + 2] = 0;
            else for (let k = i; k < i + 3; k++) a[k] = Math.round(a[k] / MORPH_NORMAL_STEP) * MORPH_NORMAL_STEP;
          }
          normal.setArray(a);
        }
      }
    }
  };
}

function meshoptKeepMorphNormals() {
  return async (doc) => {
    await doc.transform(
      roundMorphNormals(),
      reorder({ encoder: MeshoptEncoder, target: 'size' }),
      quantize({ pattern: /.*/, patternTargets: /^(POSITION|TEXCOORD_\d+)$/ }),
    );
    doc.createExtension(EXTMeshoptCompression).setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  };
}

async function optimise(io, name, lod, opts, morphs) {
  const doc = await io.read(join(RAW, `${name}.glb`));
  doc.getRoot().getAsset().copyright = COPYRIGHT;
  const steps = [keepMorphs(opts.morphs ?? morphs), dedup(), prune(), splitStaticMorphs()];
  if (opts.simplify) {
    await MeshoptSimplifier.ready;
    steps.push(weld(), simplify({ simplifier: MeshoptSimplifier, ...opts.simplify }));
  }
  steps.push(
    textureCompress({
      encoder: sharp, targetFormat: TEXTURE_FORMAT, resize: [opts.texture, opts.texture],
      quality: QUALITY.normal, slots: /^normalTexture$/,
    }),
    textureCompress({
      encoder: sharp, targetFormat: TEXTURE_FORMAT, resize: [opts.texture, opts.texture],
      quality: QUALITY.color, slots: /^(baseColorTexture|metallicRoughnessTexture)$/,
    }),
    meshoptKeepMorphNormals(),
    prune(),
  );
  await doc.transform(...steps);
  const file = join(OUT, `${name}.${lod}.glb`);
  await io.write(file, doc);
  return file;
}

function stats(doc, file) {
  const root = doc.getRoot();
  let triangles = 0;
  let vertices = 0;
  let morphTargets = 0;
  let morphNames = [];
  for (const mesh of root.listMeshes()) {
    const names = mesh.getExtras()?.targetNames;
    if (Array.isArray(names) && names.length > morphNames.length) morphNames = names;
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      triangles += (idx ? idx.getCount() : pos.getCount()) / 3;
      vertices += pos.getCount();
      morphTargets = Math.max(morphTargets, prim.listTargets().length);
    }
  }
  const textures = root.listTextures().map((t) => {
    const size = t.getSize() ?? [0, 0];
    return {
      name: t.getName(),
      mimeType: t.getMimeType(),
      width: size[0],
      height: size[1],
      bytes: t.getImage()?.byteLength ?? 0,
    };
  });
  const textureBytes = textures.reduce((s, t) => s + t.bytes, 0);
  const bytes = statSync(file).size;
  return {
    file: basename(file),
    bytes,
    // What a server that gzips .glb sends (meshopt data is built to be gzipped).
    gzipBytes: gzipSync(readFileSync(file), { level: 9 }).byteLength,
    textureBytes,
    otherBytes: bytes - textureBytes,
    triangles,
    vertices,
    bones: Math.max(0, ...root.listSkins().map((s) => s.listJoints().length)),
    morphTargets,
    morphTargetNames: morphNames,
    textures,
    extensions: root.listExtensionsUsed().map((e) => e.extensionName),
  };
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;

function printTable(rows) {
  const head = ['avatar', 'lod', 'size', 'gzip', 'textures', 'geometry', 'tris', 'verts', 'bones', 'morphs', 'texture sizes'];
  const body = rows.map((r) => [
    r.avatar, r.lod, mb(r.bytes), mb(r.gzipBytes), mb(r.textureBytes), mb(r.otherBytes),
    String(r.triangles), String(r.vertices), String(r.bones), String(r.morphTargets),
    [...new Set(r.textures.map((t) => `${t.width}`))].join('/') + ` ${r.textures[0]?.mimeType.split('/')[1] ?? ''} x${r.textures.length}`,
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const line = (cells) => cells.map((c, i) => (i < 2 || i === 10 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ');
  console.log(`\n${line(head)}\n${widths.map((w) => '-'.repeat(w)).join('  ')}`);
  for (const b of body) console.log(line(b));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const upstream = JSON.parse(readFileSync(join(ROOT, 'pipeline', 'upstream.json'), 'utf8'));
  const avatars = upstream.trial
    .map((path) => ({ path, name: basename(path), category: path.split('/')[0] }))
    .filter((a) => !args.only || a.name === args.only);
  mkdirSync(RAW, { recursive: true });
  for (const f of NOTICES) copyFileSync(join(ROOT, f), join(OUT, f));

  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

  const rows = [];
  const report = { upstream, copyright: COPYRIGHT, textureFormat: TEXTURE_FORMAT, morphs: args.morphs, lods: LODS, avatars: [] };
  const reportFile = join(OUT, 'report.json');
  // With --only, keep the other avatars' entries from the last full run.
  const previousReport = args.only && existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) : null;
  if (previousReport && JSON.stringify(previousReport.morphs) !== JSON.stringify(args.morphs)) {
    throw new Error(`out/report.json was built with --morphs ${previousReport.morphs}; rebuild all avatars to change it`);
  }
  const previous = previousReport?.avatars ?? [];
  for (const a of avatars) {
    console.log(`\n${a.path}`);
    if (!args.skipBlender) runBlender(a.path, a.name);
    const fbx = JSON.parse(readFileSync(join(RAW, `${a.name}.json`), 'utf8'));
    const rawFile = join(RAW, `${a.name}.glb`);
    const entry = { name: a.name, category: a.category, morphs: args.morphs, fbx, lods: {} };
    entry.raw = stats(await io.read(rawFile), rawFile);
    rows.push({ avatar: a.name, lod: 'raw', ...entry.raw });
    for (const [lod, opts] of Object.entries(LODS)) {
      const t0 = Date.now();
      const file = await optimise(io, a.name, lod, opts, args.morphs);
      const s = stats(await io.read(file), file);
      entry.lods[lod] = s;
      rows.push({ avatar: a.name, lod, ...s });
      console.log(`  ${lod}: ${mb(s.bytes)} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
    report.avatars.push(entry);
  }
  for (const old of previous) if (!report.avatars.some((a) => a.name === old.name)) report.avatars.push(old);
  report.avatars.sort((a, b) => upstream.trial.findIndex((p) => p.endsWith(`/${a.name}`)) - upstream.trial.findIndex((p) => p.endsWith(`/${b.name}`)));

  writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
  printTable(rows);
  console.log(`\nwrote ${join('out', 'report.json')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
