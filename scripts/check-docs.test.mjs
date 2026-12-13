// Tests of scripts/check-docs.mjs: node --test 'scripts/*.test.mjs'

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, checkExternalLinks, checkLocalLinks, checkTranslations, codeCell, codeSpan, codeWithoutComments, collectExternalLinks, docsSummary, externalReport, isGithubRoute, headingText, listMarkdownFiles, loadConfig, main, namesTag, parseMarkdown, slugify } from './check-docs.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const made = [];
/** A folder with the given files ({ 'docs/a.md': 'text' }). */
function repo(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-'));
  made.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  return root;
}
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const messages = (findings) => findings.map((f) => `${f.file}:${f.line}: ${f.warning ? 'warning: ' : ''}${f.message}`);

/** Runs the command line and collects what it prints. */
async function run(args) {
  let out = '';
  let err = '';
  const code = await main(args, { stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: {} });
  return { code, out, err };
}

describe('heading anchors', () => {
  // Each pair was read from the page github.com renders for this repository.
  const cases = [
    ['Quick start', 'quick-start'],
    ['Credits and licence', 'credits-and-licence'],
    ['defaultAvatarLoader()', 'defaultavatarloader'],
    ['setMorph(name, weight)', 'setmorphname-weight'],
    ['[0.1.0] - 2026-12-12', '010---2026-12-12'],
    ['क्विक स्टार्ट', 'क्विक-स्टार्ट'],
    ['क्रेडिट और लाइसेंस', 'क्रेडिट-और-लाइसेंस'],
    ['詳細レベル', '詳細レベル'],
    ['クレジットとライセンス', 'クレジットとライセンス'],
    ['致谢与许可', '致谢与许可'],
    ['Hızlı başlangıç', 'hızlı-başlangıç'],
    ['Emeği geçenler ve lisans', 'emeği-geçenler-ve-lisans'],
    ['Danksagungen und Lizenz', 'danksagungen-und-lizenz'],
  ];
  for (const [text, slug] of cases) {
    test(`"${text}" is #${slug}`, () => assert.equal(slugify(text), slug));
  }

  test('keeps "_" and "-", drops other punctuation and emoji', () => {
    assert.equal(slugify('snake_case & kebab-case: 50% ✅ done!'), 'snake_case--kebab-case-50--done');
  });

  test('the text of a heading is what is rendered, not the Markdown', () => {
    assert.equal(headingText('The `loadAvatar()` **loader** and [the docs](docs/api.md)'), 'The loadAvatar() loader and the docs');
    assert.equal(headingText('A <sub>small</sub> note &amp; more'), 'A small note & more');
    assert.equal(headingText('snake_case_name stays'), 'snake_case_name stays');
  });

  test('an escaped bracket does not end the text of a link', () => {
    assert.equal(headingText('See [a\\]b](docs/api.md) now'), 'See a]b now');
    assert.equal(headingText('Not a link: [a\\](docs/api.md)'), 'Not a link: [a](docs/api.md)');
    assert.equal(headingText('![logo \\[x\\]](a.png) and [ref \\\\][r]'), 'logo [x] and ref \\');
  });

  test('a long line of escapes after "[" is read in linear time', () => {
    const lines = ['\\[' + '\\\\Z'.repeat(16666), '[' + '\\\\Z'.repeat(16666), '[a](' + '\\\\Z'.repeat(16666), '[' + '\\]'.repeat(25000)];
    for (const line of lines) {
      assert.ok(line.length >= 49999, `${line.length} characters`);
      const before = process.cpuUsage();
      headingText(line);
      const { user, system } = process.cpuUsage(before);
      assert.ok((user + system) / 1000 < 2000, `${Math.round((user + system) / 1000)} ms of CPU for ${line.slice(0, 8)}…`);
    }
  });

  test('no tag is left in the text of a heading, however the tags are nested', () => {
    assert.equal(headingText('A <span class="x">b</span> c <br/>'), 'A b c');
    assert.equal(headingText('1 < 2 and 3 > 2'), '1  2');
    assert.equal(headingText('empty <> stays, open < stays'), 'empty <> stays, open < stays');
    for (const raw of ['<scr<script>ipt>x</scr</script>ipt>', '<<b>script>x', '<<>script>x<', '<><script>x', '<scr<>ipt>']) {
      assert.doesNotMatch(headingText(raw), /<[^>]+>/, raw);
    }
  });

  test('a character reference is decoded once', () => {
    assert.equal(headingText('&lt;b&gt; &quot;x&quot;&nbsp;&amp; y'), '<b> "x" & y');
    assert.equal(headingText('write &amp;lt; for &lt; and &amp;amp; for &amp;'), 'write &lt; for < and &amp; for &');
  });

  test('a repeated heading gets -1, -2', () => {
    const doc = parseMarkdown('# Added\n\n## Added\n\n### Added\n');
    assert.deepEqual(
      doc.headings.map((h) => h.slug),
      ['added', 'added-1', 'added-2'],
    );
  });

  test('headings in code blocks and comments are not headings', () => {
    const doc = parseMarkdown('# One\n\n```bash\n# not a heading\n```\n\n<!--\n# hidden\n-->\n\nTwo\n---\n\n~~~\n## nor this\n~~~\n');
    assert.deepEqual(
      doc.headings.map((h) => [h.level, h.text, h.line]),
      [
        [1, 'One', 1],
        [2, 'Two', 11],
      ],
    );
    assert.equal(doc.codeBlocks.length, 2);
  });

  test('ids set in HTML are anchors too', () => {
    const doc = parseMarkdown('<a name="top"></a>\n<h2 id="by-hand">By hand</h2>\n');
    assert.ok(doc.anchors.has('top'));
    assert.ok(doc.anchors.has('by-hand'));
  });
});

