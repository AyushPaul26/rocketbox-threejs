# Launch checklist

The steps to make `ch-bas/rocketbox-threejs` public with the `v0.1.0`
release and the demo on GitHub Pages, in order. Each step ends with a check;
don't go on until it passes. `R=ch-bas/rocketbox-threejs` in the commands
below:

```bash
R=ch-bas/rocketbox-threejs
```

Before the day: `gh auth status` shows a token with the `repo` and
`workflow` scopes, and `out/` holds the current build (`npm run build`,
then `npm run package`).

## 1. Merge the branches

Each through a pull request into `main`, CI green, one at a time, in this
order:

1. `fixes`: fixes to what already exists go in first, so the later branches
   rebase onto them.
2. `examples`
3. `launchkit` (this branch): the Pages workflow, the release script, the
   social preview, the demo's meta tags and these drafts. Its Pages run on
   `main` skips with a notice while Pages is off: that is expected.
4. `phase3` (animation clips) only if it is finished. Otherwise launch
   without it: the posts mark the lines that wait for it with
   **(after phase 3)**, and it ships later as `v0.2.0`.

Then add the release section to CHANGELOG.md in a small PR: rename
`## [Unreleased]` to `## [0.1.0] - <date>`, add a new empty
`## [Unreleased]` above it, and the link line
`[0.1.0]: https://github.com/ch-bas/rocketbox-threejs/releases/tag/v0.1.0`.

Check:

```bash
git switch main && git pull --ff-only
git log --oneline -8
gh run list --repo $R --branch main --limit 5   # CI: success; Pages: success (skipped jobs)
grep -n '^## \[0.1.0\]' CHANGELOG.md
```

## 2. Create the release (as a draft)

From the repository root on `main`, with `out/` from the build:

```bash
scripts/publish-release.sh --dry-run
```

Every check must say `ok` (warnings are fine if understood). It verifies each
zip's size and sha256 against `out/release/index.json`, the version against
`package.json`, the avatar count and the files against `out/report.json`,
that HEAD is on origin and that the tag is free, and prints the upload list
(about 594 MB) and the `gh release create` command.

Release notes: the CHANGELOG section by default. For the longer notes in
[release-notes-v0.1.0.md](release-notes-v0.1.0.md), add
`--notes-file docs/launch/release-notes-v0.1.0.md` to both runs.

```bash
scripts/publish-release.sh            # creates the DRAFT release v0.1.0 on HEAD
```

Check:

```bash
gh release view v0.1.0 --repo $R --json isDraft,tagName,targetCommitish,assets \
  --jq '{isDraft, tagName, targetCommitish, assets: [.assets[] | "\(.name) \(.size)"]}'
# isDraft true; 7 assets: 5 zips, index.json, report.json
mkdir -p /tmp/rbx-check && gh release download v0.1.0 --repo $R -D /tmp/rbx-check \
  -p index.json -p rocketbox-threejs-low.zip --clobber
jq -r '.archives.low.sha256' /tmp/rbx-check/index.json
shasum -a 256 /tmp/rbx-check/rocketbox-threejs-low.zip     # same hash
```

Read the draft on github.com (Releases) once: notes, title, asset list.

## 3. Make the repository public

Last look first: nothing private in the history or in issues.

```bash
git log --all --format='%an <%ae>' | sort -u      # only noreply addresses
git grep -nIiE '(api[_-]?key|secret|password|token)\s*[:=]' $(git rev-list --all) -- . ':!package-lock.json' | head
gh issue list --repo $R --state all --limit 100   # titles fine to show
```

```bash
gh repo edit $R --visibility public --accept-visibility-change-consequences
```

Check:

```bash
gh repo view $R --json visibility --jq .visibility        # PUBLIC
curl -sI https://github.com/ch-bas/rocketbox-threejs | head -1   # HTTP/2 200 (signed out)
```

## 4. Publish the release

```bash
gh release edit v0.1.0 --repo $R --draft=false --latest
```

Check:

```bash
gh release view --repo $R --json tagName,isDraft,isLatest   # v0.1.0, false (isLatest true)
git fetch --tags && git rev-parse v0.1.0                     # the main commit from step 2
```

## 5. Turn on Pages and deploy the demo

Settings > Pages > Build and deployment > Source: **GitHub Actions**. Or:

```bash
gh api -X POST repos/$R/pages -f build_type=workflow
```

Then deploy (a release event can't deploy: the `github-pages` environment
only takes `main`):

```bash
gh workflow run pages.yml --repo $R --ref main
sleep 5 && gh run watch --repo $R $(gh run list --repo $R --workflow pages.yml --limit 1 --json databaseId --jq '.[0].databaseId')
```

The workflow downloads `rocketbox-threejs-{mid,low,full,thumbs}.zip`,
`index.json` and `report.json` from the latest release, checks the zips'
sha256 against `index.json`, and deploys about 375 MB. `DEMO_LEVELS` in
`.github/workflows/pages.yml` sets the levels; `high` stays a release
download.

Check:

```bash
gh api repos/$R/pages --jq '{build_type, html_url, status}'   # workflow, https://ch-bas.github.io/rocketbox-threejs/
B=https://ch-bas.github.io/rocketbox-threejs
curl -sI $B/ | head -1                                         # 200
curl -s $B/report.json | jq '{avatars: (.avatars|length), levels: (.lods|keys)}'   # 115, [full, low, mid]
curl -sI $B/Female_Adult_01.mid.glb | grep -iE '^(HTTP|content-length)'
curl -sI $B/thumbs/Female_Adult_01.webp | head -1
curl -sI $B/social-preview.png | head -1
curl -sI $B/LICENSE-ROCKETBOX.md | head -1
curl -s $B/ | grep -c 'og:image'                                # 1
```

Open the site in a browser: the gallery shows 115 avatars, an avatar opens at
`mid`, the level switch offers mid, low and full, the face sliders move.

## 6. Wiki

1. Settings > General > Features: tick **Wikis**, and tick **Restrict editing
   to users in teams with push access** (otherwise anyone can edit a public
   wiki). Or `gh repo edit $R --enable-wiki`, then the restriction in the UI.
