# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Conversion pipeline: Blender turns the Rocketbox FBX files into glTF with
  rebuilt materials (untinted colour maps, matte hair cards, opaque body and
  head, roughness from the specular maps), a clean rest pose in metres and
  the facial shape keys as morph targets (`pipeline/convert.py`).
- Optimisation into levels of detail with glTF-Transform: `mid` (1024 px
  WebP textures), `low` (512 px, mesh simplified to about 60% of the
  triangles), `high` (2048 px, on request) and `full` (all 175 face shapes);
  meshopt compression, the body split into a mesh without morph targets, and
  a size report (`pipeline/build.mjs`).
- Face-shape sets: the default files keep the ARKit shapes (52) and the
  visemes (15); `--morphs` builds other selections.
- Phase 1: three trial avatars (`Female_Adult_01`, `Male_Adult_01`,
  `Business_Female_01`) converted and measured, about 1.1 MB each at `mid`
  and 0.5 MB at `low` ([docs/phase1.md](docs/phase1.md)).
- A catalogue of the upstream avatars and animations, read from the GitHub
  API without downloading assets ([docs/catalog.md](docs/catalog.md)).
- The `rocketbox-threejs` loader for three.js: `loadAvatar` by URL or by name
  and level, `Avatar` with face shapes by name, bone lookup and reference
  counted disposal of shared GPU resources, `AvatarAnimator` with
  crossfades, in-place root motion and bone-name matching across tools, and
  `avatarLod` for distance-based level switching with hysteresis
  ([docs/api.md](docs/api.md)).
- A demo page to browse the converted avatars, with detail and face-shape
  controls and headless screenshots.
- CI for the loader (lint, typecheck, tests, build) and a GitHub Pages
  workflow for the demo.

[Unreleased]: https://github.com/ch-bas/rocketbox-threejs/commits/main
