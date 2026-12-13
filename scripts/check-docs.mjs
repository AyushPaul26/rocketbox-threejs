#!/usr/bin/env node
// Checks the Markdown files of the repository.
//
//   node scripts/check-docs.mjs                 relative links, anchors and the
//                                               translated READMEs (offline)
//   node scripts/check-docs.mjs --external      the http(s) links (network)
//
// Options:
//   --root <dir>      the repository to check (default: this one)
//   --config <file>   default: scripts/check-docs.config.json under the root
//   --report <file>   with --external: write the failures there as Markdown
//
// Offline it checks, for every Markdown file:
//   - a relative link or image points at a file or folder that exists, with
//     the same upper and lower case;
//   - an anchor (#section) exists in the file it points at, by GitHub's rules
//     for heading anchors;
// and, for every README.<language>.md next to README.md:
//   - the same number of headings, with the same levels in the same order;
//   - the same code blocks (comments may be translated, the code may not);
//   - the same images and the same link targets, in the same order.
//
// Each finding is printed as "file:line: what is wrong". Exit code 1 when
// there is one, 2 for a wrong option.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_CONFIG = {
  // Folders whose pages are published to a GitHub wiki: links between pages
  // are [[Page title]] or [text](Page-name), without ".md".
  wikiDirs: [],
  // The README the translations are compared with, and where they are.
  readme: 'README.md',
  // Differences a translation is allowed, each with a reason.
  translationAllow: [],
  // External links that are not requested, each with a reason.
  externalSkip: [],
};

// ---------------------------------------------------------------------------
// Markdown

const FENCE = /^(\s*(?:>\s?)*\s*)(`{3,}|~{3,})\s*([^`]*)$/;

/** GitHub's anchor for a heading: lower case, letters, marks, digits, "_" and "-" kept, spaces to "-". */
export function slugify(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
}