2. Open the **Wiki** tab, **Create the first page**, save it with any text.
3. Push the pages as in [docs/wiki/README.md](../wiki/README.md#publishing):

```bash
git clone https://github.com/ch-bas/rocketbox-threejs.wiki.git /tmp/rocketbox-threejs.wiki
rsync -a --delete --exclude .git --exclude README.md docs/wiki/ /tmp/rocketbox-threejs.wiki/
cd /tmp/rocketbox-threejs.wiki && git add -A && git commit -m "Update the wiki from docs/wiki" && git push
cd - && rm -rf /tmp/rocketbox-threejs.wiki
```

Check:

```bash
gh repo view $R --json hasWikiEnabled --jq .hasWikiEnabled     # true
git ls-remote https://github.com/ch-bas/rocketbox-threejs.wiki.git HEAD
curl -sI https://github.com/ch-bas/rocketbox-threejs/wiki/Getting-started | head -1   # 200
```

Click through Home, the sidebar and two images.

## 7. Security settings

Private vulnerability reporting (SECURITY.md points to it):

```bash
gh api -X PUT repos/$R/private-vulnerability-reporting
gh api repos/$R/private-vulnerability-reporting --jq .enabled    # true
```

Secret scanning and push protection (free on public repositories):

```bash
gh api -X PATCH repos/$R \
  -f 'security_and_analysis[secret_scanning][status]=enabled' \
  -f 'security_and_analysis[secret_scanning_push_protection][status]=enabled'
gh api repos/$R --jq .security_and_analysis
# secret_scanning and secret_scanning_push_protection: enabled
```

Code scanning, CodeQL default setup (JavaScript/TypeScript, Python for
`pipeline/convert.py`, and Actions):

```bash
gh api -X PATCH repos/$R/code-scanning/default-setup -f state=configured
gh api repos/$R/code-scanning/default-setup --jq '{state, languages}'   # configured
```

The UI for all three: Settings > Advanced Security (or Code security). After
the first CodeQL run (a few minutes):

```bash
gh api repos/$R/code-scanning/alerts --jq 'length'          # read any alerts
gh api repos/$R/secret-scanning/alerts --jq 'length'        # 0
```

## 8. Social preview

GitHub has no API for it. Settings > General > **Social preview** > Edit >
**Upload an image…**, choose `docs/social/social-preview.png` (1280 × 640,
274 KB; the limit is 1 MB). Regenerate it with
`node scripts/social-preview.mjs` (headless, needs `out/thumbs/`).

Check:

```bash
gh api graphql -f query='{ repository(owner: "ch-bas", name: "rocketbox-threejs") { usesCustomOpenGraphImage openGraphImageUrl } }'
# usesCustomOpenGraphImage: true
```

## 9. About box

```bash
gh repo edit $R \
  --homepage https://ch-bas.github.io/rocketbox-threejs/ \
  --description "The Microsoft Rocketbox avatars, converted to optimised glTF for three.js" \
  --add-topic threejs,gltf,avatars,rocketbox,webgl,3d,arkit,blendshapes
```

(In the UI: the gear next to About, "Use your GitHub Pages website".)

Check:

```bash
gh repo view $R --json homepageUrl,description,repositoryTopics \
  --jq '{homepageUrl, description, topics: [.repositoryTopics[].name]}'
```

## 10. npm (optional)

The package is `src/` (`rocketbox-threejs`, `files: ["dist"]`, `prepack`
builds it). npm provenance needs a CI identity (GitHub Actions OIDC):
`npm publish --provenance` from a laptop fails. Two ways:

- **With provenance (preferred).** On npmjs.com, create the package's trusted
  publisher (Settings > Trusted publishing: GitHub Actions,
  `ch-bas/rocketbox-threejs`, the workflow file name), or store an automation
  token as the `NPM_TOKEN` secret. Then a `workflow_dispatch` job with
  `permissions: { contents: read, id-token: write }` runs, after checkout,
  `setup-node` (with `registry-url: https://registry.npmjs.org`) and
  `npm ci`:

  ```bash
  cd src && npm publish --provenance --access public
  ```

  (with `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}` when using a token). That
  workflow is not in this branch: add it in its own PR when you decide to
  publish.
- **Without provenance**, locally:

  ```bash
  npm whoami
  cd src && npm pack --dry-run          # dist/ and package.json
  npm publish --access public
  ```

Before either: `npm view rocketbox-threejs` returns 404 (the name is free),
`npm run lint && npm run typecheck && npm test` pass, and `src/` has its own
`LICENSE` and `README.md` (npm packs them only from the package folder;
today `src/` has neither, so the tarball would carry no licence text).

Check:

```bash
npm view rocketbox-threejs version dist-tags --json
npm view rocketbox-threejs dist.attestations --json     # present with provenance
cd /tmp && mkdir -p rbx-npm && cd rbx-npm && npm init -y > /dev/null && \
  npm install rocketbox-threejs three && npm audit signatures
```

Then a follow-up PR: the README's npm badge (the comment above it says how)
and its "not on npm yet" lines.

## 11. Posts

Only after steps 5 and 8 pass. Drafts: [threejs-forum.md](threejs-forum.md),
[reddit-threejs.md](reddit-threejs.md), [short-post.md](short-post.md).
Remove or keep the **(after phase 3)** lines depending on whether phase 3 has
shipped. Test the links in a private window first: the repository, the demo
and the release page.

## Follow-ups (separate PRs)

- README: the status block still says phase 1; point "The `.glb` files are
  not in git" at the release downloads and add the demo link and
  screenshots.
- CHANGELOG: list the release script and the Pages deployment under
  `[Unreleased]` (this branch does not touch CHANGELOG.md).
