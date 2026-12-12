# Reddit: r/threejs

**Title:** I converted the 115 Microsoft Rocketbox avatars (MIT) to small glTF files for three.js

**Flair:** Resource (or Project, whichever the sub has)

**Image or link:** the social preview (`docs/social/social-preview.png`) or
the demo **(after phase 3)**

---

Microsoft Rocketbox is a free (MIT) library of 115 rigged human avatars with
face blendshapes, released in 2020. The sources are FBX plus uncompressed TGA,
about 10 GB, so I wrote a pipeline that turns them into `.glb` files three.js
loads directly.

- 115 avatars: adults, children and 71 in work clothes
- about 1.1 MB per avatar at the default level (1024 px WebP, meshopt),
  0.5 MB at `low`; all 115 at `mid` are 129 MB
- ARKit blendshapes (52) and visemes (15) as morph targets; a `full` level
  keeps all 175 shapes
- original Biped bone names, metres, facing +Z
- a small TypeScript loader: face shapes by name, crossfading animator,
  distance-based LOD, safe disposal of shared GPU data

Repo: https://github.com/ch-bas/rocketbox-threejs
Demo: https://ch-bas.github.io/rocketbox-threejs/ **(after phase 3)**

Animation clips for both rigs come next **(after phase 3)**; until then the
animator plays any clip that uses the Biped bone names.

The avatars are Microsoft's (MIT License, Copyright (c) 2020 Microsoft). I'm
not affiliated with Microsoft; this is a conversion. Happy to hear about
problems with specific avatars.
