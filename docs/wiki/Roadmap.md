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

## Phase 2: next

- The whole library of 115 avatars converted.
- The files published as GitHub release assets. Estimated at about 130 MB for
  all avatars at `mid`, 60 MB at `low` and 180 MB at `full`.
- The demo on GitHub Pages (the workflow exists; it runs by hand until Pages
  is turned on, and takes the avatars from the latest release).

Open questions to settle on more avatars:

- hair: `BLEND` with a small `alphaTest`, or alpha clip (long hair, beards);
- the `low` simplification on extreme face shapes, so far only spot-checked;
- the specular-to-roughness heuristic, tuned by eye on three avatars;
- the upstream oddities: `Female_Adult_16`'s single material and the unused
  wrinkle normal maps (see [[The avatar library]]).

## Phase 3: animation

Shared animation clips for both rigs, converted from the Rocketbox animation
files. The catalogue lists all 471 clips and a shortlist of 25 for a house or
walkthrough app; the size of the converted clips is to be measured before
choosing how many to ship. See [[Rig and animation]].

## Later

- A KTX2 texture option (ETC1S colour, UASTC normal maps) for scenes with many
  avatars, once `toktx` is part of the toolchain. It cuts texture GPU memory
  four to eight times.
- The loader on npm.

Nothing on this page has a date. Progress is tracked in the
[issues](https://github.com/ch-bas/rocketbox-threejs/issues) and the
[changelog](https://github.com/ch-bas/rocketbox-threejs/blob/main/CHANGELOG.md).
