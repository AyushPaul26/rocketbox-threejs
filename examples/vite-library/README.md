# Vite + the loader library

A minimal Vite project that uses `rocketbox-threejs`:

- `loadAvatar` for the `mid` and `low` levels of one avatar;
- `clone()` for a crowd of 20 that shares one copy of the GPU data;
- `setMorph` for a different smile and brow on every copy;
- `AvatarAnimator` playing a small stand-in clip (the converted avatars carry no clips yet; shared clips come with phase 3, and any clip on the Biped bone names plays the same way);
- `avatarLod` with two levels: `low` beyond 12 m, with a 10% band against flicker;
- `dispose()` on unmount: the "Dispose everything" button, and Vite's hot reload, free the animators, every clone and then the originals.

![Screenshot](screenshot.jpg)

## Run it

```bash
npm install
npm run dev                # or: npm run build && npm run preview
```

`npm install` takes `rocketbox-threejs` from npm, at the version pinned in `package.json`, as your own app would (`npm install rocketbox-threejs three`). Nothing has to be built at the repository root.

The avatars are not in git. Either add `?base=https://ch-bas.github.io/rocketbox-threejs/` to the page URL, which loads them from the project's site, or copy the two files this example shows from a build's `out/` folder or an unzipped [release zip](https://github.com/ch-bas/rocketbox-threejs/releases):

```bash
mkdir -p public/avatars
cp ../../out/Male_Adult_01.mid.glb ../../out/Male_Adult_01.low.glb public/avatars/
```

### Against the loader in this repository

When you work on the loader (`src/`), run the example on its source instead of the npm package:

```bash
npm run dev:source         # or: npm run build:source
```

That is Vite's `--mode source`: `vite.config.js` then points `rocketbox-threejs` at `../../src/lib/index.ts`, so a change in `src/lib/` shows at once, with no `npm run build:lib` and no install at the repository root. `resolve.dedupe: ['three']` makes the loader's source use this project's copy of three.js. The project's site (the Pages workflow) builds the examples this way.

## Where the files come from

The base URL is, in order: `?base=<url>` on the page URL, the `VITE_AVATAR_BASE` environment variable at build time, or `./avatars/` (`public/avatars/` in development, `dist/avatars/` after a build).

The `.glb` files are in the [release zips](https://github.com/ch-bas/rocketbox-threejs/releases) and on the project's site: `https://ch-bas.github.io/rocketbox-threejs/` works as the base URL, from any origin.
