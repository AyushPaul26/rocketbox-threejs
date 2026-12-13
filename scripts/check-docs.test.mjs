// Tests of scripts/check-docs.mjs: node --test 'scripts/*.test.mjs'

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, checkExternalLinks, checkLocalLinks, checkTranslations, codeWithoutComments, collectExternalLinks, externalReport, headingText, listMarkdownFiles, loadConfig, main, parseMarkdown, slugify } from './check-docs.mjs';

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

const messages = (findings) => findings.map((f) => `${f.file}:${f.line}: ${f.message}`);

/** Runs the command line and collects what it prints. */
async function run(args) {
  let out = '';
  let err = '';
  const code = await main(args, { stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } });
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
  const check = (de, ja) => messages(checkTranslations(repo(files(de, ja))));

  test('translated text, comments and anchors are not differences', () => {
    assert.deepEqual(check(), []);
  });

  test('a missing section', () => {
    const without = german.slice(0, 9).concat(german.slice(10));
    assert.deepEqual(check(without).slice(0, 1), ['README.de.md:6: 3 headings, README.md has 4: the first section without a counterpart seems to be README.md:10 "Load"']);
  });

  test('a heading at another level', () => {
    assert.deepEqual(check(change(german, '### Laden', '## Laden')), ['README.de.md:10: heading 4 "Laden" is level 2; README.md:10 "Load" is level 3']);
  });

  test('an extra heading', () => {
    const extra = [...german.slice(0, -1), '## Hinweis', ''];
    assert.deepEqual(check(extra), ['README.de.md:20: 5 headings, README.md has 4: the first section without a counterpart seems to be "Hinweis"']);
  });

  test('changed code, in a shell block, a script block and a listing', () => {
    assert.deepEqual(check(change(german, 'npm install project ', 'npm install projekt ')), ['README.de.md:7: code block 1 differs from README.md:7 at its code line 1: "npm install projekt" instead of "npm install project"']);
    assert.deepEqual(check(change(german, "loadAvatar('a')", "ladeAvatar('a')")), [`README.de.md:11: code block 2 differs from README.md:11 at its code line 1: "const avatar = await ladeAvatar('a');" instead of "const avatar = await loadAvatar('a');"`]);
    assert.deepEqual(check(change(german, 'out/b.json ', 'out/c.json ')), ['README.de.md:16: code block 3 differs from README.md:15 at its code line 2: "out/c.json" instead of "out/b.json"']);
  });

  test('a code block in another language, a missing code block', () => {
    assert.deepEqual(check(change(german, '```bash', '```sh')), ['README.de.md:7: code block 1 is "sh"; README.md:7 is "bash"']);
    const without = german.slice(0, 15).concat(german.slice(19));
    assert.deepEqual(check(without), ['README.de.md:11: 2 code blocks, README.md has 3: the first one missing is README.md:15']);
  });

  test('another image, another link target, a missing link', () => {
    assert.deepEqual(check(change(german, 'docs/hero.webp', 'docs/held.webp')), ['README.de.md:3: image 1 points at docs/held.webp; README.md:3 points at docs/hero.webp']);
    assert.deepEqual(check(change(german, 'https://example.org/releases', 'https://example.org/de/releases')), ['README.de.md:5: link 1 points at https://example.org/de/releases; README.md:5 points at https://example.org/releases']);
    assert.deepEqual(check(change(german, ' und den [Schnellstart](#schnellstart)', '')), ['README.de.md:5: 1 links, README.md has 2: the first one missing is README.md:5 #quick-start (heading 3)']);
  });

  test('an anchor that points at another section than the English one', () => {
    assert.deepEqual(check(change(german, '(#schnellstart)', '(#herunterladen)')), ['README.de.md:5: link 2 points at #herunterladen (heading 2); README.md:5 points at #quick-start (heading 3)']);
    assert.deepEqual(check(german, change(japanese, '(#クイックスタート)', '(#クイック)')), ['README.ja.md:5: link 2 points at #クイック; README.md:5 points at #quick-start (heading 3)']);
  });

  test('the language switcher must list every other README', () => {
    assert.deepEqual(check(change(german, ' · <a href="README.ja.md">日本語</a>', '')), ['README.de.md:1: no link to README.ja.md (the language switcher lists every other README)']);
    const root = repo({ ...files(), 'README.fr.md': german.join('\n') });
    assert.deepEqual(
      messages(checkTranslations(root)).filter((m) => m.startsWith('README.md')),
      ['README.md:1: no link to README.fr.md (the language switcher lists every translation)'],
    );
  });

  test('an allowed difference needs its file and a reason', () => {
    const root = repo(files(change(german, 'https://example.org/releases', 'https://example.org/de/releases')));
    const config = { ...DEFAULT_CONFIG, translationAllow: [{ file: 'README.de.md', message: 'points at https://example.org/de/releases', reason: 'the German mirror' }] };
    assert.deepEqual(messages(checkTranslations(root, config)), []);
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
});

describe('external links', () => {
  let server;
  let base;
  const hits = new Map();
  before(async () => {
    server = createServer((req, res) => {
      const n = (hits.get(req.url) ?? 0) + 1;
      hits.set(req.url, n);
      if (req.url === '/ok') res.writeHead(200).end('ok');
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
    assert.ok(report.includes(`| ${base}/gone | HTTP 404 | \`README.md:3\` |`));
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

  test('this repository fails when a translation loses a section or a link breaks', async () => {
    const files = Object.fromEntries(listMarkdownFiles(REPO).map((f) => [f, readFileSync(path.join(REPO, f), 'utf8')]));
    const config = readFileSync(path.join(REPO, 'scripts/check-docs.config.json'), 'utf8');
    const english = parseMarkdown(files['README.md']);
    const translations = Object.keys(files).filter((f) => /^README\..+\.md$/.test(f));
    assert.ok(translations.length > 0);
    for (const name of translations) {
      const lines = files[name].split('\n');
      const doc = parseMarkdown(files[name]);
      // drop the section under the last heading but one
      const from = doc.headings.at(-2).line - 1;
      const to = doc.headings.at(-1).line - 1;
      const root = repo({ ...files, [name]: [...lines.slice(0, from), ...lines.slice(to)].join('\n'), 'scripts/check-docs.config.json': config });
      const result = await run(['--root', root]);
      assert.equal(result.code, 1, name);
      assert.ok(result.err.includes(`${name}:`) && result.err.includes(`headings, README.md has ${english.headings.length}`), result.err);
    }
    const root = repo({ ...files, 'CONTRIBUTING.md': files['CONTRIBUTING.md'].replace('](docs/api.md)', '](docs/api-reference.md)'), 'scripts/check-docs.config.json': config });
    const result = await run(['--root', root]);
    assert.equal(result.code, 1);
    assert.match(result.err, /^CONTRIBUTING\.md:\d+: link "docs\/api-reference\.md": no file docs\/api-reference\.md$/m);
  });
});
