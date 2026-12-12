# FAQ

## Can I use the avatars in a commercial project?

The avatars and animations are Microsoft's, released under the MIT License (Copyright (c) 2020 Microsoft). The MIT License allows use, copying, modification and distribution, commercial or not, as long as the copyright notice and the permission notice are included with the copies. The licence text is kept in [LICENSE-ROCKETBOX.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/LICENSE-ROCKETBOX.md). Read the licence itself; this page is not legal advice.

The code in this repository (pipeline, loader, demo) is separately MIT licensed ([LICENSE](https://github.com/ch-bas/rocketbox-threejs/blob/main/LICENSE)).

## How should I credit them?

Ship the Rocketbox licence with the files, and credit the source, for example:

> Avatars: Microsoft Rocketbox (https://github.com/microsoft/Microsoft-Rocketbox),
> MIT License, Copyright (c) 2020 Microsoft. Converted with rocketbox-threejs.

If you use the avatars in research, the original authors ask you to consider citing their paper:

> Gonzalez-Franco M, et al. (2020). *The Rocketbox Library and the Utility of
> Freely Available Rigged Avatars.* Frontiers in Virtual Reality 1:561558.
> doi:10.3389/frvir.2020.561558

See [CREDITS.md](https://github.com/ch-bas/rocketbox-threejs/blob/main/CREDITS.md).

## Is this an official Microsoft project?

No. This project is not affiliated with or endorsed by Microsoft.

## Why is this not a fork of Microsoft-Rocketbox?

The upstream repository is about 10 GB of FBX and TGA files (archived in October 2026). A fork would carry all of that in its history, and it would still need a conversion step. This repository holds only the conversion pipeline, the loader and the docs; it pins one upstream commit (`pipeline/upstream.json`) and builds from it. Neither the sources nor the converted files are committed; the converted files are published as zips with the GitHub releases.

## Why WebP textures and not KTX2?

- **Download size.** WebP gives the smallest files. An ETC1S KTX2 file is usually larger than a WebP of the same quality.
- **No extra decoder.** GLTFLoader reads WebP (`EXT_texture_webp`) through the browser. The only decoder the files need is `MeshoptDecoder`, a small module that ships with three.js. KTX2 would need `KTX2Loader` and the Basis transcoder.
- **Tooling.** Encoding KTX2 needs the `toktx` binary, which is not part of the toolchain yet.

KTX2's gain is GPU memory, not file size: at `mid` the seven 1024 px maps take about 39 MB of VRAM uncompressed, against roughly 5 to 10 MB as transcoded KTX2. That matters for crowds, so a KTX2 option (ETC1S for colour, UASTC for normal maps) is planned for later. See [[Roadmap]].

## Where do I get the files, and how should I host them?

From the GitHub release `v0.1.0` on the [releases page](https://github.com/ch-bas/rocketbox-threejs/releases): one zip per level with all 115 avatars, `rocketbox-threejs-mid.zip` (102.4 MB), `-low.zip` (38.0 MB), `-high.zip` (331.3 MB) and `-full.zip` (117.6 MB), plus `rocketbox-threejs-thumbs.zip`, `rocketbox-threejs-animations.zip` (the shared clips, 1.7 MB) and an `index.json` with each file's sha256 (MB of 2^20 bytes). See [[Getting started]]. Or build them yourself (see [[Building from source]]). They are not in the npm package, which holds only the loader: every npm install would otherwise pull every avatar.

Release download URLs redirect and are not meant for hot-linking from web pages. Copy the files your app needs to your own host or CDN and serve them from there:

- serve `.glb` with gzip or brotli: the meshopt data compresses again, by 21% at `mid` and 36% at `low` over the whole library;
- the loader builds URLs as `<baseUrl>/<id>.<lod>.glb`, so keep the file names.

## Which browsers are supported?

Whatever your version of three.js supports, provided the browser:

- decodes WebP images (for `EXT_texture_webp`);
- runs WebAssembly (for `MeshoptDecoder`).

All current desktop and mobile browsers do. The project's own screenshots and leak check run in headless Chromium; results in other browsers have not been documented yet.

## Do I need the `rocketbox-threejs` loader?

No. The files are standard glTF and load with `GLTFLoader` once `setMeshoptDecoder(MeshoptDecoder)` is set, or in any glTF viewer that reads `EXT_meshopt_compression` and `EXT_texture_webp`. The loader adds face shapes by name, bone-name matching for animation, level switching and reference-counted disposal. See [[Getting started]].

## Can I use it with React Three Fiber?

Yes. The loader returns a plain three.js `Object3D` (`avatar.scene`), which you can mount with `<primitive>`. Load it in an effect and dispose it in the clean-up:

```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { type Avatar, AvatarAnimator, loadAvatar } from 'rocketbox-threejs';

export function RocketboxAvatar({ id }: { id: string }) {
  const [avatar, setAvatar] = useState<Avatar | null>(null);
  const [animator, setAnimator] = useState<AvatarAnimator | null>(null);

  useEffect(() => {
    let alive = true;
    let loaded: Avatar | null = null;
    let anim: AvatarAnimator | null = null;
    loadAvatar({ id, baseUrl: '/avatars' }, { castShadow: true })
      .then((a) => {
        if (!alive) return a.dispose();
        loaded = a;
        anim = new AvatarAnimator(a);
        setAvatar(a);
        setAnimator(anim);
      })
      .catch((error: unknown) => console.error(error));
    return () => {
      alive = false;
      anim?.dispose();
      loaded?.dispose();
    };
  }, [id]);

  useFrame((_, delta) => animator?.update(delta));

  return avatar ? <primitive object={avatar.scene} /> : null;
}
```

If you load through drei's `useGLTF` instead, the glTF is cached and shared. Do not hand that cached scene to `avatarFromGltf`: it takes ownership of the glTF's resources, and the avatar's `dispose()` would free what the cache, and every component that took the scene from it, still use.

## Why does `getBone('Bip01')` return `undefined`?

`Bip01` is the root node of the converted file, a plain `Object3D`, not a bone; the bones start at `Bip01 Pelvis`. Use `avatar.scene.getObjectByName('Bip01')`. See [[Rig and animation]].

## Why does `getBone('Bip01 MNose')` return `undefined` on some avatars?

Three rigs lack face bones: Female_Adult_16 (53 bones) has none, Police_Female_01 and Police_Male_02 (64) lack 16 mouth and cheek bones, `Bip01 MNose` among them. `getBone` returns `undefined` for a missing bone, and `AvatarAnimator` drops a clip's tracks for missing bones. See [[Rig and animation]].

## Why are there no animations in the avatar files?

The upstream clips are separate FBX files, authored per skeleton, and one clip plays on many avatars. So the clips are in two shared files, one per skeleton (`rocketbox-anims-female.glb`, `rocketbox-anims-male.glb`, 25 clips each, in `rocketbox-threejs-animations.zip`), not in each avatar. See [[Rig and animation]].

## Can I get fewer face shapes, or all of them?

Yes: `full` has all 175, and `--morphs` builds other selections. See [Face shapes](Face-shapes).
