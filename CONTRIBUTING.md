# Contributing

Thank you for helping. Bug reports, avatar problems, documentation fixes and pull requests are all welcome. Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Reporting problems

Use the issue templates:

- **Bug report:** the loader, the pipeline or the demo does something wrong.
- **Avatar problem:** one converted avatar looks or behaves wrong (missing texture, broken face shape, hair sorting, a bad simplification at `low`). Give the avatar id (such as `Business_Female_01`) and the level (`mid`, `low`, `full` or `high`); a screenshot helps a lot.
- **Feature request:** something the project should do.

Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Setting up

You need Node 22.12 or later.

```bash
git clone https://github.com/ch-bas/rocketbox-threejs.git
cd rocketbox-threejs
npm install
```

The repository is an npm workspace: the root holds the pipeline, the demo and the tooling; `src/` is the `rocketbox-threejs` loader package.

## The loader (`src/`)

```bash
npm run lint       # ESLint on src/, demo/ and pipeline/*.mjs; Prettier on src/
npm run format     # Prettier --write (src/ only)
npm run typecheck
npm test           # Vitest, no browser or GPU needed
npm run test:min   # the same tests on three r160, the lowest supported
npm run build:lib  # src/dist/
```

CI runs lint, typecheck, test (on the latest and on the lowest supported three) and build on every push and pull request; all must pass.

- TypeScript is strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`). Avoid `any`.
- The loader builds with TypeScript 7. ESLint parses with the TypeScript 5.9 installed at the root, because typescript-eslint does not support 7 yet; that copy is for linting only.
- Add or update a test in `src/test/` for any behaviour change. The tests build a tiny skinned avatar in memory (`src/test/fixture.ts`), so they need no converted files.
- A change to the public API must update [docs/api.md](docs/api.md) and the README's quick start if it is affected.

## The demo (`demo/`)

```bash
npm run demo                     # the dev server, with the avatars in out/
npm run demo:build               # the production build into dist/
node --test 'demo/*.test.mjs'    # the demo's unit tests
```

CI builds the demo on every push and pull request (the **Demo (build)** check, `.github/workflows/demo-build.yml`): the tests first, then `npm run demo:build -- --base /rocketbox-threejs/`, the base path the Pages deploy builds with. `npm run demo:build` is `demo/build.mjs`, a `vite build` that also fails when Vite warns that something the page needs is missing. Vite only warns, and exits 0, when code reads a member a module does not export through a namespace import (`THREE.Something` that a three.js update removed) or when a stylesheet points at a file that is not there; both break the page. Other warnings (a chunk over the size limit, for one) are printed, and shown as annotations on the run, without failing it. The build needs no avatars: without `out/` it writes the site alone.

### Browser checks without `out/`

```bash
npx playwright install chromium --only-shell   # once per Playwright version
npm run demo:build
npm run demo:smoke                                               # demo/smoke-test.mjs
node demo/leak-test.mjs --fixture                                # the leak check
node demo/test-site.mjs -- npm run demo:test:retry               # the retry check
node demo/test-site.mjs --avatars all -- npm run demo:test:scroll  # the scroll check
```

CI runs these on every push and pull request (the **Demo (browser smoke test)** check, `.github/workflows/demo-smoke.yml`). The smoke test opens the gallery in headless Chromium, opens an avatar from its card, waits for the viewer's first frame, steps to the next avatar and goes back. It fails on a console error, a page error, a request that fails or is refused, a thumbnail that does not load, or a canvas that is empty or shows no avatar (it reads the pixels back). The other three are [the demo checks](#the-demo-checks-demo) below.

None needs `out/`: `demo/test-site.mjs` serves `dist/` with the avatars of [demo/fixture/](demo/fixture/README.md), two reduced avatars and three clips (0.5 MB), under `/rocketbox-threejs/` as on GitHub Pages. `node demo/test-site.mjs -- <command>` runs any check that takes `DEMO_URL` on that site. `--avatars <n|all>` makes the gallery long, which the scroll check needs: the first n avatars of the catalogue, each one the fixture's female or male files under its own name, listed in memory (nothing is written). WebGL runs on the GPU on macOS and on SwiftShader, Chromium's software renderer, elsewhere, as on the CI runner; `DEMO_GL=swiftshader` forces it.

The fixture is committed. After a change to the build's output that the demo depends on, rebuild it from a real build with `node demo/make-fixture.mjs` and commit the result; `node --test 'demo/*.test.mjs'` checks the files against their manifests.

## The pipeline (`pipeline/`)

The conversion needs [Blender](https://www.blender.org/) 4.2 or later (tested with 5.3.1), run without its window. Set `BLENDER` to its executable if it is not in one of the usual places (`/Applications/Blender.app/Contents/MacOS/Blender`, `/usr/bin/blender`, `/usr/local/bin/blender`, `/snap/bin/blender`). The pipeline is developed on macOS. Paths go through `node:path`; Linux and Windows are not tested yet.

```bash
node pipeline/download.mjs                 # sources into cache/ (several GB for the whole library)
npm run build                              # Blender + optimisation into out/
node pipeline/build.mjs --only Male_Adult_01
node pipeline/build.mjs --skip-blender     # re-optimise from out/raw/ without Blender
```

Never commit the downloaded sources (`cache/`) or the build output (`out/`); both are in `.gitignore`. Converted `.glb` files are published as release assets.

When a change affects the output, say so in the pull request with numbers: file sizes from `out/report.json` before and after, and, for anything visible, a screenshot from the demo (`npm run demo`, `npm run screenshots`).

## The demo checks (`demo/`)

The demo has headless browser checks (Playwright). Run as below they use the converted avatars in `out/` (`npm run build`); CI runs them in Chromium on the fixture avatars instead (see [Browser checks without `out/`](#browser-checks-without-out)).

```bash
npx playwright install chromium webkit   # once
npm run demo:test:scroll                 # scroll position and focus when an avatar opens and closes
BROWSER=webkit npm run demo:test:scroll  # the same in WebKit
npm run demo:test:retry                  # a viewer script that fails to load, offline, no WebGL
BROWSER=webkit npm run demo:test:retry   # the same in WebKit
```

Each starts the demo on a free port; `DEMO_URL=http://localhost:5173/` uses a server that is already running.

