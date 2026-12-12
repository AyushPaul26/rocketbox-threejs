# Roadmap

## Phase 1: done

Three trial avatars converted and measured: `Female_Adult_01`,
`Male_Adult_01` and `Business_Female_01`. Details in
[docs/phase1.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase1.md).

- The conversion pipeline: Blender (`pipeline/convert.py`) with rebuilt
  materials, a clean rest pose in metres and the face shapes as morph targets,
  then glTF-Transform (`pipeline/build.mjs`) with the static-body split, WebP
  textures and meshopt compression.
- Four levels: `high`, `mid`, `low` and `full`, and a size report.
- Face-shape sets: ARKit and visemes by default, `--morphs` for other
  selections.
- A catalogue of the upstream avatars and animations
  ([docs/catalog.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/catalog.md)).
- The `rocketbox-threejs` loader: `loadAvatar`, `Avatar` (face shapes by name,
  bones, clones, reference-counted disposal), `AvatarAnimator` (crossfades,
  in-place root motion, bone-name matching) and `avatarLod`, with tests.
- A demo with a gallery and a viewer, headless screenshots and a leak check.
- CI for the loader (lint, typecheck, tests, build).

## Phase 2: done

All 115 avatars converted, 0 failed. Details in
[docs/phase2.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase2.md).

- The downloader (`npm run download`): the 1,331 source files (10.24 GB, GB
  of 2^30 bytes) at the pinned commit, each checked by size and content hash.
- The whole catalogue built in parallel (`npm run build`, with `--category`,
  `--jobs` and `--resume`): 216 s for all 115 avatars and four levels on an
  Apple M3 Pro, with 256 px WebP thumbnails.
- Fixes found on the way: the facing of the three rigs without a nose bone,
  loose vertices, texture names with variant suffixes, morph normals that
  were clamped, and Blender errors that exited with status 0.
- Release packaging (`npm run package`): one zip per level plus a manifest
  with sha256 hashes, refused when the build is incomplete. Measured totals
  (MB of 2^20 bytes): `high` 358.5 MB, `mid` 129.1 MB, `low` 59.0 MB, `full`
  185.3 MB.
- The release `v0.1.0`, with these zips, is to be published on the
  [releases page](https://github.com/ch-bas/rocketbox-threejs/releases).

Questions settled on the whole library:

- hair: `BLEND` with a small `alphaTest` stays the default; alpha clip at 0.5
  looks the same on the hair shells that show from behind (see
  [[Materials and rendering tips]]);
- the `low` simplification keeps 50 to 75% of the triangles (62% overall) and
  holds helmets, visors, glasses and headwear; extreme face shapes on it were
  checked on 8 avatars, not all;
- the upstream oddities are listed in
  [docs/phase2.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase2.md#upstream-problems-found)
  and on [[The avatar library]].

## Phase 3: animation, next

Shared animation clips for both rigs, converted from the Rocketbox animation
files. The catalogue lists all 471 clips and a shortlist of 25 for a house or
walkthrough app; the size of the converted clips is to be measured before
choosing how many to ship. See [[Rig and animation]].

## Later

- A KTX2 texture option (ETC1S colour, UASTC normal maps) for scenes with many
  avatars, once `toktx` is part of the toolchain. It cuts texture GPU memory
  four to eight times.
- The loader on npm.
- The demo on GitHub Pages. The workflow exists, but it still expects loose
  `.glb` files and `report.json` as release assets, not the zips.

Nothing on this page has a date. Progress is tracked in the
[issues](https://github.com/ch-bas/rocketbox-threejs/issues) and the
[changelog](https://github.com/ch-bas/rocketbox-threejs/blob/main/CHANGELOG.md).
