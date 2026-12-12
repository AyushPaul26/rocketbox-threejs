# Building from source

This page describes the pipeline on `main`, which builds the three trial
avatars. Building all 115 avatars, the downloader and the release zips are
coming in phase 2.

## Requirements

- **Node 22.12 or later** (the repository's `engines` field). The catalogue
  script, `pipeline/catalog.mjs`, is documented as needing Node 24 and an
  authenticated `gh` CLI; you only need it to refresh `avatars.json` and
  `animations.json`.
- **Blender 4.2 or later**, tested with 5.3.1 (glTF exporter 5.3.43). It runs
  without its window. Set `BLENDER` to its executable if it is not at
  `/Applications/Blender.app/Contents/MacOS/Blender`.
- Disk space for the sources: 37 MB to 230 MB per avatar (median 90 MB),
  about 10 GB for the whole library.

The Node tools (glTF-Transform 4.5.1, meshoptimizer 1.3.0, sharp 0.35.6) come
with `npm install`.

## Setup

```bash
git clone https://github.com/ch-bas/rocketbox-threejs.git
cd rocketbox-threejs
npm install
```

## The cache layout

The build reads the upstream files from `cache/`, laid out as the upstream
repository's `Assets/Avatars/` folder:

```
cache/
  Adults/
    Female_Adult_01/
      Export/
        Female_Adult_01.fbx
        Female_Adult_01_facial.fbx
      Textures/
        f001_body_color.tga
        f001_body_normal.tga
        f001_body_specular.tga
        f001_head_color.tga
        …
        f001_opacity_color.tga
  Professions/
    Business_Female_01/
      Export/ …
      Textures/ …
```

The sources come from
[microsoft/Microsoft-Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
at the pinned commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`
(`pipeline/upstream.json`), under `Assets/Avatars/<Category>/<Name>/`. The
README mentions a downloader, `node pipeline/download.mjs`; it is not on
`main` yet and comes with phase 2. Until then, copy the `Export` and
`Textures` folders of the avatars you need into `cache/` yourself.

Neither `cache/` nor `out/` is committed.

## Commands

```bash
npm run build                                   # Blender, then optimise: every avatar in upstream.json "trial"
node pipeline/build.mjs --only Male_Adult_01    # one avatar
node pipeline/build.mjs --skip-blender          # optimise again from out/raw/, without Blender
node pipeline/build.mjs --morphs arkit,visemes,facs   # other face-shape sets (see Face shapes)
```

`--morphs` takes `all` or a comma-separated list of `arkit`, `visemes`,
`facs`, `sranipal` and `extras`.

### What gets written

```
out/
  raw/
    <Name>.glb          Blender's export (2048 px PNG textures, ~36-41 MB)
    <Name>.json         what convert.py found in the FBX, and the rig facts
    <Name>.tex/         the roughness PNGs made from the specular maps
  <Name>.high.glb
  <Name>.mid.glb
  <Name>.low.glb
  <Name>.full.glb
  report.json           sizes, triangles, bones, face shapes, textures per level
```

The build prints a size table at the end. See
[[How the conversion works]] for each step.

### Which avatars are built

On `main`, `build.mjs` builds the avatars listed under `trial` in
`pipeline/upstream.json`: `Adults/Female_Adult_01`, `Adults/Male_Adult_01`
and `Professions/Business_Female_01`. `--only` filters that list, so
`--only` with any other name builds nothing. To try another avatar, add its
`<Category>/<Name>` path to `trial` and put its files in `cache/`. Building the
whole catalogue is coming in phase 2.

### One avatar by hand in Blender

`convert.py` has options that `build.mjs` does not pass:

```bash
"$BLENDER" -b -P pipeline/convert.py -- \
  --input cache/Adults/Male_Adult_01/Export \
  --name Male_Adult_01 \
  --output out/raw/Male_Adult_01.glb \
  --report out/raw/Male_Adult_01.json \
  --alpha clip \
  --no-roughness
```

- `--alpha blend|clip`: the hair and eyelash material as `BLEND` (default) or
  `MASK` with a cutoff of 0.5.
- `--no-roughness`: skip the specular-to-roughness maps; roughness is a flat
  0.7.
- `--report`: write what was found in the FBX. `build.mjs --skip-blender`
  needs this file next to the GLB.

Then optimise without running Blender again:

```bash
node pipeline/build.mjs --skip-blender --only Male_Adult_01
```

## The demo

```bash
npm run demo          # Vite on http://localhost:5173, serves out/
npm run screenshots   # headless screenshots of each avatar into docs/phase1/
```

The demo lists the avatars in `out/report.json` with the catalogue's
metadata.

## The loader library

```bash
npm run lint        # ESLint everywhere, Prettier on src/
npm run typecheck
npm test            # Vitest, no browser or GPU needed
npm run build:lib   # writes src/dist/
```

CI runs lint, typecheck, test and the library build on every push and pull
request. It does not run Blender or the conversion.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `missing …/cache/<Category>/<Name>/Export: download the avatar first` | The sources are not in `cache/`, or not in the layout above. |
| `Blender failed for <Name>` with a spawn error, or nothing happens | Blender is not where the build looks. Set `BLENDER=/path/to/blender`. |
| `Blender failed for <Name>` with a Python traceback | The last 40 lines of Blender's output are printed. Check the Blender version (4.2 or later) and that the `Textures` folder sits next to `Export`. |
| A Blender error scrolls past but the build carries on | On `main` the build only checks that `out/raw/<Name>.glb` exists, so an export left from an earlier run can be reused after a failed conversion. Delete `out/raw/<Name>.glb` and run again to be sure. (Stricter checks are coming in phase 2.) |
| `expected one armature and some meshes` | The FBX is not a Rocketbox avatar export, or the file is damaged. |
| `[convert] warning: no colour texture for …` | A material has no `<material>_color.tga` in `Textures/`. The material is exported untextured. |
| `unknown argument …` | `build.mjs` takes only `--skip-blender`, `--only <Name>` and `--morphs <sets>`. |
| `--morphs takes "all" or a list of: …` | A set name is misspelt, or the list is empty. |
| `mesh …: N targets but no matching targetNames` | The raw GLB has morph targets without names. Re-run without `--skip-blender`. |
| `ENOENT … out/raw/<Name>.json` with `--skip-blender` | There is no raw export yet. Run once without `--skip-blender`, or run `convert.py` with `--report`. |
| `--only <Name>` builds nothing | The name is not in `trial` in `pipeline/upstream.json` (see above). |
| The demo shows no avatars | It reads `out/report.json`; run the build first. |
