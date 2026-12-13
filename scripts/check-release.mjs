#!/usr/bin/env node
// Check a release tag against the versions and the changelog.
//
//   node scripts/check-release.mjs                 the files against each other
//   node scripts/check-release.mjs --tag v0.1.3    and against the tag (before or after tagging)
//
// Options:
//   --tag <tag>        the tag, `v<version>`; also read from RELEASE_TAG
//   --files-only       a release of the avatar files without a new npm package:
//                      src/package.json may carry another version (see below)
//   --root <dir>       the repository to check (default: this one)
//   --registry <url>   the npm registry (default: https://registry.npmjs.org)
//   --offline          do not ask the registry which versions are published
//   --lines            print the check lines alone, for scripts/publish-release.sh
//
// It checks that
//   - package.json, src/package.json and package-lock.json (the root and the
//     src workspace) carry the same version: the npm package version is the
//     release version. With --files-only the src versions need only agree
//     with each other, and the output says that they were not compared;
//   - the newest "## [<version>]" heading of CHANGELOG.md is that version and
//     has a link definition, "[<version>]: <url>", that names v<version>;
//   - the "[Unreleased]" link, when the changelog has that heading, compares
//     from the newest version's tag: ".../compare/v<version>...HEAD";
//   - the tag, when given, is v<version>;
//   - every example that depends on rocketbox-threejs either links the
//     repository's src/ (file:) or pins an exact version that is published on
//     npm, the same one as in its lockfile.
//
// scripts/publish-release.sh runs it among its checks, so a mismatch stops a
// release before anything is created; the Release check workflow runs it
// again on every pushed v* tag. Exit code 0 when everything holds, 1 when a
// check fails, 2 on a usage error.

