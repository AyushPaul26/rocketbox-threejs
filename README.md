# rocketbox-three

The Microsoft Rocketbox avatars, converted for three.js.

115 rigged, MIT-licensed human avatars (adults, children and professions) as
optimised glTF (`.glb`) files, with a small three.js loader, shared animations
and facial blendshapes.

> **Status:** phase 1 done. Three trial avatars convert to glTF with their
> skin and face shapes, in three levels of detail (about 1.1 MB at `mid`,
> 0.5 MB at `low`), plus a `full` file with every upstream face shape. The
> whole library comes next. Findings and sizes:
> [docs/phase1.md](docs/phase1.md).

## What this repository contains

- `pipeline/`: downloads the original FBX files from the archived Rocketbox
  repository at a fixed commit and converts them to glTF (Blender, run
  without its window), then optimises them (texture compression, pruning).
- `src/`: a small three.js loader: load an avatar by name and detail level,
  play the shared animations, drive the face shapes.
- `demo/`: a page to browse the avatars in the browser.

## Usage

Requirements: Node 20 or later, [Blender](https://www.blender.org/) 4.2 or
later (tested with 5.3.1; set `BLENDER` if it is not at
`/Applications/Blender.app/Contents/MacOS/Blender`).

```bash
npm install
```

**Pipeline.** The source FBX and TGA files go in `cache/` (not committed),
laid out as upstream: `cache/<Category>/<Name>/Export/<Name>_facial.fbx`,
`<Name>.fbx` and `cache/<Category>/<Name>/Textures/*.tga`. The avatars to
build are the `trial` list in `pipeline/upstream.json`.

```bash
npm run build                         # Blender, then optimise: out/<Name>.<lod>.glb, out/report.json
node pipeline/build.mjs --skip-blender  # optimise again from out/raw/ without Blender
node pipeline/build.mjs --only Male_Adult_01
```

One avatar by hand, in Blender without its window:

```bash
Blender -b -P pipeline/convert.py -- --input cache/Adults/Male_Adult_01/Export \
  --name Male_Adult_01 --output out/raw/Male_Adult_01.glb [--alpha clip] [--no-roughness]
```

Levels of detail: `high` (2048 textures), `mid` (1024), `low` (512 textures,
mesh simplified to about 60% of the triangles); WebP textures, meshopt
geometry.

Face shapes: `high`, `mid` and `low` keep 67 of the 175 upstream shapes, the
ARKit set (52, `AK_…`) and the visemes (15, `AA_VI_…`), which is what web
face tracking and lip sync use. `full` (1024 textures) keeps all 175, adding
FACS (`AU_…`), SRanipal (`SR_…`) and the Headbox extras (`HB_…`) for research
and VR trackers. Choose other sets with `node pipeline/build.mjs --morphs
arkit,visemes,facs` (sets: arkit, visemes, facs, sranipal, extras) or
`--morphs all`. Load them in three.js with `GLTFLoader` and
`setMeshoptDecoder(MeshoptDecoder)`.

**Demo.** After a build:

```bash
npm run demo          # http://localhost:5173, serves out/
npm run screenshots   # headless screenshots to docs/phase1/
```

Pick an avatar and a level, orbit around it, move a few face shapes, and see
the file size and triangle count.

The original FBX and TGA files are never committed. Converted `.glb` files are
published as release assets, not kept in git history.

## Credits

Avatars and animations: Microsoft Rocketbox, MIT License,
Copyright (c) 2020 Microsoft. See [CREDITS.md](CREDITS.md).
Not affiliated with or endorsed by Microsoft.

## Licence

Code in this repository: MIT (see [LICENSE](LICENSE)).
Avatar and animation assets: MIT, Copyright (c) 2020 Microsoft
(see [LICENSE-ROCKETBOX.md](LICENSE-ROCKETBOX.md)).