## Code style

- ESLint and Prettier settings are in `eslint.config.mjs`, `.prettierrc.json` and `.editorconfig`. Prettier formats only `src/`; keep the hand formatting of the pipeline and demo files you touch.
- Plain, precise English in comments and docs. Measured numbers over adjectives.

## Commits and pull requests

- One topic per commit and per pull request.
- Commit messages: a short summary in the imperative, sentence case, no prefix or trailing full stop, for example `Keep the ARKit and viseme face shapes by default`. Add a body when the reason is not obvious.
- Fill in the pull request template, and link the issue it fixes (`Closes #12`, one line per issue).
- Add a line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md) for any change users would notice.

## Releasing

After `npm publish` of a new `rocketbox-threejs` version, move the three Vite examples (`examples/vite-library`, `examples/react-three-fiber` and `examples/react-avatar-table`) to it. Each pins the published version in its `package.json` and lockfile, so that it runs from a fresh clone:

```bash
for name in vite-library react-three-fiber react-avatar-table; do
  (cd examples/$name && npm install rocketbox-threejs@<version> --save-exact)
done
node --test examples/examples.test.mjs
```

Commit the three `package.json` and `package-lock.json` files. The site does not wait for this: the Pages workflow builds the examples on the repository's `src/lib/` (`--mode source`).

## Licence

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE) of this repository. The avatars and animations themselves remain Microsoft's, under their own MIT licence ([LICENSE-ROCKETBOX.md](LICENSE-ROCKETBOX.md)).
