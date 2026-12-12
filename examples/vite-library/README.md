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

This project depends on the repository's `src/` folder (`"rocketbox-threejs": "file:../../src"`), so that it follows the loader's changes; in your own app, `npm install rocketbox-threejs three` instead. Build the library first, from the repository root:

```bash
npm install
npm run build:lib          # writes src/dist/
```

Then, in this folder:

```bash
npm install
mkdir -p public/avatars
cp ../../out/Male_Adult_01.mid.glb ../../out/Male_Adult_01.low.glb public/avatars/
npm run dev                # or: npm run build && npm run preview
```

To use the published package, replace the `file:` dependency with `"rocketbox-threejs": "^0.1.0"`.

`vite.config.js` sets `resolve.dedupe: ['three']`: a linked package would otherwise find a second copy of three.js next to its own folder.

## Where the files come from

The base URL is, in order: `?base=<url>` on the page URL, the `VITE_AVATAR_BASE` environment variable at build time, or `./avatars/` (`public/avatars/` in development, `dist/avatars/` after a build).

The `.glb` files will be downloadable from the project's GitHub releases and GitHub Pages; point `VITE_AVATAR_BASE` there once they are.