import { appendFileSync, existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE = 'rocketbox-threejs';
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** The version headings of a changelog, top first; "Unreleased" is not one. */
export function changelogVersions(text) {
  return [...text.matchAll(/^## \[([^\]]+)\]/gm)].map((m) => m[1]).filter((v) => v.toLowerCase() !== 'unreleased');
}

/** The link definitions of a changelog: `{ '0.1.2': 'https://…' }`. */
export function changelogLinks(text) {
  return Object.fromEntries([...text.matchAll(/^\[([^\]]+)\]:[ \t]*(\S+)/gm)].map((m) => [m[1], m[2]]));
}

/** How an example depends on the package: `none`, `local` (file:, link:, workspace:), `pinned` or `range`. */
export function dependencyShape(spec) {
  if (spec === undefined) return 'none';
  if (/^(file|link|workspace):/.test(spec)) return 'local';
  return SEMVER.test(spec) ? 'pinned' : 'range';
}

/** Everything the checks read, from a checkout at `root`. Missing files come back as `null`. */
export function readRepo(root) {
  const text = (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : null);
  const json = (file) => {
    const content = text(file);
    return content === null ? null : JSON.parse(content);
  };
  const examplesDir = path.join(root, 'examples');
  const examples = [];
  if (existsSync(examplesDir)) {
    for (const entry of readdirSync(examplesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue;
      const pkg = json(`examples/${entry.name}/package.json`);
      if (pkg) examples.push({ name: entry.name, pkg, lock: json(`examples/${entry.name}/package-lock.json`) });
    }
  }
  return {
    rootPkg: json('package.json'),
    libPkg: json('src/package.json'),
    lock: json('package-lock.json'),
    changelog: text('CHANGELOG.md'),
    examples,
  };
}

/**
 * The checks, as `{ ok, text }` lines; `ok` is true, false or 'skip'.
 * `published` is the list of versions on npm, or null when it was not asked.
 */
export function checkRelease(repo, { tag = null, published = null, filesOnly = false } = {}) {
  const lines = [];
  const ok = (text) => lines.push({ ok: true, text });
  const fail = (text) => lines.push({ ok: false, text });
  const skip = (text) => lines.push({ ok: 'skip', text });

  // Versions
  const version = repo.rootPkg?.version;
  if (!repo.rootPkg) fail('package.json is missing');
  else if (!SEMVER.test(version ?? '')) fail(`package.json: "${version}" is not a version`);
  else ok(`package.json ${version}`);

  const same = (label, got) => (got === version ? ok(`${label} ${got}`) : fail(`${label} says ${got ?? 'nothing'}, package.json ${version}`));
  // The npm package version is the release version, unless the release is of the files only.
  const libVersion = repo.libPkg?.version;
  if (!repo.libPkg) fail('src/package.json is missing');
  else if (!filesOnly) same('src/package.json', libVersion);
  else if (libVersion === version) ok(`src/package.json ${libVersion}`);
  else skip(`files-only release: src/package.json is ${libVersion}, not compared with ${version}; no npm package ${version} comes of this release`);
  if (!repo.lock) fail('package-lock.json is missing');
  else {
    same('package-lock.json', repo.lock.version);
    same('package-lock.json, the root package,', repo.lock.packages?.['']?.version);
    const lockLib = repo.lock.packages?.src?.version;
    if (!filesOnly) same('package-lock.json, the src workspace,', lockLib);
    else if (lockLib === libVersion) ok(`package-lock.json, the src workspace, ${lockLib}`);
    else fail(`package-lock.json, the src workspace, says ${lockLib ?? 'nothing'}, src/package.json ${libVersion}`);
  }

  // Changelog
  if (repo.changelog === null) fail('CHANGELOG.md is missing');
  else {
    const newest = changelogVersions(repo.changelog)[0];
    if (newest === undefined) fail('CHANGELOG.md has no "## [<version>]" heading');
    else {
      if (newest === version) ok(`CHANGELOG.md: the newest heading is [${newest}]`);
      else fail(`CHANGELOG.md: the newest heading is [${newest}], package.json says ${version}`);
      const link = changelogLinks(repo.changelog)[newest];
      if (link === undefined) fail(`CHANGELOG.md: [${newest}] has no link definition (a line "[${newest}]: <url>" at the end)`);
      else if (!link.endsWith(`v${newest}`)) fail(`CHANGELOG.md: the link of [${newest}] does not end in v${newest}: ${link}`);
      else ok(`CHANGELOG.md: [${newest}] links to ${link}`);
      // "[Unreleased]" must start where the newest release ends, or its link shows released changes.
      if (/^## \[Unreleased\]/im.test(repo.changelog)) {
        const links = changelogLinks(repo.changelog);
        const unreleased = links.Unreleased ?? links.unreleased;
        if (unreleased === undefined) fail('CHANGELOG.md: [Unreleased] has no link definition');
        else if (!unreleased.endsWith(`/compare/v${newest}...HEAD`)) fail(`CHANGELOG.md: the [Unreleased] link must end in /compare/v${newest}...HEAD: ${unreleased}`);
        else ok(`CHANGELOG.md: [Unreleased] compares from v${newest}`);
      }
    }
  }

  // Tag
  if (tag === null) skip('no tag given: the files are only compared with each other');
  else if (tag === `v${version}`) ok(`the tag ${tag} is v${version}`);
  else fail(`the tag is ${tag}, the files say v${version}`);

  // Examples
  let dependants = 0;
  for (const example of repo.examples) {
    const where = `examples/${example.name}`;
    const spec = example.pkg.dependencies?.[PACKAGE] ?? example.pkg.devDependencies?.[PACKAGE];
    const shape = dependencyShape(spec);
    if (shape === 'none') continue;
    dependants++;
    if (shape === 'local') {
      ok(`${where} uses the repository's own copy (${spec}): no published version to check`);
      continue;
    }
    if (shape === 'range') {
      fail(`${where} depends on ${PACKAGE} "${spec}": pin an exact published version`);
      continue;
    }
    if (published === null) skip(`${where} pins ${spec}: not looked up on npm (--offline)`);
    else if (published.includes(spec)) ok(`${where} pins ${spec}, which is published`);
    else fail(`${where} pins ${spec}, which is not on npm (published: ${published.join(', ') || 'none'})`);
    const locked = example.lock?.packages?.[`node_modules/${PACKAGE}`];
    if (!example.lock) continue;
    if (locked?.version === spec && !locked.link) ok(`${where}/package-lock.json has ${spec}`);
    else fail(`${where}/package-lock.json has ${locked?.link ? `a link to ${locked.resolved}` : (locked?.version ?? 'nothing')}, package.json pins ${spec}`);
  }
  if (!dependants) skip(`no example depends on ${PACKAGE}`);

  return lines;
}

export const failed = (lines) => lines.filter((line) => line.ok === false);

/** The lines for the terminal. */
export function report(lines) {
  const mark = { true: '  ok    ', false: '  FAIL  ', skip: '  skip  ' };
  return lines.map((line) => mark[line.ok] + line.text).join('\n');
}

/** The published versions of a package, from the registry's abbreviated document. A 404 is "none". */
export async function publishedVersions(registry, name = PACKAGE) {
  const url = `${registry.replace(/\/+$/, '')}/${name}`;
  const response = await fetch(url, { headers: { accept: 'application/vnd.npm.install-v1+json' }, signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Object.keys((await response.json()).versions ?? {});
}

/** `{ tag, root, registry, offline, filesOnly, lines }` or `{ error }`. */
export function parseArgs(argv, env = {}) {
  const options = { tag: env.RELEASE_TAG || null, root: null, registry: 'https://registry.npmjs.org', offline: false, filesOnly: false, lines: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--offline') options.offline = true;
    else if (arg === '--files-only') options.filesOnly = true;
    else if (arg === '--lines') options.lines = true;
    else if (arg === '--tag' || arg === '--root' || arg === '--registry') {
      const value = argv[++i];
      if (value === undefined || value === '') return { error: `${arg} needs a value` };
      options[arg.slice(2)] = value;
    } else return { error: `unknown option: ${arg}` };
  }
  if (options.tag !== null && !/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(options.tag)) {
    return { error: `"${options.tag}" is not a release tag (v<major>.<minor>.<patch>)` };
  }
  return options;
}

async function main(argv) {
  const options = parseArgs(argv, process.env);
  if (options.error) {
    console.error(options.error);
    return 2;
  }
  const root = path.resolve(options.root ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const repo = readRepo(root);

  let published = null;
  const lines = [];
  const pins = repo.examples.some((e) => dependencyShape(e.pkg.dependencies?.[PACKAGE] ?? e.pkg.devDependencies?.[PACKAGE]) === 'pinned');
  if (!options.offline && pins) {
    try {
      published = await publishedVersions(options.registry);
    } catch (error) {
      published = [];
      lines.push({ ok: false, text: `could not ask the registry for the published versions: ${error.cause?.message ?? error.message}` });
    }
  }
  lines.push(...checkRelease(repo, { tag: options.tag, published: lines.length ? null : published, filesOnly: options.filesOnly }));

  const bad = failed(lines);
  if (options.lines) {
    console.log(report(lines));
    return bad.length ? 1 : 0;
  }
  const title = `Release check${options.tag ? ` for ${options.tag}` : ''}`;
  const verdict = bad.length ? `${bad.length} check(s) failed.` : 'Everything agrees.';
  console.log(`${title}\n${report(lines)}\n\n${verdict}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n\`\`\`\n${report(lines)}\n\`\`\`\n\n${verdict}\n`);
  }
  if (process.env.GITHUB_ACTIONS) for (const line of bad) console.log(`::error title=${title}::${line.text}`);
  return bad.length ? 1 : 0;
}

// Run as a command, not imported. Both paths are resolved: a checkout may sit behind a symlink.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}
