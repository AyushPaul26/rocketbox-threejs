# rocketbox-three

The Microsoft Rocketbox avatars, converted for three.js.

115 rigged, MIT-licensed human avatars (adults, children and professions) as
optimised glTF (`.glb`) files, with a small three.js loader, shared animations
and facial blendshapes.

> **Status:** early work. Phase 1 converts three avatars and measures their
> size before the whole library is converted.

## What this repository contains

- `pipeline/`: downloads the original FBX files from the archived Rocketbox
  repository at a fixed commit and converts them to glTF (Blender, run
  without its window), then optimises them (texture compression, pruning).
- `src/`: a small three.js loader: load an avatar by name and detail level,
  play the shared animations, drive the face shapes.
- `demo/`: a page to browse the avatars in the browser.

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
