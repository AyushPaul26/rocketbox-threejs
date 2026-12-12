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

## Phase 3: animation, done

The 25 clips of the shortlist, converted for both skeletons: 50 clips, 0
failed. Details in
[docs/phase3.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase3.md).

- The downloader for the clips (`node pipeline/download-anims.mjs`) and the
  build (`node pipeline/build-anims.mjs`): each clip is transferred in
  Blender onto the rig of a reference avatar (`Female_Adult_01`,
  `Male_Adult_01`) and packed into one GLB per skeleton.
- Measured: 133.8 MB of FBX became 2.8 MB of glTF, 1.32 MB for the female
  file and 1.46 MB for the male file (MB of 2^20 bytes). At that size all 25
  ship.
- `ClipSet` in the loader (`src/lib/clips.ts`): `clipFor` scales the pelvis
  track to each body, so children keep their feet on the ground, and
  `clipSkeletonFor` finds the set for the four women built on the male
  skeleton.
- Checked on six bodies: no twisted limbs, feet within ±13 mm of the
  ground.
- An animation picker in the demo, and the clips in the release as
  `rocketbox-threejs-animations.zip`.

## Later

- More clips from the 471 upstream ones. Good next picks are listed in the
  [catalogue](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/catalog.md#shortlist-for-a-house-or-walkthrough-app).
- A KTX2 texture option (ETC1S colour, UASTC normal maps) for scenes with many
  avatars, once `toktx` is part of the toolchain. It cuts texture GPU memory
  four to eight times.
- The loader on npm.
- The demo on GitHub Pages. The workflow is ready: it deploys the avatars
  and the clip sets from the release zips, once a release is published.

Nothing on this page has a date. Progress is tracked in the
[issues](https://github.com/ch-bas/rocketbox-threejs/issues) and the
[changelog](https://github.com/ch-bas/rocketbox-threejs/blob/main/CHANGELOG.md).
