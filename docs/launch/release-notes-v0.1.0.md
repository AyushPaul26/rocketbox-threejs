The 115 avatars of the [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
library, converted to optimised glTF (`.glb`) for three.js, with a small
loader library. The avatars are © 2020 Microsoft, MIT License; this project
is not affiliated with or endorsed by Microsoft.

## Downloads

One zip per level, each with every avatar's `.glb`, `index.json`,
`LICENSE-ROCKETBOX.md` and `CREDITS.md`:

| File | Size | Per avatar (average) | Textures | Face shapes |
| ---- | ---: | -------------------: | -------- | ----------: |
| `rocketbox-threejs-mid.zip`  | 102 MB | 1.12 MB | 1024 px WebP | 67 |
| `rocketbox-threejs-low.zip`  |  38 MB | 0.51 MB | 512 px WebP, mesh simplified | 67 |
| `rocketbox-threejs-full.zip` | 118 MB | 1.61 MB | 1024 px WebP | 175 |
| `rocketbox-threejs-high.zip` | 331 MB | 3.12 MB | 2048 px WebP | 67 |
| `rocketbox-threejs-thumbs.zip` | 0.5 MB | | 256 px WebP previews | |

- `index.json`: every avatar's id, category, gender, age, profession and bone
  count, and per level the file name, size, gzip size, sha256, triangles,
  vertices, face-shape count and map count; plus each zip's size and sha256.
- `report.json`: the build report (per-avatar sizes, textures, materials,
  face shapes). The demo reads it.

`mid` is the default; `low` is meant for crowds and phones. MB here is
2^20 bytes.

## What's in the files

- 115 avatars: 40 adults, 4 children and 71 in work clothes (business, fire,
  construction, medical, military, police, sports, pilot, security, chef,
  delivery, gardener, wood); 41 female, 74 male.
- Standard glTF 2.0 with `EXT_meshopt_compression`, `EXT_texture_webp` and
  `KHR_mesh_quantization`: three.js's `GLTFLoader` with `MeshoptDecoder`
  loads them.
- Rigs in metres, feet on y = 0, facing +Z, with the original 3ds Max Biped
  bone names, so Rocketbox animations still match bone for bone.
- Face shapes as morph targets: the 52 ARKit blendshapes and 15 visemes in
  every level; `full` keeps all 175 upstream shapes (adds FACS, SRanipal and
  extras).
- Rebuilt materials: colour maps no longer tinted, matte hair cards, opaque
  body and head, roughness from the specular maps.
- From 10.19 GB of FBX and TGA sources. Triangles per avatar: 4,344 to
  15,517 (median 8,146).

## The loader

`rocketbox-threejs` (TypeScript, no dependencies beyond three.js):
`loadAvatar` by name and level, face shapes by name, `AvatarAnimator` with
crossfades and in-place walking, `avatarLod` for distance-based level
switching, and reference-counted disposal of shared GPU resources. Not on npm
yet: build it from `src/` (see the README).

## Known issues

See [docs/phase2.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/phase2.md#upstream-problems-found):
Female_Adult_16 has a 53-bone rig without face bones, Police_Female_01 and
Police_Male_02 have 64 bones, some hair cards show their edges from behind,
and one stethoscope map is missing upstream.

## Not yet

- Shared animation clips for both rigs, converted from the Rocketbox
  animation files **(after phase 3)**.
- The loader on npm.

## Credits

Avatars: Microsoft Rocketbox, MIT License, Copyright (c) 2020 Microsoft. The
original authors ask research users to consider citing their paper (see
[CREDITS.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/CREDITS.md)).
