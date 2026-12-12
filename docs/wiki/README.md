# Wiki sources

The markdown files in this folder are the source of the project's GitHub wiki,
<https://github.com/ch-bas/rocketbox-threejs/wiki>. Edit them here, through pull
requests like any other docs, then publish them to the wiki.

They follow GitHub wiki conventions, so they work when copied as-is:

- one page per file; the file name is the page name, with hyphens for spaces
  (`Getting-started.md` is the page "Getting started");
- links between pages are `[[Page title]]` or `[text](Page-name)`, without
  `.md`, so they do not resolve when browsing this folder on github.com;
- `_Sidebar.md` and `_Footer.md` are shown on every page;
- images point at `https://raw.githubusercontent.com/ch-bas/rocketbox-threejs/main/docs/…`.

This `README.md` is not a wiki page: leave it out when publishing.

## Publishing

The wiki is a separate git repository,
`https://github.com/ch-bas/rocketbox-threejs.wiki.git`. It only exists after the
first page has been created in the web UI: open the repository's **Wiki** tab
(enable it under Settings > Features > Wikis if it is hidden), click
**Create the first page** and save it with any text. The files below replace
it.

Then, from the repository root:

```bash
git clone https://github.com/ch-bas/rocketbox-threejs.wiki.git /tmp/rocketbox-threejs.wiki
rsync -a --delete --exclude .git --exclude README.md docs/wiki/ /tmp/rocketbox-threejs.wiki/
cd /tmp/rocketbox-threejs.wiki
git add -A
git commit -m "Update the wiki from docs/wiki"
git push
```

`--delete` removes pages that no longer exist here, including the placeholder
first page if it was saved under another name than `Home`. Edits made in the
web UI are overwritten on the next publish, so make changes here.

## Keeping it accurate

Every number in these pages comes from `docs/phase1.md`, `docs/phase2.md`,
`docs/catalog.md`, `pipeline/avatars.json`, `pipeline/animations.json`,
`out/report.json` or `out/release/index.json`, and
every code sample follows the API in `src/lib/` (see `docs/api.md`). When the
pipeline or the loader changes, update the pages that describe it in the same
pull request.
