# rocketbox-threejs

The Microsoft Rocketbox avatars, converted to optimised glTF for three.js.

[![CI](https://github.com/ch-bas/rocketbox-threejs/actions/workflows/ci.yml/badge.svg)](https://github.com/ch-bas/rocketbox-threejs/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
<!-- Replace with https://img.shields.io/npm/v/rocketbox-threejs once the package is published. -->
[![npm: not yet published](https://img.shields.io/badge/npm-not%20yet%20published-lightgrey.svg)](https://www.npmjs.com/package/rocketbox-threejs)

<p align="center">
  <img src="docs/phase1/Female_Adult_01.mid.jpg" alt="Female_Adult_01 at the mid level" width="260">
  <img src="docs/phase1/Male_Adult_01.mid-face.jpg" alt="Male_Adult_01's face with a smile and raised brows" width="260">
  <img src="docs/phase1/Business_Female_01.mid.jpg" alt="Business_Female_01 at the mid level" width="260">
</p>

<!-- Demo screenshots (docs/demo/) go here. -->

[Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) is a
library of 115 rigged, MIT-licensed human avatars with facial blendshapes,
made for research and VR. Its sources are FBX files and uncompressed TGA
textures, about 10 GB in all. This project turns them into small `.glb` files
that three.js loads directly, and adds a small loader for face shapes,
animation and detail levels.

> **Status:** phase 1 is done: three trial avatars convert with their skin
> and face shapes, and the loader library is written and tested. The whole
> library comes next (see the [roadmap](#roadmap)). Findings and measured
> sizes: [docs/phase1.md](docs/phase1.md).

## Contents

- [Features](#features)
- [The avatars](#the-avatars)
- [Quick start](#quick-start)
- [Use the files directly](#use-the-files-directly)
- [Building from source](#building-from-source)
- [Project layout](#project-layout)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Credits and licence](#credits-and-licence)

## Features

- **Small files.** WebP textures and meshopt-compressed geometry: about
  1.1 MB per avatar at `mid` and 0.5 MB at `low`, from 37 to 230 MB of
  source files per avatar.
- **Plain glTF.** Standard `.glb` files that load with three.js's own
  `GLTFLoader` and `MeshoptDecoder`, or in any glTF viewer that reads
  `EXT_meshopt_compression` and `EXT_texture_webp`.
- **Clean rigs.** Metres, feet on y = 0, facing +Z, an identity root, and the
  original 3ds Max Biped bone names and axes, so Rocketbox animations still
  match bone for bone.
- **Face shapes.** ARKit blendshapes and visemes in every file, for face
  tracking and lip sync; all 175 upstream shapes in a separate file.
- **Fixed materials.** Colour maps no longer tinted, hair cards that do not
  shine like glass, body and head never transparent, roughness derived from
  the specular maps.
- **A small loader** (`rocketbox-threejs`, TypeScript, no dependencies beyond
  three.js): load by name, set face shapes by name, play clips with
  crossfades and in-place walking, switch detail levels by distance, and
  dispose shared GPU resources safely.

## The avatars

115 avatars at the pinned upstream commit
([docs/catalog.md](docs/catalog.md)):

| Category    | Female |   Male |   Total |
| ----------- | -----: | -----: | ------: |
| Adults      |     19 |     21 |      40 |
| Children    |      2 |      2 |       4 |
| Professions |     20 |     51 |      71 |
| **All**     | **41** | **74** | **115** |

Professions: business 11, fire 10, construction 9, medical 8, military 8,
police 8, sports 6, pilot 5, security 2, and one each of chef, delivery,
gardener and wood (names from the upstream prefixes).

### Levels

Each avatar is written as `<Name>.<level>.glb`:

| Level  | Textures | Mesh                                   | Face shapes | Size (trial avatars) |
| ------ | -------- | -------------------------------------- | ----------: | -------------------: |
| `mid`  | 1024 px  | full, 7,400 to 9,000 triangles         |          67 |      1.08 to 1.19 MB |
| `low`  | 512 px   | simplified to about 60% of the triangles |        67 |      0.51 to 0.54 MB |
| `full` | 1024 px  | full                                   |         175 |      1.50 to 1.64 MB |
| `high` | 2048 px  | full                                   |          67 |     built on request |

`mid` is the default; `low` is meant for crowds and phones. A server that
gzips `.glb` files saves roughly another 28% (`mid`) to 45% (`low`).

### Face shapes

The default files keep 67 of the 175 upstream shapes:

- **ARKit** (52): `AK_01_BrowDownLeft` to `AK_52_TongueOut`, the set web face
  tracking uses;
- **visemes** (15): `AA_VI_00_Sil` to `AA_VI_14_U`, the Oculus lip-sync set.

`full` adds the FACS action units (`AU_…`, 48), SRanipal (`SR_…`, 42) and the
Headbox jaw, tongue and nostril extras (`HB_…`, 17), for research and VR face
trackers. Other selections can be built with `--morphs` (see
[Building from source](#building-from-source)).

## Quick start

The loader is not on npm yet. Until it is, build it from this repository
(`npm install && npm run build:lib`, output in `src/dist/`) and depend on the
`src/` folder. Once published:

```bash
npm install rocketbox-threejs three
```

The `.glb` files are not in git. Build them (see
[Building from source](#building-from-source)) and serve them from your app,
for example from `/avatars/`.

### Load an avatar

```ts
import { loadAvatar } from 'rocketbox-threejs';

const avatar = await loadAvatar({ id: 'Female_Adult_01', lod: 'mid', baseUrl: '/avatars' }, { castShadow: true });
scene.add(avatar.scene);
```

`loadAvatar` also takes a plain URL (`'/avatars/Female_Adult_01.full.glb'`)
and an optional `GLTFLoader` of your own, which must have the meshopt decoder
set.

### Set a face shape

```ts
avatar.setMorph('AK_44_MouthSmileLeft', 0.8);
avatar.setMorph('AK_45_MouthSmileRight', 0.8);
avatar.setMorph('AA_VI_13_O', 0.5); // viseme "O"

console.log([...avatar.morphs.keys()]); // every shape in the file
avatar.resetMorphs();
```

`setMorph` sets the shape on every mesh that carries it (head, eyelashes)
and returns `false` when the file has no shape of that name.

### Play an animation

`AvatarAnimator` plays any `AnimationClip` whose tracks use the Biped bone
names (`Bip01 Pelvis` or `Bip01_Pelvis`, …), with crossfades. Converted
shared clips are planned for phase 3; until then, bring your own.

```ts
import { Clock } from 'three';
import { AvatarAnimator } from 'rocketbox-threejs';

const animator = new AvatarAnimator(avatar, { fade: 0.3 });
animator.play(idleClip);
// later: crossfade to a walk that stays in place
animator.play(walkClip, { inPlace: true, fade: 0.5 });

const clock = new Clock();
renderer.setAnimationLoop(() => {
  animator.update(clock.getDelta());
  renderer.render(scene, camera);
});
```

### Switch detail levels

```ts
import { Group } from 'three';
import { avatarLod, loadAvatar } from 'rocketbox-threejs';

const [mid, low] = await Promise.all([
  loadAvatar({ id: 'Male_Adult_01', lod: 'mid', baseUrl: '/avatars' }),
  loadAvatar({ id: 'Male_Adult_01', lod: 'low', baseUrl: '/avatars' }),
]);
const person = new Group();
person.add(mid.scene, low.scene);
scene.add(person);

// each frame: low beyond 12 m, with a 10% band against flicker
avatarLod(camera, person, { mid, low }, { low: 12, hysteresis: 0.1 });
```

Each copy has its own skeleton, so give each its own `AvatarAnimator`, or
animate only the one showing.

### Copies and clean-up

```ts
const second = avatar.clone(); // own bones and face weights, shared GPU data
scene.add(second.scene);

second.dispose(); // the GPU data stays: the original still uses it
avatar.dispose(); // last user: geometries, materials and textures are freed
```

The whole API, checked against the source: [docs/api.md](docs/api.md).

## Use the files directly

No loader library is needed to show an avatar; the files only need three's
meshopt decoder:

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.loadAsync('/avatars/Female_Adult_01.mid.glb');
scene.add(gltf.scene);

// face shapes are morph targets on the head and hair meshes
gltf.scene.traverse((object) => {
  const index = object.morphTargetDictionary?.AK_25_JawOpen;
  if (index !== undefined) object.morphTargetInfluences[index] = 0.4;
});
```

Things to know:

- GLTFLoader replaces the spaces in node names with underscores:
  `Bip01 L Thigh` becomes `Bip01_L_Thigh` (the original is kept in
  `userData.name`).
- The hair and eyelash material is alpha-blended. Setting
  `material.alphaTest = 0.02` and drawing the hair after the body
  (`renderOrder`) avoids most sorting artefacts.
- The body is a separate mesh without morph targets, which keeps the GPU
  morph data small; the head and hair carry the face shapes.

## Building from source

Requirements:

- Node 22.12 or later;
- [Blender](https://www.blender.org/) 4.2 or later (tested with 5.3.1), run
  without its window. Set `BLENDER` if it is not at
  `/Applications/Blender.app/Contents/MacOS/Blender`.

```bash
npm install
node pipeline/download.mjs   # the original FBX and TGA files, into cache/
npm run build                # Blender, then optimise: out/<Name>.<level>.glb and out/report.json
```

The download takes the sources from the archived Rocketbox repository at a
fixed commit (`pipeline/upstream.json`) and lays them out in `cache/` as
upstream does: `cache/<Category>/<Name>/Export/*.fbx` and
`cache/<Category>/<Name>/Textures/*.tga`. Neither the sources nor the
converted files are committed.

The build has two steps:

1. `pipeline/convert.py` (Blender): FBX to glTF. Rebuilds the materials from
   the textures on disk, applies the armature's scale and turn so the rest
   pose stands in metres on the ground, limits skin weights to 4 per vertex
   and exports the shape keys as morph targets.
2. `pipeline/build.mjs` (glTF-Transform, meshoptimizer, sharp): per level,
   moves the body into a mesh without morph targets, keeps the chosen face
   shapes, simplifies the `low` mesh, resizes the textures and encodes them
   as WebP, then quantises and compresses the geometry with meshopt.

Options:

```bash
node pipeline/build.mjs --only Male_Adult_01        # one avatar
node pipeline/build.mjs --skip-blender              # optimise again from out/raw/
node pipeline/build.mjs --morphs arkit,visemes,facs # sets: arkit, visemes, facs, sranipal, extras; or all
```

One avatar by hand in Blender:

```bash
Blender -b -P pipeline/convert.py -- --input cache/Adults/Male_Adult_01/Export \
  --name Male_Adult_01 --output out/raw/Male_Adult_01.glb [--alpha clip] [--no-roughness]
```

The demo page browses what the build wrote:

```bash
npm run demo          # http://localhost:5173, serves out/
npm run screenshots   # headless screenshots to docs/phase1/
```

The loader library:

```bash
npm run lint       # ESLint everywhere, Prettier on src/
npm run typecheck
npm test           # Vitest
npm run build:lib  # writes src/dist/
```

## Project layout

```
pipeline/   download, Blender conversion (convert.py), optimisation (build.mjs),
            upstream catalogue (catalog.mjs, avatars.json, animations.json)
src/        the rocketbox-threejs loader: lib/ (source), test/ (Vitest)
demo/       a Vite page to browse the converted avatars
docs/       phase reports, the upstream catalogue, the API reference
cache/      downloaded sources (not committed)
out/        build output (not committed)
```

## Roadmap

- **Phase 1, done:** three trial avatars converted and measured, levels of
  detail, face-shape sets, the loader library and the demo.
  [docs/phase1.md](docs/phase1.md)
- **Phase 2:** the whole library of 115 avatars, published as release assets
  (estimated at about 130 MB for all of them at `mid` and 60 MB at `low`),
  and the demo on GitHub Pages.
- **Phase 3:** shared animation clips for both rigs, converted from the
  Rocketbox animation files ([docs/catalog.md](docs/catalog.md#animations)
  lists them, with a shortlist).
- **Later:** a KTX2 texture option for scenes with many avatars, and the
  loader on npm.

## Contributing

Bug reports, avatar problems and pull requests are welcome: see
[CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Security issues:
[SECURITY.md](SECURITY.md). Changes are listed in
[CHANGELOG.md](CHANGELOG.md).

## Privacy

The demo page counts visits with [GoatCounter](https://www.goatcounter.com/):
no cookies and no personal data. It records which pages and avatars are
viewed, at which level, and which controls are used (Talk, Copy, lighting,
filters, face sliders by shape name). Text typed in the search box is never
sent. The loader library and the `.glb` files contain no tracking.

## Credits and licence

The avatars and animations are from the
[Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
library, MIT License, Copyright (c) 2020 Microsoft. Their licence is kept in
[LICENSE-ROCKETBOX.md](LICENSE-ROCKETBOX.md); credits and the paper to cite
are in [CREDITS.md](CREDITS.md).

The code in this repository (pipeline, loader, demo) is MIT licensed; see
[LICENSE](LICENSE).

This project is not affiliated with or endorsed by Microsoft.
