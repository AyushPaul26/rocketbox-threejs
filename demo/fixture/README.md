# Test fixture

A tiny avatar set in the layout of `out/` (and of a release), so the built demo can be opened in a browser where the converted avatars are not there: on CI and in a fresh clone. `demo/test-site.mjs` serves it with `dist/`; `demo/smoke-test.mjs` and `demo/leak-test.mjs --fixture` use it.

- `Female_Adult_01` and `Male_Adult_01` at `mid` and `low`: a few hundred triangles, 64 px and 32 px textures, 20 face shapes. Skeleton, skin, materials and glTF extensions are those of the real files.
- `thumbs/`: their thumbnails.
- `animations/`: both clip sets with three clips (`idle`, `walk`, `wave`) at 5 keys a second, and their `index.json`.
- `report.json` and `index.json`: what the build and `pipeline/package.mjs` write, for these files.

Do not edit the files by hand. `node demo/make-fixture.mjs` rebuilds all of them (but this page) from a real build in `out/`; `node --test 'demo/*.test.mjs'` checks them against their manifests.

These are the Microsoft Rocketbox avatars and animations, reduced. Copyright (c) 2020 Microsoft, MIT License: see [LICENSE-ROCKETBOX.md](../../LICENSE-ROCKETBOX.md) and [CREDITS.md](../../CREDITS.md).