describe('links in Markdown', () => {
  test('finds links, images, HTML attributes, definitions and bare URLs, with their lines', () => {
    const doc = parseMarkdown(
      [
        '[![CI](https://example.org/badge.svg)](https://example.org/ci) and [docs](docs/api.md#types "API")',
        '<img src="docs/a.webp" alt="a"> <a href="README.de.md">Deutsch</a>',
        '[ref]: https://example.org/ref',
        'See <https://example.org/auto> or https://example.org/bare.',
        'In code: `[no](nowhere.md)` and https://example.org/wiki_(page).',
        '```',
        '[not](a-link.md) https://example.org/in-code',
        '```',
      ].join('\n'),
    );
    assert.deepEqual(
      doc.links.map((l) => [l.line, l.kind, l.target]),
      [
        [1, 'image', 'https://example.org/badge.svg'],
        [1, 'link', 'https://example.org/ci'],
        [1, 'link', 'docs/api.md#types'],
        [2, 'image', 'docs/a.webp'],
        [2, 'link', 'README.de.md'],
        [3, 'link', 'https://example.org/ref'],
        [4, 'link', 'https://example.org/auto'],
        [4, 'link', 'https://example.org/bare'],
        [5, 'link', 'https://example.org/wiki_(page)'],
      ],
    );
  });

  test('a URL ends at the bracket or the punctuation that follows it, in any script', () => {
    const doc = parseMarkdown('[https://example.org/faq][FAQ] と [リリース](https://example.org/releases)で、(https://example.org/x)。\n');
    assert.deepEqual(
      doc.links.map((l) => l.target),
      ['https://example.org/releases', 'https://example.org/faq', 'https://example.org/x'],
    );
  });
});