/** The text of a heading as GitHub renders it, without the Markdown and HTML around it. */
export function headingText(raw) {
  let s = raw;
  // images and links: keep the text
  for (let i = 0; i < 4; i += 1) {
    s = s.replace(/!?\[((?:[^[\]]|\\.)*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1').replace(/!?\[((?:[^[\]]|\\.)*)\]\[[^\]]*\]/g, '$1');
  }
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/`+/g, '');
  s = s.replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2');
  s = s.replace(/(?<![\p{L}\p{N}])([*_])(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{N}])/gu, '$2');
  s = s.replace(/~~(.+?)~~/g, '$1');
  s = s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');
  s = s.replace(/\\([!-/:-@[-`{-~])/g, '$1');
  return s.trim();
}

/** Replaces the code spans of a line with spaces, so that links inside them are not read. */
function blankCodeSpans(line) {
  return line.replace(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, (m) => ' '.repeat(m.length));
}

/** The link destination that starts at `from` (just after "]("), or null. */
function readDestination(line, from) {
  let i = from;
  while (line[i] === ' ' || line[i] === '\t') i += 1;
  if (line[i] === '<') {
    const end = line.indexOf('>', i);
    return end === -1 ? null : line.slice(i + 1, end);
  }
  const start = i;
  let depth = 0;
  for (; i < line.length; i += 1) {
    const c = line[i];
    if (c === '\\') {
      i += 1;
    } else if (c === '(') {
      depth += 1;
    } else if (c === ')') {
      if (depth === 0) break;
      depth -= 1;
    } else if (c === ' ' || c === '\t') {
      break;
    }
  }
  if (i > line.length) return null;
  return line.slice(start, i);
}

/** Whether the "]" at `close` ends an image: its "[" has a "!" before it. */
function closesImage(line, close) {
  let depth = 0;
  for (let i = close - 1; i >= 0; i -= 1) {
    if (line[i] === ']') depth += 1;
    else if (line[i] === '[') {
      if (depth === 0) return line[i - 1] === '!';
      depth -= 1;
    }
  }
  return false;
}

/**
 * Reads what the checks need from a Markdown file.
 * Lines are counted from 1.
 */
export function parseMarkdown(text, { wiki = false } = {}) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const headings = [];
  const links = [];
  const codeBlocks = [];
  const anchors = new Set();
  const seen = new Map();
  const addHeading = (level, raw, line) => {
    const textOnly = headingText(raw);
    const base = slugify(textOnly);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const slug = n === 0 ? base : `${base}-${n}`;
    anchors.add(slug);
    headings.push({ level, text: textOnly, slug, line });
  };
  const addLink = (target, kind, line) => {
    const t = target.trim();
    if (t === '') return;
    links.push({ target: t, kind, line });
  };

  let fence = null;
  let inComment = false;
  let previous = '';
  for (let n = 0; n < lines.length; n += 1) {
    const lineNo = n + 1;
    let line = lines[n];

    if (fence) {
      const close = FENCE.exec(line);
      if (close && close[2][0] === fence.char && close[2].length >= fence.length && close[3].trim() === '') {
        codeBlocks.push({ lang: fence.lang, text: fence.body.join('\n'), line: fence.line });
        fence = null;
      } else {
        fence.body.push(line.slice(Math.min(fence.indent, line.length - line.trimStart().length)));
      }
      previous = '';
      continue;
    }
    const open = FENCE.exec(line);
    if (open && !inComment) {
      fence = { char: open[2][0], length: open[2].length, lang: open[3].trim().split(/\s+/)[0] ?? '', indent: open[1].length, body: [], line: lineNo };
      previous = '';
      continue;
    }

    // HTML comments, which may span lines
    if (inComment) {
      const end = line.indexOf('-->');
      if (end === -1) {
        previous = '';
        continue;
      }
      line = ' '.repeat(end + 3) + line.slice(end + 3);
      inComment = false;
    }
    line = line.replace(/<!--[\s\S]*?-->/g, (m) => ' '.repeat(m.length));
    const start = line.indexOf('<!--');
    if (start !== -1) {
      line = line.slice(0, start);
      inComment = true;
    }

    // headings
    const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (atx) {
      addHeading(atx[1].length, atx[2] ?? '', lineNo);
    } else if (/^ {0,3}(=+|-+)[ \t]*$/.test(line) && previous.trim() !== '' && !/^\s*([|#>*+-]|\d+[.)])/.test(previous) && !/^ {0,3}(=+|-+)[ \t]*$/.test(previous)) {
      addHeading(line.trim()[0] === '=' ? 1 : 2, previous.trim(), lineNo - 1);
    }
    previous = line;

    const plain = blankCodeSpans(line);

    // ids that raw HTML sets
    for (const m of plain.matchAll(/<[a-zA-Z][^>]*?\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) anchors.add(m[1] ?? m[2]);

    // [text](target) and ![alt](target)
    // (their targets are then blanked, so that the scan for bare URLs below does not read them again)
    let rest = plain;
    const blank = (from, length) => {
      rest = rest.slice(0, from) + ' '.repeat(length) + rest.slice(from + length);
    };
    for (let at = plain.indexOf(']('); at !== -1; at = plain.indexOf('](', at + 2)) {
      const target = readDestination(plain, at + 2);
      if (target === null) continue;
      addLink(target, closesImage(plain, at) ? 'image' : 'link', lineNo);
      const from = plain.indexOf(target, at + 2);
      blank(from, target.length);
    }
    // [label]: target
    const ref = /^ {0,3}\[([^\]]+)\]:\s*(?:<([^>]*)>|(\S+))/.exec(plain);
    if (ref) {
      addLink(ref[2] ?? ref[3], 'link', lineNo);
      blank(0, ref[0].length);
    }
    // href="…" and src="…"
    for (const m of plain.matchAll(/\b(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      addLink(m[2] ?? m[3], m[1] === 'src' ? 'image' : 'link', lineNo);
      blank(m.index, m[0].length);
    }
    // [[Page]] and [[text|Page]] in a wiki
    if (wiki) {
      for (const m of plain.matchAll(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g)) addLink((m[2] ?? m[1]).trim().replace(/ /g, '-'), 'wiki', lineNo);
    }
    // <https://…> and bare URLs
    for (const m of rest.matchAll(/https?:\/\/[^\s<>"'`\\]+/g)) {
      let url = m[0];
      // a bracket that closes something opened before the URL ends it
      let round = 0;
      let square = 0;
      for (let i = 0; i < url.length; i += 1) {
        const c = url[i];
        if (c === '(') round += 1;
        else if (c === '[') square += 1;
        else if ((c === ')' && (round -= 1) < 0) || (c === ']' && (square -= 1) < 0)) {
          url = url.slice(0, i);
          break;
        }
      }
      // and so does the punctuation of the sentence around it
      url = url.replace(/[.,;:!?*_~。、，！？：；）」』】]+$/u, '');
      const wide = url.search(/[。、，！？：；（）「」『』【】]/u);
      if (wide !== -1) url = url.slice(0, wide);
      addLink(url, 'link', lineNo);
    }
  }
  if (fence) codeBlocks.push({ lang: fence.lang, text: fence.body.join('\n'), line: fence.line });
  return { headings, links, codeBlocks, anchors };
}

// ---------------------------------------------------------------------------
// Files

const SKIP_DIRS = new Set(['.git', 'node_modules', 'out', 'cache', 'dist', 'coverage']);

function walk(root, dir, found) {
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(root, rel, found);
    } else if (/\.md$/i.test(entry.name)) {
      found.push(rel);
    }
  }
}

/** The Markdown files of the repository: what git tracks or would add; every .md when it is not a git checkout. */
export function listMarkdownFiles(root) {
  if (existsSync(path.join(root, '.git'))) {
    try {
      const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md', '*.MD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return out
        .split('\0')
        .filter((f) => f !== '' && existsSync(path.join(root, f)))
        .sort();
    } catch {
      // not a usable git checkout: fall through
    }
  }
  const found = [];
  walk(root, '', found);
  return found.sort();
}

const dirCache = new Map();
function entriesOf(dir) {
  let names = dirCache.get(dir);
  if (!names) {
    try {
      names = new Set(readdirSync(dir));
    } catch {
      names = new Set();
    }
    dirCache.set(dir, names);
  }
  return names;
}

/** Whether `rel` exists under `root` with exactly this spelling (macOS and Windows ignore case; GitHub does not). */
export function existsExactly(root, rel) {
  let dir = root;
  for (const part of rel.split('/')) {
    if (part === '' || part === '.') continue;
    if (!entriesOf(dir).has(part)) return false;
    dir = path.join(dir, part);
  }
  return true;
}

function isWikiPage(file, config) {
  const dir = path.posix.dirname(file);
  return config.wikiDirs.includes(dir) && path.posix.basename(file) !== 'README.md';
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

// ---------------------------------------------------------------------------
// Relative links and anchors

/**
 * Checks every relative link and anchor of `files` (paths under `root`, with "/").
 * Returns findings: { file, line, message }.
 */
export function checkLocalLinks(root, files, config = DEFAULT_CONFIG) {
  dirCache.clear();
  const parsed = new Map();
  const parse = (file) => {
    if (!parsed.has(file)) parsed.set(file, parseMarkdown(readFileSync(path.join(root, file), 'utf8'), { wiki: isWikiPage(file, config) }));
    return parsed.get(file);
  };
  const findings = [];
  for (const file of files) {
    const doc = parse(file);
    const wiki = isWikiPage(file, config);
    for (const link of doc.links) {
      const { target, line } = link;
      if (HAS_SCHEME.test(target) || target.startsWith('//')) continue;
      const hashAt = target.indexOf('#');
      const anchor = hashAt === -1 ? null : safeDecode(target.slice(hashAt + 1));
      let rawPath = hashAt === -1 ? target : target.slice(0, hashAt);
      const queryAt = rawPath.indexOf('?');
      if (queryAt !== -1) rawPath = rawPath.slice(0, queryAt);
      rawPath = safeDecode(rawPath);

      let dest = file;
      if (rawPath !== '') {
        const dir = path.posix.dirname(file);
        if (wiki && !rawPath.includes('/') && !/\.[A-Za-z0-9]+$/.test(rawPath)) {
          // a wiki page, named without ".md"
          dest = path.posix.join(dir, `${rawPath}.md`);
          if (!existsExactly(root, dest)) {
            findings.push({ file, line, message: `wiki link "${target}": no page ${dest}` });
            continue;
          }
        } else {
          dest = rawPath.startsWith('/') ? path.posix.normalize(rawPath.slice(1)) : path.posix.normalize(path.posix.join(dir, rawPath));
          if (dest === '..' || dest.startsWith('../')) {
            findings.push({ file, line, message: `link "${target}" leaves the repository` });
            continue;
          }
          if (dest === '.') dest = '';
          dest = dest.replace(/\/$/, '');
          if (!existsExactly(root, dest)) {
            const wrongCase = existsSync(path.join(root, dest));
            findings.push({ file, line, message: wrongCase ? `link "${target}": ${dest} exists only with other upper or lower case` : `link "${target}": no file ${dest}` });
            continue;
          }
        }
      }
      if (anchor === null || anchor === '' || !/\.md$/i.test(dest)) continue;
      if (dest !== file && !statSync(path.join(root, dest)).isFile()) continue;
      const anchors = parse(dest).anchors;
      if (!anchors.has(anchor)) {
        const where = dest === file ? 'this file' : dest;
        const close = [...anchors].find((a) => a.toLowerCase() === anchor.toLowerCase());
        findings.push({ file, line, message: `anchor "#${anchor}": no such heading in ${where}${close ? ` (did you mean "#${close}"?)` : ''}` });
      }
    }
  }
  return findings;
}

// ---------------------------------------------------------------------------
// Translated READMEs

const HASH_COMMENT = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'yaml', 'yml', 'python', 'py', 'toml', 'ini', 'dockerfile']);
const SLASH_COMMENT = new Set(['js', 'jsx', 'ts', 'tsx', 'javascript', 'typescript', 'mjs', 'json', 'jsonc', 'c', 'cpp', 'java', 'css', 'glsl']);
const HTML_COMMENT = new Set(['html', 'xml', 'svg', 'vue']);

/**
 * A code block without its comments, one entry per line that still has code:
 * translations may translate the comments, not the code.
 */
export function codeWithoutComments(lang, text) {
  const l = lang.toLowerCase();
  if (l === '' || l === 'text' || l === 'txt') {
    // A listing: "name   what it is". The names in the first column must
    // match; the description, and how it wraps, is the translator's.
    return text
      .split('\n')
      .filter((line) => /^\S/.test(line))
      .map((line) => line.split(/\s+/)[0]);
  }
  let body = text;
  if (HTML_COMMENT.has(l) || SLASH_COMMENT.has(l)) body = body.replace(/<!--[\s\S]*?-->/g, '');
  if (SLASH_COMMENT.has(l) || HTML_COMMENT.has(l)) body = body.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (let line of body.split('\n')) {
    if (HASH_COMMENT.has(l)) line = line.replace(/(^|\s)#.*$/, '');
    if (SLASH_COMMENT.has(l) || HTML_COMMENT.has(l)) line = line.replace(/(^|\s)\/\/.*$/, '');
    line = line.replace(/\s+/g, ' ').trim();
    if (line !== '') out.push(line);
  }
  return out;
}

/** Per heading: its level and how many code blocks, images and links follow it before the next heading. */
function sectionShapes(doc) {
  return doc.headings.map((h, i) => {
    const end = doc.headings[i + 1]?.line ?? Infinity;
    const inside = (x) => x.line > h.line && x.line < end;
    const links = doc.links.filter(inside);
    return [h.level, doc.codeBlocks.filter(inside).length, links.filter((l) => l.kind === 'image').length, links.length].join(' ');
  });
}

function translationFiles(root, config) {
  const dir = path.posix.dirname(config.readme);
  const base = path.posix.basename(config.readme, '.md');
  const pattern = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.[A-Za-z0-9-]+\\.md$`);
  return [...entriesOf(path.join(root, dir))]
    .filter((name) => pattern.test(name))
    .sort()
    .map((name) => (dir === '.' ? name : `${dir}/${name}`));
}

function isAllowed(config, file, message) {
  return config.translationAllow.some((rule) => (rule.file === undefined || rule.file === file) && message.includes(rule.message));
}

/**
 * Compares each README.<language>.md with the English README.
 * Returns findings: { file, line, message }.
 */
export function checkTranslations(root, config = DEFAULT_CONFIG) {
  dirCache.clear();
  const english = config.readme;
  if (!existsExactly(root, english)) return [];
  const files = translationFiles(root, config);
  const all = [english, ...files];
  const read = (file) => parseMarkdown(readFileSync(path.join(root, file), 'utf8'));
  const source = read(english);
  const findings = [];
  const add = (file, line, message) => {
    if (!isAllowed(config, file, message)) findings.push({ file, line, message });
  };
  // A link to another language's README belongs to the language switcher; an
  // anchor is compared by the heading it points at, since headings are translated.
  const isReadme = (target) => all.includes(target.split('#')[0]) && !target.startsWith('#');
  const describe = (doc, link) => {
    if (link.target.startsWith('#')) {
      const anchor = safeDecode(link.target.slice(1));
      const index = doc.headings.findIndex((h) => h.slug === anchor);
      return index === -1 ? link.target : `#<heading ${index + 1}>`;
    }
    return link.target;
  };
  const shown = (doc, link) => (link.target.startsWith('#') && describe(doc, link) !== link.target ? `${link.target} (${describe(doc, link).slice(2, -1)})` : link.target);
  const srcLinks = source.links.filter((l) => l.kind !== 'image' && !isReadme(l.target));
  const srcImages = source.links.filter((l) => l.kind === 'image');

  for (const file of files) {
    const doc = read(file);
    const last = Math.max(1, readFileSync(path.join(root, file), 'utf8').split(/\r?\n/).length);

    // the language switcher: every other README, and none twice
    const others = all.filter((f) => f !== file);
    const switcher = doc.links.filter((l) => l.kind !== 'image' && isReadme(l.target));
    for (const other of others) {
      if (!switcher.some((l) => l.target === path.posix.basename(other))) add(file, 1, `no link to ${other} (the language switcher lists every other README)`);
    }
    const sourceSwitcher = source.links.filter((l) => l.kind !== 'image' && isReadme(l.target));
    if (!sourceSwitcher.some((l) => l.target === path.posix.basename(file))) add(english, 1, `no link to ${file} (the language switcher lists every translation)`);

    // headings
    const count = Math.min(source.headings.length, doc.headings.length);
    let headingsDiffer = false;
    for (let i = 0; i < count; i += 1) {
      const a = source.headings[i];
      const b = doc.headings[i];
      if (a.level !== b.level) {
        add(file, b.line, `heading ${i + 1} "${b.text}" is level ${b.level}; ${english}:${a.line} "${a.text}" is level ${a.level}`);
        headingsDiffer = true;
        break;
      }
    }
    if (!headingsDiffer && source.headings.length !== doc.headings.length) {
      // Where: the first section whose code blocks, images and links are not those of the English one.
      const want = sectionShapes(source);
      const got = sectionShapes(doc);
      let at = 0;
      while (at < count && want[at] === got[at]) at += 1;
      // A heading that went while its text stayed changes the section before it.
      const [longer, shorter] = want.length > got.length ? [want, got] : [got, want];
      if (at < count && shorter[at] !== longer[at + 1]) at += 1;
      if (doc.headings.length < source.headings.length) {
        const a = source.headings[at];
        add(file, doc.headings[at]?.line ?? doc.headings[at - 1]?.line ?? last, `${doc.headings.length} headings, ${english} has ${source.headings.length}: the first section without a counterpart seems to be ${english}:${a.line} "${a.text}"`);
      } else {
        const b = doc.headings[at];
        add(file, b.line, `${doc.headings.length} headings, ${english} has ${source.headings.length}: the first section without a counterpart seems to be "${b.text}"`);
      }
    }

    // code blocks
    const blocks = Math.min(source.codeBlocks.length, doc.codeBlocks.length);
    for (let i = 0; i < blocks; i += 1) {
      const a = source.codeBlocks[i];
      const b = doc.codeBlocks[i];
      if (a.lang !== b.lang) {
        add(file, b.line, `code block ${i + 1} is "${b.lang || 'plain'}"; ${english}:${a.line} is "${a.lang || 'plain'}"`);
        continue;
      }
      const want = codeWithoutComments(a.lang, a.text);
      const got = codeWithoutComments(b.lang, b.text);
      const at = want.findIndex((line, j) => line !== got[j]);
      if (at !== -1 || got.length !== want.length) {
        const j = at === -1 ? want.length : at;
        add(file, b.line, `code block ${i + 1} differs from ${english}:${a.line} at its code line ${j + 1}: "${got[j] ?? '(nothing)'}" instead of "${want[j] ?? '(nothing)'}"`);
      }
    }
    if (source.codeBlocks.length !== doc.codeBlocks.length) {
      const extra = doc.codeBlocks[blocks];
      const missing = source.codeBlocks[blocks];
      add(file, extra?.line ?? doc.codeBlocks[blocks - 1]?.line ?? last, `${doc.codeBlocks.length} code blocks, ${english} has ${source.codeBlocks.length}${missing ? `: the first one missing is ${english}:${missing.line}` : ''}`);
    }

    // images and links, in order
    const compare = (what, want, got) => {
      const n = Math.min(want.length, got.length);
      for (let i = 0; i < n; i += 1) {
        if (describe(source, want[i]) !== describe(doc, got[i])) {
          add(file, got[i].line, `${what} ${i + 1} points at ${shown(doc, got[i])}; ${english}:${want[i].line} points at ${shown(source, want[i])}`);
          return;
        }
      }
      if (want.length !== got.length) {
        if (got.length < want.length) add(file, got[n - 1]?.line ?? last, `${got.length} ${what}s, ${english} has ${want.length}: the first one missing is ${english}:${want[n].line} ${shown(source, want[n])}`);
        else add(file, got[n].line, `${got.length} ${what}s, ${english} has ${want.length}: ${shown(doc, got[n])} has no counterpart`);
      }
    };
    compare(
      'image',
      srcImages,
      doc.links.filter((l) => l.kind === 'image'),
    );
    compare(
      'link',
      srcLinks,
      doc.links.filter((l) => l.kind !== 'image' && !isReadme(l.target)),
    );
  }
  return findings;
}

// ---------------------------------------------------------------------------
// External links

/** Every http(s) link of `files`, each with the places that use it. */
export function collectExternalLinks(root, files, config = DEFAULT_CONFIG) {
  const byUrl = new Map();
  for (const file of files) {
    const doc = parseMarkdown(readFileSync(path.join(root, file), 'utf8'), { wiki: isWikiPage(file, config) });
    for (const link of doc.links) {
      if (!/^https?:\/\//i.test(link.target)) continue;
      const url = link.target.replace(/&amp;/g, '&');
      if (!byUrl.has(url)) byUrl.set(url, []);
      byUrl.get(url).push({ file, line: link.line });
    }
  }
  return byUrl;
}

export function skipReason(url, config = DEFAULT_CONFIG) {
  for (const rule of config.externalSkip) {
    if (url.startsWith(rule.prefix)) return rule.reason;
  }
  return null;
}

async function requestOnce(url, timeoutMs) {
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': 'docs-link-check (node)', accept: '*/*' },
  });
  await response.body?.cancel().catch(() => {});
  return response.status;
}

/**
 * Requests each URL once (again after a network error, a 429 or a 5xx).
 * Returns { url, places, status } for those that do not answer 2xx.
 */
export async function checkExternalLinks(byUrl, config = DEFAULT_CONFIG, { concurrency = 6, timeoutMs = 20000, retries = 2, retryDelayMs = 3000, log = () => {} } = {}) {
  const queue = [...byUrl.keys()].filter((url) => {
    const reason = skipReason(url, config);
    if (reason) log(`skip  ${url}  (${reason})`);
    return !reason;
  });
  const failures = [];
  let next = 0;
  const worker = async () => {
    for (;;) {
      const url = queue[next];
      next += 1;
      if (url === undefined) return;
      let status = '';
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        try {
          const code = await requestOnce(url, timeoutMs);
          status = code >= 200 && code < 300 ? 'ok' : `HTTP ${code}`;
          if (status === 'ok' || !(code === 429 || code >= 500)) break;
        } catch (error) {
          const cause = error?.cause?.code ?? error?.cause?.message ?? error?.name ?? 'error';
          status = error?.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} s` : `request failed (${cause})`;
        }
        if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
      }
      log(`${status === 'ok' ? 'ok   ' : 'FAIL '} ${url}${status === 'ok' ? '' : `  ${status}`}`);
      if (status !== 'ok') failures.push({ url, status, places: byUrl.get(url) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return failures.sort((a, b) => a.url.localeCompare(b.url));
}

/** The failures as the body of an issue. */
export function externalReport(failures, checked) {
  const lines = [`${failures.length} of ${checked} external links in the Markdown files did not answer.`, '', '| Link | Result | Used in |', '| --- | --- | --- |'];
  for (const f of failures) {
    lines.push(`| ${f.url.replace(/\|/g, '%7C')} | ${f.status} | ${f.places.map((p) => `\`${p.file}:${p.line}\``).join(', ')} |`);
  }
  lines.push('', 'Fix the link, or, when the site only refuses automated requests, add it to `externalSkip` in `scripts/check-docs.config.json` with the reason.', 'Run it locally with `node scripts/check-docs.mjs --external`.');
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------------
// Command line

export function loadConfig(root, file) {
  const configPath = file ?? path.join(root, 'scripts/check-docs.config.json');
  if (!existsSync(configPath)) {
    if (file) throw new Error(`no config file ${file}`);
    return { ...DEFAULT_CONFIG };
  }
  const given = JSON.parse(readFileSync(configPath, 'utf8'));
  for (const key of Object.keys(given)) {
    if (!(key in DEFAULT_CONFIG)) throw new Error(`${configPath}: unknown key "${key}"`);
  }
  for (const rule of [...(given.translationAllow ?? []), ...(given.externalSkip ?? [])]) {
    if (typeof rule.reason !== 'string' || rule.reason.trim() === '') throw new Error(`${configPath}: every allowed exception needs a "reason"`);
  }
  return { ...DEFAULT_CONFIG, ...given };
}

function printFindings(findings, stream) {
  for (const f of [...findings].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) stream.write(`${f.file}:${f.line}: ${f.message}\n`);
}

export async function main(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  let root = path.resolve(HERE, '..');
  let configFile;
  let external = false;
  let report;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      i += 1;
      if (argv[i] === undefined) throw new Error(`${arg} needs a value`);
      return argv[i];
    };
    try {
      if (arg === '--root') root = path.resolve(value());
      else if (arg === '--config') configFile = path.resolve(value());
      else if (arg === '--report') report = path.resolve(value());
      else if (arg === '--external') external = true;
      else if (arg === '-h' || arg === '--help') {
        stdout.write(
          `${readFileSync(fileURLToPath(import.meta.url), 'utf8')
            .split('\n')
            .slice(1, 24)
            .map((l) => l.replace(/^\/\/ ?/, ''))
            .join('\n')}\n`,
        );
        return 0;
      } else throw new Error(`unknown option: ${arg} (see --help)`);
    } catch (error) {
      stderr.write(`${error.message}\n`);
      return 2;
    }
  }
  let config;
  try {
    config = loadConfig(root, configFile);
  } catch (error) {
    stderr.write(`${error.message}\n`);
    return 2;
  }
  const files = listMarkdownFiles(root);

  if (external) {
    const byUrl = collectExternalLinks(root, files, config);
    const failures = await checkExternalLinks(byUrl, config, { log: (line) => stdout.write(`${line}\n`) });
    const checked = [...byUrl.keys()].filter((url) => !skipReason(url, config)).length;
    if (failures.length === 0) {
      stdout.write(`External links: ${checked} checked in ${files.length} Markdown files, all answer.\n`);
      return 0;
    }
    for (const f of failures) for (const p of f.places) stderr.write(`${p.file}:${p.line}: ${f.url}: ${f.status}\n`);
    if (report) writeFileSync(report, externalReport(failures, checked));
    stderr.write(`External links: ${failures.length} of ${checked} did not answer.\n`);
    return 1;
  }

  const linkFindings = checkLocalLinks(root, files, config);
  const translationFindings = checkTranslations(root, config);
  printFindings([...linkFindings, ...translationFindings], stderr);
  const translations = translationFiles(root, config).length;
  if (linkFindings.length + translationFindings.length > 0) {
    stderr.write(`Docs check: ${linkFindings.length} broken links or anchors, ${translationFindings.length} differences in the translated READMEs.\n`);
    return 1;
  }
  stdout.write(`Docs check: ${files.length} Markdown files, links and anchors resolve; ${translations} translated READMEs match ${config.readme}.\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
