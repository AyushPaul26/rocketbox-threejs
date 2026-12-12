# rocketbox-threejs

The [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
avatars, converted to optimised glTF for three.js, with a small loader for
face shapes, animation and levels of detail.

<p align="center">
  <img src="https://raw.githubusercontent.com/ch-bas/rocketbox-threejs/main/docs/phase1/Female_Adult_01.mid.jpg" alt="Female_Adult_01 at the mid level" width="260">
  <img src="https://raw.githubusercontent.com/ch-bas/rocketbox-threejs/main/docs/phase1/Male_Adult_01.mid-face.jpg" alt="Male_Adult_01's face with a smile and raised brows" width="260">
  <img src="https://raw.githubusercontent.com/ch-bas/rocketbox-threejs/main/docs/phase1/Business_Female_01.mid.jpg" alt="Business_Female_01 at the mid level" width="260">
</p>

## What it is

Microsoft Rocketbox is a library of 115 rigged, MIT-licensed human avatars
with facial blendshapes, made for research and VR. The upstream repository is
archived. Its sources are 3ds Max FBX files and uncompressed TGA textures,
about 10 GB in all, and one avatar's sources run from 37 MB to 230 MB.

This project does two things:

- **A conversion pipeline** (Blender, then glTF-Transform) that turns each
  avatar into small `.glb` files: about 1.1 MB at the default `mid` level and
  0.5 MB at `low`, measured on three trial avatars.
- **A loader library**, `rocketbox-threejs` (TypeScript, no dependencies beyond
  three.js), that loads an avatar by name, sets face shapes by name, plays
  clips with crossfades and in-place walking, switches detail levels by
  distance and frees shared GPU resources safely.

The files are plain glTF. They load with three.js's own `GLTFLoader` plus
`MeshoptDecoder`; the loader library is a convenience, not a requirement.

## Who it is for

three.js developers who need people in a scene: architecture walkthroughs,
games, simulations, VR and research prototypes, face-tracking and lip-sync
demos. Some familiarity with `GLTFLoader`, `SkinnedMesh` and `AnimationMixer`
helps.

## Status

Phase 1 is done: three trial avatars (`Female_Adult_01`, `Male_Adult_01`,
`Business_Female_01`) convert with their skin and face shapes, and the loader
library is written and tested. The whole library of 115 avatars and the
release downloads are coming in phase 2. The loader is not on npm yet. See
[[Roadmap]].

## Where to go next

| If you want to… | Read |
| --- | --- |
| Put an avatar in a scene | [[Getting started]] |
| See which avatars exist and how they are named | [[The avatar library]] |
| Pick between `high`, `mid`, `low` and `full` | [[Levels of detail and file sizes]] |
| Drive the face: expressions, lip sync, face tracking | [Face shapes](Face-shapes) |
| Play animations on the Biped skeleton | [[Rig and animation]] |
| Understand what the pipeline does to the FBX files | [[How the conversion works]] |
| Fix hair sorting, colours, shadows, crowd performance | [[Materials and rendering tips]] |
| Build the `.glb` files yourself | [[Building from source]] |
| Licence, hosting, React Three Fiber, KTX2 | [[FAQ]] |

The API reference lives in the repository:
[docs/api.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/docs/api.md).
