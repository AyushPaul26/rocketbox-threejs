# React avatar table

All 115 Rocketbox avatars in a table, next to a three.js viewer of the selected one. Table built with [FrontFamily](https://frontfamily.com).

![Screenshot](screenshot.jpg)

## What it shows

- **The table** (left): a thumbnail, the name, gender, age, profession ("Everyday" for avatars in everyday clothes) and the size of the `mid` file for every avatar, with search, sorting on every column and ten rows per page. Clicking a row (or its name, from the keyboard) shows that avatar.
- **The viewer** (right; above the table on phones): the selected avatar at the `mid` level, under studio lights (a warm key that casts the shadow, a cool rim, a soft fill and a room environment), with orbit controls. It plays `idle`, and the buttons crossfade to `wave`, `talk` or `walk` held in place.
- **Clips**: `loadClipSet(clipSetUrl(skeleton, …))` loads each of the two clip sets once; `clipSkeletonFor(avatar)` picks the set, and the children, who match neither skeleton, take the set of their gender. `clipFor` fits the clip to the body and `AvatarAnimator` plays it.
- **No leaks**: the previous avatar stays on screen until the next one has loaded, then its animator and the avatar are disposed. Switching between ten avatars and back leaves `renderer.info.memory` where it was (checked headless).

## Built with FrontFamily

The table is FrontFamily output, adapted. [FrontFamily](https://frontfamily.com) ejects ready-made UI pattern components into your project, as files that are yours to change. The table came from:

```bash
npx @frontfamily/cli eject data-grid -f react-mui
```

`src/DataGridPattern.tsx` is that file. Kept from it: the sortable headers with `aria-sort`, the sort itself, paging with page numbers, the live region and the loading and error states. Changed: the avatar columns, a search field, one selected row in place of the checkboxes, bulk delete and cell editing, and the colours of the main demo's dark theme. The eject also writes a `frontfamily-shared/` folder; the adapted table no longer uses it, so it is not here.

The `data-grid` pattern is the sortable, paged table. FrontFamily's `data-table` pattern (`npx @frontfamily/cli eject data-table -f react-mui`) ejects a grid of cards instead, and has no sorting or paging.

## Run it

The loader is not on npm yet, so this project depends on the repository's `src/` folder (`"rocketbox-threejs": "file:../../src"`). Build the library first, from the repository root:

```bash
npm install
npm run build:lib          # writes src/dist/
```

The avatars come from the repository's `out/` folder: build it (see "Building from source" in the main README), or unzip the release zips into it (`rocketbox-threejs-mid.zip` and `rocketbox-threejs-thumbs.zip` into `out/`, `rocketbox-threejs-animations.zip` into `out/animations/`). Then, in this folder:

```bash
npm install && npm run dev
```

In development, `vite.config.js` serves `out/` as `./avatars/`: `index.json` (the release manifest, or one made from `out/report.json`), the `.mid.glb` files, `thumbs/` and `animations/`. Files you put in `public/avatars/` win.

`npm run build` type-checks and writes `dist/`; it copies no avatars.

## Where the files come from

The base URL is, in order: `?base=<url>` on the page URL, the `VITE_AVATAR_BASE` environment variable at build time, or `./avatars/`. That folder holds what the unzipped release zips hold: `index.json`, `<Name>.mid.glb`, `thumbs/<Name>.webp` and `animations/rocketbox-anims-{female,male}.glb`. The page reads the avatar list from `index.json`.

`?avatar=<Name>` picks the avatar shown first, and `?clip=wave` (or `talk`, `walk`) the clip.

## Versions

React 19.3.1, three.js 0.187.0, Vite 8.4.2, `@vitejs/plugin-react` 6.3.1, TypeScript 7.0.2. No UI library: the ejected table is plain React with inline styles.