describe('relative links and anchors', () => {
  test('a repository whose links resolve has no findings', () => {
    const root = repo({
      'README.md': '# Title\n\n## Quick start\n\n[api](docs/api.md#load-an-avatar) [self](#quick-start) [dir](docs/) [img](docs/a.png?raw=true)\n[root](/docs/api.md) [src line](src/index.ts#L3) [mail](mailto:a@example.org) [web](https://example.org/x#y)\n',
      'docs/api.md': '# API\n\n## Load an avatar\n\n[back](../README.md#title) [up](..) [encoded](../README.md#%E3%83%9C%E3%83%BC%E3%83%B3)\n',
      'docs/a.png': 'png',
      'src/index.ts': 'export {};\n',
    });
    writeFileSync(path.join(root, 'README.md'), `${readFileSync(path.join(root, 'README.md'), 'utf8')}\n## ボーン\n`);
    assert.deepEqual(messages(checkLocalLinks(root, listMarkdownFiles(root))), []);
  });

  test('a missing file, a wrong anchor and wrong case are reported with file and line', () => {
    const root = repo({
      'README.md': '# Title\n\n[gone](docs/gone.md)\n[bad anchor](docs/api.md#load-avatar)\n\n[own](#nope) <img src="docs/missing.webp">\n[case](docs/API.md) [case anchor](#Title)\n[out](../other/README.md)\n',
      'docs/api.md': '# API\n\n## Load an avatar\n',
    });
    assert.deepEqual(messages(checkLocalLinks(root, listMarkdownFiles(root))), [
      'README.md:3: link "docs/gone.md": no file docs/gone.md',
      'README.md:4: anchor "#load-avatar": no such heading in docs/api.md',
      'README.md:6: anchor "#nope": no such heading in this file',
      'README.md:6: link "docs/missing.webp": no file docs/missing.webp',
      process.platform === 'linux' ? 'README.md:7: link "docs/API.md": no file docs/API.md' : 'README.md:7: link "docs/API.md": docs/API.md exists only with other upper or lower case',
      'README.md:7: anchor "#Title": no such heading in this file (did you mean "#title"?)',
      'README.md:8: link "../other/README.md" leaves the repository',
    ]);
  });

  test('an anchor to a translated heading is checked by its real anchor', () => {
    const root = repo({
      'README.hi.md': '# शीर्षक\n\n- [डाउनलोड](#डाउनलोड)\n- [क्विक स्टार्ट](#क्विक-स्टार्ट)\n- [गलत](#क्विक_स्टार्ट)\n\n## डाउनलोड\n\n## क्विक स्टार्ट\n',
    });
    assert.deepEqual(messages(checkLocalLinks(root, ['README.hi.md'])), ['README.hi.md:5: anchor "#क्विक_स्टार्ट": no such heading in this file']);
  });

  test('links to the pages of the repository on github.com are accepted, other ways out are not', () => {
    const root = repo({
      'README.md': '[issues](../../issues) [new](../../issues/new?template=bug.yml) [pr](../../pull/12) [home](../..) [rel](../../releases/latest)\n[out](../../other-repo) [up](../README.md) [far](../../../issues)\n',
      'docs/a.md': '[issues](../../../issues) [wiki](../../../wiki/Home#top)\n[not from here](../../issues)\n',
    });
    assert.deepEqual(messages(checkLocalLinks(root, listMarkdownFiles(root))), [
      'README.md:2: link "../../other-repo" leaves the repository',
      'README.md:2: link "../README.md" leaves the repository',
      'README.md:2: link "../../../issues" leaves the repository',
      'docs/a.md:2: link "../../issues" leaves the repository',
    ]);
    assert.equal(isGithubRoute('../../issues'), true);
    assert.equal(isGithubRoute('../issues'), false);
  });

  test('links in an indented code block are not read; an indented list paragraph is', () => {
    const root = repo({
      'README.md': ['# T', '', 'Example:', '', '    [not a link](nowhere.md)', '', '    <img src="nothing.png">', '', 'Text [real](gone.md).', '', '- item', '', '    [in a list](missing.md)', '', '<table>', '    <td><img src="lost.png"></td>', '</table>', ''].join('\n'),
    });
    assert.deepEqual(messages(checkLocalLinks(root, ['README.md'])), ['README.md:9: link "gone.md": no file gone.md', 'README.md:13: link "missing.md": no file missing.md', 'README.md:16: link "lost.png": no file lost.png']);
  });

  test('a reference link needs its definition', () => {
    const root = repo({
      'README.md': ['See [the docs][docs], [Other][], [b][undefined-ref] and [Mixed Case][DOCS].', 'Not links: `[a][b]`, items[0][1], a footnote[^1][^2] and [x](README.md)[y].', '', '[docs]: README.md', '[other]: README.md', ''].join('\n'),
    });
    assert.deepEqual(messages(checkLocalLinks(root, ['README.md'])), ['README.md:1: reference link "[undefined-ref]": no "[undefined-ref]: …" definition in this file']);
  });

  test('wiki pages link to each other without ".md"', () => {
    const config = { ...DEFAULT_CONFIG, wikiDirs: ['docs/wiki'] };
    const root = repo({
      'docs/wiki/Home.md': '[[Getting started]] [Face shapes](Face-shapes) [[the start|Getting started]] [anchor](Getting-started#install)\n[[No such page]] [gone](Gone) [bad](Getting-started#nope)\n',
      'docs/wiki/Getting-started.md': '# Getting started\n\n## Install\n',
      'docs/wiki/Face-shapes.md': '# Face shapes\n',
      'docs/wiki/README.md': 'Not a wiki page: [[Home]] is not read as a link here, [Home](Home.md) is.\n',
    });
    assert.deepEqual(messages(checkLocalLinks(root, listMarkdownFiles(root), config)), [
      'docs/wiki/Home.md:2: wiki link "Gone": no page docs/wiki/Gone.md',
      'docs/wiki/Home.md:2: anchor "#nope": no such heading in docs/wiki/Getting-started.md',
      'docs/wiki/Home.md:2: wiki link "No-such-page": no page docs/wiki/No-such-page.md',
    ]);
  });
});

