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

## Tagging a release

A release is the tag `v<version>` on a commit whose files all say `<version>`. `v0.1.1` was tagged while `src/package.json` still said 0.1.0, so 0.1.1 never reached npm; the steps below and the Release check workflow are there to stop that.

1. Set the version in `package.json`, `src/package.json` and `package-lock.json` (`npm version <version> --no-git-tag-version --workspaces --include-workspace-root` writes all three).
2. In [CHANGELOG.md](CHANGELOG.md), turn **Unreleased** into `## [<version>] - <date>`, and add its link definition at the end of the file: `[<version>]: https://github.com/ch-bas/rocketbox-threejs/compare/v<previous>...v<version>`.
3. Check the release commit before anything is tagged:

   ```bash
   node scripts/check-release.mjs --tag v<version>
   ```

   It compares the three versions, the newest changelog heading and its link definition, and the tag; and it checks that every example that pins `rocketbox-threejs` pins an exact version that is published on npm, the one in its lockfile (an example that links `file:../../src` has nothing to look up). `--offline` leaves the npm lookup out. The same check runs from the Actions tab: Release check > Run workflow, on the release branch, with the tag you are about to push.
4. Create the release and its tag with `scripts/publish-release.sh` (see the top of that file), and publish the npm package from `src/`.

When the tag is pushed, the Release check workflow (`.github/workflows/release-check.yml`) runs the script again on the tagged commit with the tag's own name and fails if anything disagrees. The script's tests: `node --test scripts/check-release.test.mjs`.
## The demo checks (`demo/`)

The demo has headless browser checks (Playwright). They need the converted avatars in `out/` (`npm run build`), so CI does not run them: run them yourself when you change `demo/`.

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
