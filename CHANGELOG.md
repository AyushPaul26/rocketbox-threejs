# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- CI packs the npm package on every pull request and checks its file list, `publint`, `@arethetypeswrong/cli` and an import of the installed tarball with types (`scripts/check-package.mjs`, the Package workflow) ([#123](https://github.com/ch-bas/rocketbox-threejs/issues/123)).
- CI measures the raw and gzip size of the built library and of a bundle that imports only `loadAvatar`, and reports the difference from a committed budget in the job summary (`scripts/size-budget.mjs`, the Size workflow; report only for now) ([#124](https://github.com/ch-bas/rocketbox-threejs/issues/124)).
- A release is checked against the versions in `package.json`, `src/package.json` and the lockfile, the newest changelog heading and its links, and the version the examples pin: `scripts/publish-release.sh` refuses a release whose npm package version differs (it only warned; `--files-only` for a release without an npm package), and CI repeats the check on the pushed tag (`scripts/check-release.mjs`, the Release check workflow) ([#125](https://github.com/ch-bas/rocketbox-threejs/issues/125)).

- CI checks the Markdown files: relative links and anchors on every pull request, the nine translated READMEs against the English one (headings, code blocks, image and link targets), and external links every Monday, which open one issue when they fail (`scripts/check-docs.mjs`).
- A daily check of the live site and the release: the home page, `index.json`, an avatar, a thumbnail, the clip set and every example page must answer, the site's version must be the latest release's tag and the release must hold all its assets (`scripts/check-live.mjs`, also Actions > Live check > Run workflow).
- CI lints the workflow files with actionlint and `scripts/*.sh` with ShellCheck, and labels pull requests by the paths they change (`.github/labeler.yml`).
- CI builds the demo on every push and pull request, and the build (`npm run demo:build`) now fails on a Vite warning as well as on an error ([#121](https://github.com/ch-bas/rocketbox-threejs/issues/121)).
- CI opens the built demo in headless Chromium with a small committed avatar fixture (`npm run demo:smoke`), and runs the viewer's leak, retry and scroll checks on it ([#122](https://github.com/ch-bas/rocketbox-threejs/issues/122)).
- CI builds the demo on every push and pull request, and the build (`npm run demo:build`) now fails when Vite warns of a missing export or file, not only on an error ([#121](https://github.com/ch-bas/rocketbox-threejs/issues/121)).

### Fixed

- `clipSetUrl` keeps a query string or fragment after the animation file name. An empty base produces a relative URL, like `avatarUrl` ([#57](https://github.com/ch-bas/rocketbox-threejs/issues/57)).
- Demo: gallery search matches word prefixes and common facet terms, and a pasted avatar ID selects the exact avatar ([#81](https://github.com/ch-bas/rocketbox-threejs/issues/81)).
- Face tracking example: stopping the camera resets the status, and switching to fake input cancels a camera that is still starting ([#96](https://github.com/ch-bas/rocketbox-threejs/issues/96)).
- `scripts/publish-release.sh --dry-run` exits 1 when a check failed, so it can gate a script or a CI job. A release without levels or avatars is a failed check, and so is any answer from `gh` or `origin` other than "there is no such release or tag" (not signed in, no network) ([#68](https://github.com/ch-bas/rocketbox-threejs/issues/68)).
- `npm run build` no longer deletes output it cannot replace. It checks the inputs of every selected avatar (the sources in `cache/`, or the export in `out/raw/` with `--skip-blender`) before it touches `out/`, skips an avatar without them and says what is missing, keeps an avatar's files when its conversion fails and lists it under `stale` in `report.json` (`npm run package` and the release script refuse a report with stale avatars), and keeps the `report.json` entry of every avatar it did not rebuild, also in an `out/` filled from a release ([#66](https://github.com/ch-bas/rocketbox-threejs/issues/66)).
- `npm run build` starts Blender once (`--version`) before it touches `out/` and stops with an error when that fails or gives no answer in 30 s, instead of deleting the earlier build. `build.mjs` now looks for Blender where `build-anims.mjs` does: `BLENDER`, else the usual macOS and Linux install paths ([#19](https://github.com/ch-bas/rocketbox-threejs/issues/19)).
- On three r160 to r179, clips loaded with `loadClipSet` or `clipSetFromGltf` keep their info (`clipInfo` returned null for every clip), and `clips.clipFor()` no longer throws for an avatar that needs the pelvis scaled, such as a child. CI runs the tests on three r160 as well as on the latest ([#5](https://github.com/ch-bas/rocketbox-threejs/issues/5)).
- `AvatarAnimator.play` crossfades when a clip starts over: `restart: true`, and playing a finished play-once clip again (a "wave again" button), fade from the pose on screen to the first frame instead of jumping (the pelvis moved 0.55 m in one frame on `sit_down_chair`). A restart during a crossfade keeps the weights at 1; they dropped to 0.5, which dipped the body toward its bind pose. The new run is a second action on the same clip, so `play` may return another action than before; the old run fires no `finished` or `loop` event while it fades out ([#56](https://github.com/ch-bas/rocketbox-threejs/issues/56)).
- A walking or seated avatar seen from close by no longer loses its head or vanishes, and a `Raycaster` finds it where it is. three keeps a skinned mesh's bounding sphere where the first frame was drawn; `AvatarAnimator` now keeps one sphere per mesh around the pelvis and moves it in `update` (0.05 ms a frame for 200 avatars). A mesh's stale `boundingBox` (left by `Box3.setFromObject`) is dropped too, since a `Raycaster` rejects on it. The new `bounds: false` option leaves the bounds to you ([#53](https://github.com/ch-bas/rocketbox-threejs/issues/53)).
- Demo: an avatar opened from far down the gallery shows at the top of the page, with the stage in view, instead of scrolled past it (on a phone the avatar was off screen). Back and forward return the gallery to the scroll position it was left at ([#80](https://github.com/ch-bas/rocketbox-threejs/issues/80)).
- Demo: after a failed load of the viewer script, the next avatar asks for it again instead of repeating the error until a reload. The error is in plain words and offers "Try again"; when the script fails twice in a row (the file is gone after a newer deploy) it offers "Reload the page", offline it says so, and a viewer that cannot start (no WebGL) has its own message ([#84](https://github.com/ch-bas/rocketbox-threejs/issues/84)).
- React avatar table example: release zips unzipped into `out/`, as its README says, gave a 500 in development, because the dev server never read the `out/index.json` they unpack. It now takes `out/index.json` first, then `out/release/index.json`, then `out/report.json`; with none, the request answers 404 and the page names the three places, and a list that cannot be read is named instead of ending in a stack trace. The list offers only the levels whose `.glb` is on disk, and any file missing under `./avatars/` answers 404 instead of the page's HTML ([#95](https://github.com/ch-bas/rocketbox-threejs/issues/95)).
- React avatar table example: the 3D view was 0 px wide on phones and tablets (up to 900 px) and the page scrolled sideways; the viewer now takes the full width of the column. The table pane is 576 px wide from 1000 px up (16 px more on desktop, with cells 2 px tighter on each side), so the "Mid size" column is no longer cut off, and the one-column layout now runs up to 999 px. `node screenshots.mjs` in the example checks the stage and table widths at nine sizes ([#33](https://github.com/ch-bas/rocketbox-threejs/issues/33)).
- The Vite examples (`vite-library`, `react-three-fiber`, `react-avatar-table`) run from a fresh clone with `npm install && npm run dev`: they depend on the published `rocketbox-threejs` 0.1.2 instead of a link to `src/`, which had no `dist/` until the library was built at the root. `npm run dev:source` and `npm run build:source` (Vite's `--mode source`) run them on the repository's `src/lib/` instead, and the Pages workflow builds them that way. CI builds each example both ways ([#94](https://github.com/ch-bas/rocketbox-threejs/issues/94)).

## [0.1.2] - 2026-12-12

The first fixes from outside contributors.

### Fixed

- Avatar loading rejects an empty id, keeps a query string or fragment of `baseUrl` after the file name, and reports the URL and the original cause when a load fails. `avatarLod` also accepts avatars from another copy of the package. Thanks to [@Tejaa11](https://github.com/Tejaa11) ([#49](https://github.com/ch-bas/rocketbox-threejs/pull/49)).
- On Windows the pipeline report named each level by its whole path instead of its bare file name; it now uses `path.basename`. Thanks to [@Furox-Art](https://github.com/Furox-Art) ([#48](https://github.com/ch-bas/rocketbox-threejs/pull/48)).
- The demo keeps keyboard focus on the selected animation category when it rebuilds its controls. Thanks to [@daichunghy](https://github.com/daichunghy) ([#47](https://github.com/ch-bas/rocketbox-threejs/pull/47)).

## [0.1.1] - 2026-12-12

This release was not published to npm.

### Added

- The React avatar table example (`examples/react-avatar-table/`) has every control of the demo's viewer: detail levels, Talk, auto-rotate, lighting, every clip with loop, in place, pause and crossfade, face-shape sliders, stats, the copyable code, previous and next, a ⌘K avatar search and the demo's URL parameters. Its table, stats and search are ejected with FrontFamily (`data-grid`, `dashboard-stats`, `command-palette`).
- The demo lists the five examples in an Examples view, each with a screenshot, Open live and Source, and the header links to them. The Pages workflow builds the examples and hosts them under `examples/<name>/`, on the avatars and clips the site already serves; the READMEs link to them.

### Changed

- Demo home page: the gallery comes first, under a one-line intro, with search and filters and two rows of avatars in the first screen at 1440 × 900. The examples have a view of their own at `#examples` (the header link, a line under the intro and the README links open it; back and forward work, and it counts as `examples`). Text runs the full content width, capped at about 110 characters a line.
- Posed thumbnails: the 256 × 144 thumbnails are rendered from the converted avatars instead of the upstream A-pose previews. Every avatar stands in the `idle_breathe` clip (the clip set of its skeleton, by gender for children), seen three-quarter on from head to toe, in the studio light of the README pictures with a soft contact shadow, on a transparent background, all at one scale, so children stand smaller (`node scripts/readme-images.mjs thumbs`, into `out/thumbs-posed/`). Same file names, size and aspect, so the demo, `index.json` and the examples work unchanged. `npm run package` packs them when they are there and refuses a set that lacks one, and takes `--out <dir>`; the demo serves them in development and copies them into its build; the React avatar table crops a child's thumbnail lower.

## [0.1.0] - 2026-12-12

The first release: all 115 Microsoft Rocketbox avatars as optimised glTF, in four levels, 25 shared animation clips, and a loader for three.js.

### Added

- Conversion pipeline: Blender turns the Rocketbox FBX files into glTF with rebuilt materials (untinted colour maps, matte hair cards, opaque body and head, roughness from the specular maps), a clean rest pose in metres and the facial shape keys as morph targets (`pipeline/convert.py`). Texture maps are found by the file names the FBX references, so variant names (`*_color_acu`, `*_body_color_blue`) and a misspelt material (`m172_equpiment`) convert; a material without a colour map fails the avatar. Loose vertices are deleted, and rigs without a nose bone take their facing from the feet.
- Optimisation into four levels with glTF-Transform, for every avatar: `high` (2048 px WebP textures), `mid` (1024 px), `low` (512 px, mesh simplified to 50 to 75% of the triangles) and `full` (1024 px, all 175 face shapes); meshopt compression with morph normals kept as floats, the body split into a mesh without morph targets, 256 px WebP thumbnails, and a size report (`pipeline/build.mjs`). Several avatars build at once (`--jobs`), `--resume` skips what is up to date, `--category` and `--only` pick from the whole catalogue, and a failing avatar is reported without stopping the others.
- Face-shape sets: the default files keep the ARKit shapes (52) and the visemes (15); `--morphs` builds other selections.
- A catalogue of the upstream avatars and animations, read from the GitHub API without downloading assets, with each file's content hash ([docs/catalog.md](docs/catalog.md)).
- A downloader for the sources at the pinned commit (`npm run download`): 1,331 files, 10.24 GB, each checked against its size and git blob hash, resumable, with `--check` to verify `cache/`.
- Release packaging (`npm run package`): one deterministic zip per level (`rocketbox-threejs-<level>.zip`), a thumbnails zip, an animations zip (`rocketbox-threejs-animations.zip`) and `index.json` with each avatar's metadata, the clip files, and every file's size and sha256. It refuses an incomplete set, missing or mismatched clip files included, unless given `--allow-partial`.
- Animation clip sets: 25 clips of the Rocketbox animation shortlist (idles, walks, turns, sitting down and standing up, seated loops, talk, listen, wave, phone, drink, newspaper, knock, desk work), converted for both skeletons and packed as `rocketbox-anims-female.glb` (1.32 MB) and `rocketbox-anims-male.glb` (1.46 MB), with an `index.json` of each clip's category, loop flag, root motion, duration, speed and size. Each clip is transferred onto the reference avatar's own rig in Blender, so the tracks bind by bone name with nothing to convert; 133.8 MB of FBX became 2.8 MB of glTF (`pipeline/download-anims.mjs`, `pipeline/convert-anim.py`, `pipeline/build-anims.mjs`, [docs/phase3.md](docs/phase3.md)).
- Phase 1: three trial avatars converted and measured ([docs/phase1.md](docs/phase1.md)). Phase 2: all 115 avatars, 0 failures; 129.1 MB at `mid` and 59.0 MB at `low` for all of them ([docs/phase2.md](docs/phase2.md)). Phase 3: 50 clips (25 per skeleton), 0 failures, checked on six bodies ([docs/phase3.md](docs/phase3.md)).
- The `rocketbox-threejs` loader for three.js: `loadAvatar` by URL or by name and level (`high`, `mid`, `low`, `full`), `Avatar` with face shapes by name, bone lookup and reference-counted disposal of shared GPU resources, `AvatarAnimator` with crossfades, in-place root motion and bone-name matching across tools (tracks for bones a rig lacks are dropped), and `avatarLod` for distance-based level switching with hysteresis ([docs/api.md](docs/api.md)). After a review of the library: crossfades start from the current weights, so an interrupted fade no longer snaps; bound clips share the source keyframes instead of copying them per avatar; clones share one skeleton per source skeleton; disposal is safe with several handles on one scene and closes ImageBitmaps; a `hair` option sets up the alpha-blended hair materials; the npm package carries its LICENSE and a README.
- Clip sets in the loader (`src/lib/clips.ts`): `loadClipSet` and `clipSetFromGltf` give a `ClipSet` (`names`, `get`, `info`, `clipFor`, `scaleFor`); `clipFor` scales the pelvis track to the avatar's hip height, so children's feet stay on the ground. `clipSkeletonFor` picks the set made on the avatar's skeleton (four women use the male one), and `clipSetUrl`, `clipInfo`, `restMeasures` and `scaleRootMotion` cover the rest.
- A demo page to browse the converted avatars: a gallery filtered by category, gender, age and profession, and a viewer with level switching, face-shape sliders, lighting presets and a copyable code snippet; headless screenshots and a leak check. An animation picker in the viewer: clips by category, Loop, In place, Pause and the crossfade time, with the clip set chosen for the avatar's skeleton and a line saying which set plays. Visits are counted with GoatCounter, without cookies or personal data.
- Examples (`examples/`): a single HTML file with no build step, the loader with Vite (a crowd of 20 with two levels of detail), React Three Fiber, and MediaPipe face tracking.
- Documentation: the README, the API reference and the wiki pages (`docs/wiki/`).
- CI for the loader (lint, typecheck, tests, build) and a GitHub Pages workflow for the demo, which deploys the clip sets from the release too.

### Fixed

- Looping clips close: their last frame matched the first only within 1.4° (female `walk`, at the pelvis). The build spreads the seam over the last 4 frames and records it in the clips' `index.json` (`loopSeamDeg`).
- `scaleRootMotion` (and so `clipFor` on a body of another size) shares every track but the pelvis position instead of copying the whole clip.
- The animation download checks each file's content hash, and its paths.
- Demo: URL parameters (`anim`, `inplace`, `animTime`, `view`) apply to the avatar they open, not to every later one; `inplace` takes 0, false, off or no; a finished play-once clip replays on a second click.
- Samples fall back to the child's gender for the clip set.

[Unreleased]: https://github.com/ch-bas/rocketbox-threejs/compare/v0.1.2...HEAD
[0.1.2]: https://github.com/ch-bas/rocketbox-threejs/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/ch-bas/rocketbox-threejs/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/ch-bas/rocketbox-threejs/releases/tag/v0.1.0