describe('translated READMEs', () => {
  const english = [
    '<a href="README.de.md">Deutsch</a> · <a href="README.ja.md">日本語</a>',
    '# Project',
    '![hero](docs/hero.webp)',
    '## Download',
    'See the [releases](https://example.org/releases) and [Quick start](#quick-start).',
    '## Quick start',
    '```bash',
    'npm install project   # adds the package',
    '```',
    '### Load',
    '```js',
    '// Loads one avatar.',
    "const avatar = await loadAvatar('a'); // by its id",
    '```',
    '```',
    'out/a.glb    the avatar',
    'out/b.json   sizes and',
    '             triangles',
    '```',
    '',
  ];
  const german = [
    '<a href="README.md">English</a> · <a href="README.ja.md">日本語</a>',
    '# Projekt',
    '![Titelbild](docs/hero.webp)',
    '## Herunterladen',
    'Siehe die [Releases](https://example.org/releases) und den [Schnellstart](#schnellstart).',
    '## Schnellstart',
    '```bash',
    'npm install project   # fügt das Paket hinzu',
    '```',
    '### Laden',
    '```js',
    '// Lädt einen Avatar,',
    '// und zwar genau einen.',
    "const avatar = await loadAvatar('a'); // über seine Kennung",
    '```',
    '```',
    'out/a.glb    der Avatar',
    'out/b.json   Größen und Dreiecke',
    '```',
    '',
  ];
  const japanese = german.map((line) =>
    line
      .replace('<a href="README.md">English</a> · <a href="README.ja.md">日本語</a>', '<a href="README.md">English</a> · <a href="README.de.md">Deutsch</a>')
      .replace('## Schnellstart', '## クイックスタート')
      .replace('(#schnellstart)', '(#クイックスタート)'),
  );
  const files = (de = german, ja = japanese) => ({ 'README.md': english.join('\n'), 'README.de.md': de.join('\n'), 'README.ja.md': ja.join('\n') });
  const change = (lines, from, to) => {
    assert.ok(
      lines.some((l) => l.includes(from)),
      `the fixture has no "${from}"`,
    );
    return lines.map((l) => l.replace(from, to));
  };
  // failures first, then warnings
  const check = (de, ja) => {
    const found = checkTranslations(repo(files(de, ja)));
    return messages([...found.filter((f) => !f.warning), ...found.filter((f) => f.warning)]);
  };

  test('translated text, comments and anchors are not differences', () => {
    assert.deepEqual(check(), []);
  });

  // What the English file has and the translation lacks: a warning.

  test('behind: a missing section is a warning, and names the section', () => {
    const without = german.slice(0, 9).concat(['']);
    assert.deepEqual(check(without), ['README.de.md:6: warning: behind README.md: missing section "Load", README.md:10']);
  });

  test('behind: a missing link, image, code block and switcher entry are warnings', () => {
    assert.deepEqual(check(change(german, ' und den [Schnellstart](#schnellstart)', '')), ['README.de.md:4: warning: behind README.md: missing link to #quick-start, README.md:5']);
    assert.deepEqual(check(change(german, '![Titelbild](docs/hero.webp)', '')), ['README.de.md:2: warning: behind README.md: missing image to docs/hero.webp, README.md:3']);
    const without = german.slice(0, 15).concat(german.slice(19));
    assert.deepEqual(check(without), ['README.de.md:11: warning: behind README.md: missing code block, README.md:15']);
    const withoutFirst = german.slice(0, 10).concat(german.slice(15));
    assert.deepEqual(check(withoutFirst), ['README.de.md:11: warning: behind README.md: missing code block, README.md:11']);
    assert.deepEqual(check(change(german, ' · <a href="README.ja.md">日本語</a>', '')), ['README.de.md:1: warning: behind README.md: missing link to README.ja.md in the language switcher']);
  });

  test('behind: the English file gains a link, a code block and a section that no translation has yet', () => {
    const newer = [...english.slice(0, 5), 'New: the [API](docs/api.md#bounds).', ...english.slice(5, 9), '```bash', 'npm test', '```', ...english.slice(9), '## Privacy', 'See [the policy](PRIVACY.md).', ''];
    const root = repo({ ...files(), 'README.md': newer.join('\n') });
    assert.deepEqual(messages(checkTranslations(root)).filter((m) => m.startsWith('README.de.md')), [
      'README.de.md:4: warning: behind README.md: missing link to docs/api.md#bounds, README.md:6',
      'README.de.md:7: warning: behind README.md: missing code block, README.md:11',
      'README.de.md:10: warning: behind README.md: missing section "Privacy", README.md:25',
    ]);
    assert.ok(checkTranslations(root).every((f) => f.warning));
  });

  test('links in another order within a section are not a difference', () => {
    const reordered = change(german, 'Siehe die [Releases](https://example.org/releases) und den [Schnellstart](#schnellstart).', 'Den [Schnellstart](#schnellstart) und die [Releases](https://example.org/releases) ansehen.');
    assert.deepEqual(check(reordered), []);
  });

  test('a link that the English file has in another section is a warning', () => {
    const moved = change(change(german, 'Siehe die [Releases](https://example.org/releases) und', 'Siehe'), '### Laden', '### Laden [Releases](https://example.org/releases)');
    assert.deepEqual(check(moved), ['README.de.md:4: warning: behind README.md: missing link to https://example.org/releases, README.md:5', 'README.de.md:10: warning: behind README.md: link to https://example.org/releases is not, or not that often, in section "Load", README.md:10']);
  });

  // What the translation has and the English file does not: a failure.

  test('wrong: a heading the English file does not have, or at another level', () => {
    const extra = [...german.slice(0, -1), '## Hinweis', ''];
    assert.deepEqual(check(extra), ['README.de.md:20: heading "Hinweis" (level 2) has no counterpart in README.md']);
    assert.deepEqual(check(change(german, '### Laden', '## Laden')), ['README.de.md:10: heading "Laden" (level 2) has no counterpart in README.md', 'README.de.md:10: warning: behind README.md: missing section "Load", README.md:10']);
  });

  test('wrong: changed code, in a shell block, a script block and a listing', () => {
    assert.deepEqual(check(change(german, 'npm install project ', 'npm install projekt ')), ['README.de.md:7: code block differs from README.md:7 at its code line 1: "npm install projekt" instead of "npm install project"']);
    assert.deepEqual(check(change(german, "loadAvatar('a')", "ladeAvatar('a')")), [`README.de.md:11: code block differs from README.md:11 at its code line 1: "const avatar = await ladeAvatar('a');" instead of "const avatar = await loadAvatar('a');"`]);
    assert.deepEqual(check(change(german, 'out/b.json ', 'out/c.json ')), ['README.de.md:16: code block differs from README.md:15 at its code line 2: "out/c.json" instead of "out/b.json"']);
  });

  test('wrong: a code block in another language, a code block the English section does not have', () => {
    assert.deepEqual(check(change(german, '```bash', '```sh')), ['README.de.md:7: code block is "sh"; README.md:7 is "bash"']);
    const extra = [...german.slice(0, 9), '```bash', 'rm -rf /', '```', ...german.slice(9)];
    assert.deepEqual(check(extra), ['README.de.md:10: code block is not in section "Quick start" of README.md']);
  });

  test('wrong: an image or a link target that the English file does not have', () => {
    assert.deepEqual(check(change(german, 'docs/hero.webp', 'docs/held.webp')), ['README.de.md:3: image to docs/held.webp is not in README.md', 'README.de.md:2: warning: behind README.md: missing image to docs/hero.webp, README.md:3']);
    assert.deepEqual(check(change(german, 'https://example.org/releases', 'https://example.org/de/releases')), ['README.de.md:5: link to https://example.org/de/releases is not in README.md', 'README.de.md:4: warning: behind README.md: missing link to https://example.org/releases, README.md:5']);
  });

  test('wrong: an anchor to a section the English file does not link there', () => {
    assert.deepEqual(check(change(german, '(#schnellstart)', '(#projekt)')), ['README.de.md:5: link to #projekt (README.md: #project) is not in README.md', 'README.de.md:4: warning: behind README.md: missing link to #quick-start, README.md:5']);
    // an anchor that matches no heading is the link check's finding
    assert.deepEqual(check(german, change(japanese, '(#クイックスタート)', '(#クイック)')), ['README.ja.md:4: warning: behind README.md: missing link to #quick-start, README.md:5']);
  });

  test('wrong: the English file does not list a translation in its switcher', () => {
    const root = repo({ ...files(), 'README.fr.md': german.join('\n') });
    assert.deepEqual(
      messages(checkTranslations(root)).filter((m) => m.startsWith('README.md')),
      ['README.md:1: no link to README.fr.md (the language switcher lists every translation)'],
    );
  });

  test('the command line: lag passes with warnings in the output and the summary; --strict fails', async () => {
    const root = repo({ ...files(change(german, ' und den [Schnellstart](#schnellstart)', '')), 'docs/hero.webp': 'x' });
    const summary = path.join(repo({}), 'summary.md');
    const lax = await run(['--root', root, '--summary', summary]);
    assert.equal(lax.code, 0, lax.err);
    assert.ok(lax.out.includes('README.de.md:4: warning: behind README.md: missing link to #quick-start, README.md:5'));
    assert.match(lax.out, /1 warning\(s\): 1 translated README\(s\) behind README\.md/);
    const text = readFileSync(summary, 'utf8');
    assert.match(text, /^### Docs check: passed/);
    assert.ok(text.includes('- `README.de.md` is `behind README.md: missing link to #quick-start, README.md:5`'));
    const strict = await run(['--root', root, '--strict']);
    assert.equal(strict.code, 1);
    assert.ok(strict.err.includes('README.de.md:4: behind README.md: missing link to #quick-start, README.md:5'));
    // a real difference fails without --strict, and is in the summary
    const wrong = repo({ ...files(change(german, 'npm install project ', 'npm install projekt ')), 'docs/hero.webp': 'x' });
    const result = await run(['--root', wrong, '--summary', summary]);
    assert.equal(result.code, 1);
    assert.match(readFileSync(summary, 'utf8'), /### Docs check: 1 problem\(s\)\n\n- `README\.de\.md:7` `code block differs/);
  });

  test('an allowed difference needs its file and a reason', () => {
    const root = repo(files(change(german, 'https://example.org/releases', 'https://example.org/de/releases')));
    const config = { ...DEFAULT_CONFIG, translationAllow: [{ file: 'README.de.md', message: 'https://example.org/de/releases is not in README.md', reason: 'the German mirror' }] };
    assert.deepEqual(
      messages(checkTranslations(root, config)).filter((m) => !m.includes('warning:')),
      [],
    );
    writeFileSync(path.join(root, 'bad.json'), JSON.stringify({ translationAllow: [{ file: 'README.de.md', message: 'x' }] }));
    assert.throws(() => loadConfig(root, path.join(root, 'bad.json')), /needs a "reason"/);
    writeFileSync(path.join(root, 'typo.json'), JSON.stringify({ wikiDir: [] }));
    assert.throws(() => loadConfig(root, path.join(root, 'typo.json')), /unknown key "wikiDir"/);
  });

  test('comments are taken out by language, strings and URLs are not', () => {
    assert.deepEqual(codeWithoutComments('bash', 'npm ci  # install\n# only a comment\ncurl https://example.org/#top\n'), ['npm ci', 'curl https://example.org/#top']);
    assert.deepEqual(codeWithoutComments('ts', "/* a\n block */\nconst url = 'https://example.org'; // why\n"), ["const url = 'https://example.org';"]);
    assert.deepEqual(codeWithoutComments('html', '<!-- note -->\n<script type="module">\n  go(); // now\n</script>\n'), ['<script type="module">', 'go();', '</script>']);
  });

  test('no HTML comment is left where taking one out closes another', () => {
    assert.deepEqual(codeWithoutComments('html', '<p>a</p>\n<!-<!-- one -->- two -->\n<p>b</p>\n'), ['<p>a</p>', '<p>b</p>']);
    assert.deepEqual(codeWithoutComments('html', '<!--a--><!--b-->x<!---->y\n<!-- open\n'), ['xy', '<!-- open']);
    assert.deepEqual(codeWithoutComments('html', `${'<!-'.repeat(200)}<!-- x -->${'- y -->'.repeat(200)}z\n`), ['z']);
  });
});

describe('external links', () => {
  let server;
  let base;
  const hits = new Map();
  /** The refs the stub of the repository "o/r" lists; null: it answers 500. */
  let refs = [];
  before(async () => {
    server = createServer((req, res) => {
      const n = (hits.get(req.url) ?? 0) + 1;
      hits.set(req.url, n);
      if (req.url === '/o/r.git/info/refs?service=git-upload-pack') {
        if (refs === null) res.writeHead(500).end();
        else res.writeHead(200, { 'content-type': 'application/x-git-upload-pack-advertisement' }).end(`001e# service=git-upload-pack\n0000${refs.map((ref) => `003d${'0'.repeat(40)} ${ref}\n`).join('')}0000`);
      } else if (req.url === '/ok' || req.url === '/o/r/compare/v1.2.1...v1.2.2') res.writeHead(200).end('ok');
      else if (req.url === '/moved') res.writeHead(301, { location: '/ok' }).end();
      else if (req.url === '/flaky') res.writeHead(n < 2 ? 503 : 200).end();
      else if (req.url === '/down') res.writeHead(500).end();
      else if (req.url === '/slow') setTimeout(() => res.writeHead(200).end(), 2000);
      else res.writeHead(404).end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
  });
  const options = { retryDelayMs: 1, timeoutMs: 500 };

  test('collects each URL once, with every place that uses it', () => {
    const root = repo({ 'README.md': '[a](https://example.org/a) [b](docs/b.md)\n<https://example.org/a>\n', 'docs/b.md': '[a](https://example.org/a?x=1&amp;y=2)\n' });
    const byUrl = collectExternalLinks(root, ['README.md', 'docs/b.md']);
    assert.deepEqual(
      [...byUrl],
      [
        [
          'https://example.org/a',
          [
            { file: 'README.md', line: 1 },
            { file: 'README.md', line: 2 },
          ],
        ],
        ['https://example.org/a?x=1&y=2', [{ file: 'docs/b.md', line: 1 }]],
      ],
    );
  });

  test('200 and redirects pass; 404, 500 and a timeout fail; a 503 is asked again', async () => {
    hits.clear();
    const place = [{ file: 'README.md', line: 3 }];
    const byUrl = new Map(['/ok', '/moved', '/flaky', '/down', '/gone', '/slow'].map((p) => [`${base}${p}`, place]));
    const failures = await checkExternalLinks(byUrl, DEFAULT_CONFIG, options);
    assert.deepEqual(
      failures.map((f) => [f.url.slice(base.length), f.status]),
      [
        ['/down', 'HTTP 500'],
        ['/gone', 'HTTP 404'],
        ['/slow', 'no answer in 0.5 s'],
      ],
    );
    assert.equal(hits.get('/flaky'), 2);
    assert.equal(hits.get('/gone'), 1, 'a 404 is not asked again');
    assert.equal(hits.get('/down'), 3);
    const report = externalReport(failures, 6);
    assert.match(report, /^3 of 6 external links/);
    assert.ok(report.includes(`| \`${base}/gone\` | \`HTTP 404\` | \`README.md:3\` |`));
  });

  test('a skipped link is not requested, and a host that does not exist fails', async () => {
    hits.clear();
    const place = [{ file: 'a.md', line: 1 }];
    const config = { ...DEFAULT_CONFIG, externalSkip: [{ prefix: `${base}/gone`, reason: 'refuses robots' }] };
    const log = [];
    const failures = await checkExternalLinks(
      new Map([
        [`${base}/gone`, place],
        ['http://127.0.0.1:1/closed', place],
      ]),
      config,
      { ...options, retries: 0, log: (l) => log.push(l) },
    );
    assert.equal(hits.get('/gone'), undefined);
    assert.ok(log.includes(`skip  ${base}/gone  (refuses robots)`));
    assert.equal(failures.length, 1);
    assert.match(failures[0].status, /^request failed/);
  });

  test('a target with white space is not requested and fails', async () => {
    hits.clear();
    const root = repo({ 'README.md': `<a href="${base}/ok @someone">x</a> [y](<${base}/ok two>)\n` });
    const byUrl = collectExternalLinks(root, ['README.md']);
    const failures = await checkExternalLinks(byUrl, DEFAULT_CONFIG, options);
    assert.deepEqual(
      failures.map((f) => f.status),
      ['not a URL: it has white space', 'not a URL: it has white space'],
    );
    assert.equal(hits.size, 0);
  });

  test('the report quotes every URL as code: no mention, image, link or table cell can come from a target', () => {
    const places = [{ file: 'a`b.md', line: 1 }];
    const report = externalReport(
      [
        { url: 'https://example.org/@octocat', status: 'HTTP 404', places },
        { url: 'https://example.org/`@octocat`![x](https://example.org/x.png)', status: 'HTTP 404', places },
        { url: 'https://example.org/a|b ``` @team/all\u2028[c](d)', status: 'not a URL: it has white space', places },
      ],
      3,
    );
    // the rows after the two header lines of the table
    const rows = report.split('\n').filter((l) => l.startsWith('| `'));
    assert.deepEqual(rows, [
      '| `https://example.org/@octocat` | `HTTP 404` | `` a`b.md:1 `` |',
      '| `` https://example.org/`@octocat`![x](https://example.org/x.png) `` | `HTTP 404` | `` a`b.md:1 `` |',
      '| ```` https://example.org/a\\|b ``` @team/all [c](d) ```` | `not a URL: it has white space` | `` a`b.md:1 `` |',
    ]);
    // every "@" and "![" of a row is inside a code span
    for (const row of rows) assert.equal(row.replace(/(`+) ?.*? ?\1/g, '').includes('@'), false, row);
    assert.equal(codeSpan('plain'), '`plain`');
    assert.equal(codeSpan('line\nbreak'), '`line break`');
  });

  test('"|" is escaped in a table cell only, and a backslash is left as written', () => {
    // GitHub takes "\|" out of a cell before it reads the code span, and
    // nothing else: a doubled backslash would be shown doubled.
    assert.equal(codeCell('a|b'), '`a\\|b`');
    assert.equal(codeCell('C:\\dir\\file'), '`C:\\dir\\file`');
    assert.equal(codeCell('a\\|b'), '`a\\\\|b`');
    assert.equal(codeCell('a`|`b'), '`` a`\\|`b ``');
    assert.equal(codeSpan('a|b'), '`a|b`');
    const text = docsSummary([{ file: 'a|b.md', line: 3, message: 'no file x|y' }], [], [{ file: 'README.de.md', message: 'behind | by one' }]);
    assert.ok(text.includes('- `a|b.md:3` `no file x|y`'), text);
    assert.ok(text.includes('- `README.de.md` is `behind | by one`'), text);
  });

  test('which links name the tag of a version of the repository', () => {
    const of = { github: 'https://github.com', slug: 'o/r', tag: 'v1.2.3' };
    for (const url of ['https://github.com/o/r/compare/v1.2.2...v1.2.3', 'https://github.com/o/r/compare/v1.2.3...HEAD', 'https://github.com/O/R/compare/v1.2.2..v1.2.3', 'https://github.com/o/r/releases/tag/v1.2.3', 'https://github.com/o/r/releases/download/v1.2.3/a.zip', 'https://github.com/o/r/tree/v1.2.3', 'https://github.com/o/r/tree/v1.2.3/docs', 'https://github.com/o/r/blob/v1.2.3/README.md#top', 'https://github.com/o/r/archive/refs/tags/v1.2.3.zip']) {
      assert.equal(namesTag(url, of), true, url);
    }
    for (const url of ['https://github.com/o/r/compare/v1.2.2...v1.2.30', 'https://github.com/o/r/compare/v1.2.1...v1.2.2', 'https://github.com/o/other/releases/tag/v1.2.3', 'https://github.com/o/r/releases', 'https://github.com/o/r/issues/v1.2.3', 'https://github.com/o/r/blob/main/v1.2.3', 'https://example.org/o/r/releases/tag/v1.2.3', 'https://github.com.example.org/o/r/releases/tag/v1.2.3', 'https://github.com/o/r/releases/tag/v1.2.3 x', 'not a url']) {
      assert.equal(namesTag(url, of), false, url);
    }
  });

  describe('links to the tag of the version in package.json', () => {
    const pending = () => [`${base}/o/r/compare/v1.2.2...v1.2.3`, `${base}/o/r/releases/tag/v1.2.3`];
    const files = (extra = '') => ({
      'package.json': JSON.stringify({ version: '1.2.3', workspaces: ['lib'] }),
      'lib/package.json': JSON.stringify({ repository: { type: 'git', url: 'git+https://github.com/o/r.git' } }),
      'CHANGELOG.md': `# C\n\n[1.2.3]: ${pending()[0]}\n[1.2.2]: ${base}/o/r/compare/v1.2.1...v1.2.2\n[r](${pending()[1]})\n${extra}`,
    });
    const refsPath = '/o/r.git/info/refs?service=git-upload-pack';

    test('are skipped while the tag does not exist: one request for the tags, none for the links', async () => {
      hits.clear();
      refs = ['refs/heads/main', 'refs/tags/v1.2.2', 'refs/tags/v1.2.30', 'refs/tags/v1.2.3-rc.1'];
      const result = await run(['--root', repo(files()), '--external', '--github', base]);
      assert.equal(result.code, 0, result.err);
      for (const url of pending()) assert.ok(result.out.includes(`skip  ${url}  (skipped: not tagged yet)`), result.out);
      assert.ok(result.out.includes('External links: 1 checked in 1 Markdown files, all answer.'), result.out);
      assert.deepEqual([...hits].sort(), [
        [refsPath, 1],
        ['/o/r/compare/v1.2.1...v1.2.2', 1],
      ]);
    });

    test('are checked once the tag exists', async () => {
      hits.clear();
      refs = ['refs/tags/v1.2.2', 'refs/tags/v1.2.3', 'refs/tags/v1.2.3^{}'];
      const result = await run(['--root', repo(files()), '--external', '--github', base]);
      assert.equal(result.code, 1);
      assert.ok(result.err.includes(`CHANGELOG.md:3: ${pending()[0]}: HTTP 404`), result.err);
      assert.ok(result.err.includes('External links: 2 of 3 did not answer.'), result.err);
      assert.equal(result.out.includes('not tagged yet'), false);
    });

    test('are checked when the tags cannot be read', async () => {
      hits.clear();
      refs = null;
      const result = await run(['--root', repo(files()), '--external', '--github', base]);
      assert.equal(result.code, 1);
      assert.ok(result.err.includes('External links: 2 of 3 did not answer.'), result.err);
      refs = [];
    });

    test('a link to that tag in another repository, or to another missing tag, is not skipped', async () => {
      hits.clear();
      refs = [];
      const result = await run(['--root', repo(files(`[x](${base}/o/x/releases/tag/v1.2.3)\n[y](${base}/o/r/releases/tag/v9.9.9)\n`)), '--external', '--github', base]);
      assert.equal(result.code, 1);
      assert.ok(result.err.includes(`CHANGELOG.md:6: ${base}/o/x/releases/tag/v1.2.3: HTTP 404`), result.err);
      assert.ok(result.err.includes(`CHANGELOG.md:7: ${base}/o/r/releases/tag/v9.9.9: HTTP 404`), result.err);
      assert.ok(result.err.includes('External links: 2 of 3 did not answer.'), result.err);
    });

    test('no request for the tags when no link names the version, or the repository is not known', async () => {
      hits.clear();
      const none = await run(['--root', repo({ ...files(), 'CHANGELOG.md': `[ok](${base}/ok)\n` }), '--external', '--github', base]);
      assert.equal(none.code, 0);
      assert.equal(hits.has(refsPath), false);
      const unknown = await run(['--root', repo({ ...files(), 'lib/package.json': '{}' }), '--external', '--github', base]);
      assert.equal(unknown.code, 1);
      assert.equal(hits.has(refsPath), false);
    });
  });

  test('the command line: exit 1, file and line, and a report for the issue', async () => {
    const root = repo({ 'README.md': `# T\n\n[ok](${base}/ok)\n[gone](${base}/gone)\n` });
    const report = path.join(repo({}), 'report.md');
    const result = await run(['--root', root, '--external', '--report', report]);
    assert.equal(result.code, 1);
    assert.ok(result.err.includes(`README.md:4: ${base}/gone: HTTP 404`));
    assert.ok(readFileSync(report, 'utf8').includes('`README.md:4`'));
    writeFileSync(path.join(root, 'README.md'), `# T\n\n[ok](${base}/ok)\n`);
    assert.equal((await run(['--root', root, '--external'])).code, 0);
  });
});

describe('the command line', () => {
  test('exit 0 on a clean repository, 1 with "file:line: message" on a broken one, 2 on a wrong option', async () => {
    const root = repo({ 'README.md': '# T\n\n[a](docs/a.md)\n', 'docs/a.md': '# A\n' });
    const clean = await run(['--root', root]);
    assert.equal(clean.code, 0);
    assert.match(clean.out, /2 Markdown files/);
    rmSync(path.join(root, 'docs/a.md'));
    const broken = await run(['--root', root]);
    assert.equal(broken.code, 1);
    assert.match(broken.err, /^README\.md:3: link "docs\/a\.md": no file docs\/a\.md$/m);
    assert.equal((await run(['--nope'])).code, 2);
    assert.equal((await run(['--root'])).code, 2);
  });

  test('this repository passes', async () => {
    const result = await run(['--root', REPO]);
    assert.equal(result.code, 0, result.err);
  });

  test('on this repository: a translation that loses a section is behind, one with changed code or a dead link fails', () => {
    const files = Object.fromEntries(listMarkdownFiles(REPO).map((f) => [f, readFileSync(path.join(REPO, f), 'utf8')]));
    const config = loadConfig(REPO);
    const translations = Object.keys(files).filter((f) => /^README\..+\.md$/.test(f));
    assert.ok(translations.length > 0);
    const before = new Set(checkTranslations(repo(files), config).map((f) => `${f.file}: ${f.message}`));
    for (const name of translations) {
      const lines = files[name].split('\n');
      const doc = parseMarkdown(files[name]);
      // drop the section under the last heading but one
      const from = doc.headings.at(-2).line - 1;
      const to = doc.headings.at(-1).line - 1;
      // (the translations may already be behind README.md: only what the change adds counts)
      const added = (found) => found.filter((f) => !before.has(`${f.file}: ${f.message}`));
      const behind = added(checkTranslations(repo({ ...files, [name]: [...lines.slice(0, from), ...lines.slice(to)].join('\n') }), config));
      assert.ok(behind.length > 0 && behind.every((f) => f.warning && f.file === name), JSON.stringify(behind));
      assert.match(behind[0].message, /^behind README\.md: missing section "Privacy", README\.md:\d+$/);
      // change a line of code
      const changed = added(checkTranslations(repo({ ...files, [name]: files[name].replace('npm run build:lib ', 'npm run build-lib ') }), config)).filter((f) => !f.warning);
      assert.equal(changed.length, 1, name);
      assert.match(changed[0].message, /^code block differs from README\.md:\d+ at its code line 2: "npm run build-lib" instead of "npm run build:lib"$/);
    }
    const root = repo({ ...files, 'CONTRIBUTING.md': files['CONTRIBUTING.md'].replace('](docs/api.md)', '](docs/api-reference.md)') });
    assert.ok(messages(checkLocalLinks(root, ['CONTRIBUTING.md'], config)).some((m) => /^CONTRIBUTING\.md:\d+: link "docs\/api-reference\.md": no file docs\/api-reference\.md$/.test(m)));
  });
});
