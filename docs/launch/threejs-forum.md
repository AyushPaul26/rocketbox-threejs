# three.js forum: Showcase

**Category:** Showcase
**Title:** rocketbox-threejs: the 115 Microsoft Rocketbox avatars as glTF, with a small loader

---

Hi all,

I converted the [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)
avatars to optimised `.glb` files for three.js and wrote a small loader for
them. Rocketbox is a library of 115 rigged human avatars with facial
blendshapes, released by Microsoft under the MIT License in 2020. Its
sources are FBX files with uncompressed TGA textures, about 10 GB in all,
which makes them awkward to use on the web.

[image: docs/social/social-preview.png or docs/phase2/contact-sheet.jpg]

**Repository:** https://github.com/ch-bas/rocketbox-threejs
**Demo:** https://ch-bas.github.io/rocketbox-threejs/ **(after phase 3)**
**Downloads:** the v0.1.0 release (one zip per level)

What you get:

- 115 avatars: 40 adults, 4 children, 71 in work clothes (police, fire,
  medical, construction, business and more), 41 female and 74 male.
- Four levels per avatar. Averages: `mid` 1.12 MB (1024 px WebP textures),
  `low` 0.51 MB (512 px, simplified mesh), `full` 1.61 MB (all face shapes),
  `high` 3.12 MB (2048 px). All 115 at `mid` come to 129 MB, from 10.19 GB of
  sources.
- Plain glTF with `EXT_meshopt_compression`, `EXT_texture_webp` and
  `KHR_mesh_quantization`: `GLTFLoader` plus `MeshoptDecoder` is all you need.
- The 52 ARKit blendshapes and 15 visemes as morph targets in every file; the
  `full` level keeps all 175 upstream shapes.
- Rigs in metres, feet on the ground, facing +Z, with the original Biped bone
  names, so the Rocketbox animations still match.
- Materials rebuilt: untinted colour maps, matte hair cards, opaque body and
  head, roughness from the specular maps.

Loading one without the library:

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.loadAsync('/avatars/Female_Adult_01.mid.glb');
scene.add(gltf.scene);
```

The loader (`rocketbox-threejs`, TypeScript, no dependencies beyond three)
adds face shapes by name (`avatar.setMorph('AK_25_JawOpen', 0.4)`), an
`AvatarAnimator` with crossfades and in-place walking, distance-based level
switching with hysteresis, and clones that share GPU data with
reference-counted disposal. It is not on npm yet.

Animation: shared clips for both rigs (idle, walk, sit, talk and so on),
converted from the Rocketbox animation files **(after phase 3)**. Until then
`AvatarAnimator` plays any clip whose tracks use the Biped bone names.

Some things to know, all written up in `docs/phase2.md`: one avatar has a
simpler 53-bone rig without face bones, two police avatars have 64 bones, and
some hair is built from opaque strips whose edges show from behind.

The conversion runs in Blender (headless) and glTF-Transform; the pipeline is
in the repository if you want other texture sizes or face-shape sets.

Credits: the avatars are by Microsoft, from the Microsoft Rocketbox library
(MIT License, Copyright (c) 2020 Microsoft). This project is not affiliated
with or endorsed by Microsoft. The paper to cite for research use is in
`CREDITS.md`.

Feedback on the files, the loader API or broken avatars is welcome, here or
as GitHub issues.
