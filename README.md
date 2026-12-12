# rocketbox-threejs

The Microsoft Rocketbox avatars, converted to optimised glTF for three.js.

[![CI](https://github.com/ch-bas/rocketbox-threejs/actions/workflows/ci.yml/badge.svg)](https://github.com/ch-bas/rocketbox-threejs/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
<!-- Replace with https://img.shields.io/npm/v/rocketbox-threejs once the package is published. -->
[![npm: not yet published](https://img.shields.io/badge/npm-not%20yet%20published-lightgrey.svg)](https://www.npmjs.com/package/rocketbox-threejs)

<p align="center">
  <img src="docs/phase2/contact-sheet.jpg" alt="All 115 avatars at the mid level" width="720">
</p>

<p align="center">
  <img src="docs/demo/gallery-desktop.jpg" alt="The demo's gallery: avatar cards with filters for category, gender, age and profession" width="400">
  <img src="docs/demo/viewer-desktop.jpg" alt="The demo's viewer: Female_Adult_01 with the level switch, file stats and face-shape sliders" width="400">
  <img src="docs/demo/viewer-phone.jpg" alt="The viewer on a phone" width="140">
</p>

[Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) is a
library of 115 rigged, MIT-licensed human avatars with facial blendshapes,
made for research and VR. Its sources are FBX files and uncompressed TGA
textures, about 10 GB in all. This project turns them into small `.glb` files
that three.js loads directly, and adds a small loader for face shapes,
animation and detail levels.

> **Status:** phases 1 and 2 are done. All 115 avatars convert, none fails,
> in four levels:
>
> | Level  | 115 avatars | gzip     | Per avatar |
> | ------ | ----------: | -------: | ---------: |
> | `high` |    358.5 MB | 331.2 MB |    3.12 MB |
> | `mid`  |    129.1 MB | 102.4 MB |    1.12 MB |
> | `low`  |     59.0 MB |  37.9 MB |    0.51 MB |
> | `full` |    185.3 MB | 117.6 MB |    1.61 MB |
>
> The loader library is written and tested. Shared animation clips come
> next (see the [roadmap](#roadmap)). Findings:
> [docs/phase1.md](docs/phase1.md), [docs/phase2.md](docs/phase2.md).

## Download

The converted files are published as zips on the
[releases page](https://github.com/ch-bas/rocketbox-threejs/releases), from
release `v0.1.0` on (not published yet). Each zip holds every avatar at one
level, plus `index.json` (each avatar's metadata, file sizes and sha256),
`LICENSE-ROCKETBOX.md` and `CREDITS.md`:

| File                           |     Size |
| ------------------------------ | -------: |
| `rocketbox-threejs-mid.zip`    | 102.4 MB |
| `rocketbox-threejs-low.zip`    |  38.0 MB |
| `rocketbox-threejs-full.zip`   | 117.6 MB |
| `rocketbox-threejs-high.zip`   | 331.3 MB |
| `rocketbox-threejs-thumbs.zip` |   0.5 MB |

The thumbs zip holds a 256 px WebP preview of each avatar. A copy of
`index.json` next to the zips also lists their sizes and sha256. MB here is
2^20 bytes. To use one avatar, unzip a level and copy its `.glb` files to
your app.

## Contents

- [Download](#download)
- [Features](#features)
- [The avatars](#the-avatars)
- [Quick start](#quick-start)
- [Use the files directly](#use-the-files-directly)
- [Examples](examples/)
- [Building from source](#building-from-source)
- [Project layout](#project-layout)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Credits and licence](#credits-and-licence)

## Features

- **Small files.** WebP textures and meshopt-compressed geometry: 1.12 MB
  per avatar at `mid` and 0.51 MB at `low` on average, from 37 to 230 MB of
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
([docs/catalog.md](docs/catalog.md)), all converted:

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

Each avatar is written as `<Name>.<level>.glb`, in all four levels:

| Level  | Textures | Mesh                                          | Face shapes | Size per avatar |
| ------ | -------- | --------------------------------------------- | ----------: | --------------: |
| `mid`  | 1024 px  | full, 4,344 to 15,517 triangles               |          67 | 0.37 to 2.15 MB |
| `low`  | 512 px   | simplified: 50 to 75% of the triangles kept   |          67 | 0.16 to 0.96 MB |
| `full` | 1024 px  | full                                          |         175 | 0.47 to 2.79 MB |
| `high` | 2048 px  | full                                          |          67 | 1.16 to 7.24 MB |

`mid` is the default; `low` is meant for crowds and phones; over all 115
avatars it keeps 62% of the triangles. A server that gzips `.glb` files saves
another 21% at `mid` and 36% at `low` (totals over all avatars). Sizes in MB
of 2^20 bytes, from `out/report.json`.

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

Runnable examples to copy from are in [`examples/`](examples/): a single
HTML file without a build step, the loader with Vite (a crowd with two
levels of detail), React Three Fiber, and MediaPipe face tracking.

The loader is not on npm yet. Until it is, build it from this repository
and depend on the `src/` folder:

```bash
npm install
npm run build:lib   # writes src/dist/; a fresh checkout has no dist/ until then
```

In your app, `npm install ../rocketbox-threejs/src` (or a `file:` or
workspace dependency). A linked install like this can resolve a second copy
of three.js, the one in the repository's own `node_modules`, and two copies
break `instanceof` checks and shared state. With Vite, dedupe it:

```js
// vite.config.js
export default { resolve: { dedupe: ['three'] } };
```

Once published:

```bash
npm install rocketbox-threejs three
```

The `.glb` files are not in git. Take them from the [release zips](#download),
or build them (see [Building from source](#building-from-source)), and serve
them from your app, for example from `/avatars/`.

### Load an avatar

```ts
import { loadAvatar } from 'rocketbox-threejs';

const avatar = await loadAvatar({ id: 'Female_Adult_01', lod: 'mid', baseUrl: '/avatars' }, { castShadow: true });
scene.add(avatar.scene);
```

`lod` is `'high'`, `'mid'` (the default), `'low'` or `'full'`. `loadAvatar`
also takes a plain URL (`'/avatars/Female_Adult_01.full.glb'`) and an optional
`GLTFLoader` of your own, which must have the meshopt decoder set.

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
import { Timer } from 'three';
import { AvatarAnimator } from 'rocketbox-threejs';

const animator = new AvatarAnimator(avatar, { fade: 0.3 });
animator.play(idleClip);
// later: crossfade to a walk that stays in place
animator.play(walkClip, { inPlace: true, fade: 0.5 });

const timer = new Timer();
timer.connect(document); // no jump in time after the tab was hidden
renderer.setAnimationLoop((time) => {
  timer.update(time);
  animator.update(timer.getDelta());
  renderer.render(scene, camera);
});
```

`Timer` replaces `Clock`, which three.js r187 deprecates (it logs a warning).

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

### Bones

```ts
avatar.getBone('Bip01 Head'); // GLTFLoader's Bip01_Head
avatar.getBone('Bip01'); // undefined: Bip01 is the root node, not a bone
avatar.scene.getObjectByName('Bip01'); // the root node
```

112 avatars have 80 bones. Female_Adult_16 has 53 (no face bones),
Police_Female_01 and Police_Male_02 have 64 (no `Bip01 MNose`): `getBone`
returns `undefined` for a bone the rig lacks, and `AvatarAnimator` drops the
tracks of missing bones.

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
  (`renderOrder`) avoids most sorting artefacts; the loader does this by
  default (its `hair` option).
- The body is a separate mesh without morph targets, which keeps the GPU
  morph data small; the head and hair carry the face shapes.

## Building from source

Requirements:

- Node 22.12 or later;
- [Blender](https://www.blender.org/) 4.2 or later (tested with 5.3.1), run
  without its window. Set `BLENDER` if it is not at
  `/Applications/Blender.app/Contents/MacOS/Blender`;
- disk space: 10.24 GB for the sources and about 6 GB for the build output
  (4.7 GB of it Blender's raw exports in `out/raw/`).

```bash
npm install
npm run download   # the original FBX, TGA and PNG files, into cache/
npm run build      # Blender, then optimise: every avatar, every level, into out/
npm run package    # the release zips and index.json, into out/release/
```

`npm run download` (`pipeline/download.mjs`) takes the 1,331 source files
(10.24 GB) of the 115 avatars from the archived Rocketbox repository at a
fixed commit (`pipeline/upstream.json`) and lays them out in `cache/` as
upstream does: `cache/<Category>/<Name>/Export/*.fbx`,
`cache/<Category>/<Name>/Textures/*.tga` and the PNG preview. It checks every
file's size and content hash against `pipeline/avatars.json`: a file already
in `cache/` is skipped when both match and fetched again when not, so the
download can be stopped and run again. Options: `--only <Name>`, `--category adults|children|professions`,
`--jobs <n>` (default 6), and `--check`, which verifies `cache/` without
downloading. Neither the sources nor the converted files are committed.

The build has two steps:

1. `pipeline/convert.py` (Blender): FBX to glTF. Rebuilds the materials from
   the textures on disk, applies the armature's scale and turn so the rest
   pose stands in metres on the ground, limits skin weights to 4 per vertex
   and exports the shape keys as morph targets.
2. `pipeline/build.mjs` (glTF-Transform, meshoptimizer, sharp): per level,
   moves the body into a mesh without morph targets, keeps the chosen face
   shapes, simplifies the `low` mesh, resizes the textures and encodes them
   as WebP, then quantises and compresses the geometry with meshopt.

The build runs several avatars at once; one that fails is listed under
`failed` in the report and makes the run exit 1, without stopping the others.
The whole library takes about 4 minutes with `--jobs 4` on an Apple M3 Pro.
Options:

```bash
npm run build -- --only Male_Adult_01          # one avatar, any of the 115
npm run build -- --category children           # adults, children or professions
npm run build -- --jobs 6                      # avatars at once (default 4)
npm run build -- --resume                      # skip the steps whose outputs are newer than their inputs
npm run build -- --skip-blender                # optimise again from out/raw/
npm run build -- --morphs arkit,visemes,facs   # sets: arkit, visemes, facs, sranipal, extras; or all
```

What it writes:

```
out/<Name>.<level>.glb    high, mid, low and full
out/thumbs/<Name>.webp    the upstream preview, 256 px
out/raw/                  Blender's export, what convert.py found, logs
out/report.json           sizes, triangles, bones, face shapes, textures, failures
```

`npm run package` (`pipeline/package.mjs`) then writes `out/release/`: one
zip per level, the thumbnails zip and `index.json` (see
[Download](#download)). It refuses an incomplete set: a report with
failures, a different number of avatars than `pipeline/avatars.json`, or
avatars built with different `--morphs` sets. `--allow-partial` packages
anyway.

One avatar by hand in Blender, for the options only `convert.py` has
(`--alpha clip` for alpha-clipped hair, `--no-roughness` for a flat
roughness); then optimise it with `--skip-blender`:

```bash
Blender -b -P pipeline/convert.py -- --input cache/Adults/Male_Adult_01/Export \
  --name Male_Adult_01 --output out/raw/Male_Adult_01.glb \
  --report out/raw/Male_Adult_01.json [--alpha clip] [--no-roughness]
npm run build -- --skip-blender --only Male_Adult_01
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
pipeline/   download (download.mjs), Blender conversion (convert.py),
            optimisation (build.mjs), release zips (package.mjs),
            upstream catalogue (catalog.mjs, avatars.json, animations.json)
src/        the rocketbox-threejs loader: lib/ (source), test/ (Vitest)
demo/       a Vite page to browse the converted avatars
examples/   runnable examples: plain HTML, Vite, React Three Fiber, face tracking
docs/       phase reports, the upstream catalogue, the API reference
cache/      downloaded sources (not committed)
out/        build output: .glb files, thumbs/, raw/, report.json, release/ (not committed)
```

## Roadmap

- **Phase 1, done:** three trial avatars converted and measured, levels of
  detail, face-shape sets, the loader library and the demo.
  [docs/phase1.md](docs/phase1.md)
- **Phase 2, done:** all 115 avatars converted in four levels (129 MB at
  `mid`, 59 MB at `low` for all of them), the downloader with hash checks,
  the parallel build and the release zips. [docs/phase2.md](docs/phase2.md)
- **Phase 3, next:** shared animation clips for both rigs, converted from the
  Rocketbox animation files ([docs/catalog.md](docs/catalog.md#animations)
  lists them, with a shortlist).
- **Later:** the demo on GitHub Pages, a KTX2 texture option for scenes with
  many avatars, and the loader on npm.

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
