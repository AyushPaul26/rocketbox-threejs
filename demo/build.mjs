// The demo's production build, strict: `npm run demo:build`.
//
//   node demo/build.mjs [--base <path>]
//
// Builds the demo into dist/ like `vite build demo`, and exits 1 when Vite
// printed a warning as well as when the build fails. Vite stops on a module it
// cannot find and on a named import the module does not export, but only
// warns (exit 0) about a member of a namespace import that is not there
// (`THREE.Gone` after `import * as THREE`: "will always be undefined") and
// about a file a stylesheet points at that it cannot find. Both break the
// page, so here a warning fails the build.

import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { build, createLogger } from 'vite';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Runs `vite build` with the given inline config and collects the warnings it
 * logs (plain text, in order). Rejects when the build itself fails.
 */
export async function strictBuild(inline = {}) {
  const logger = createLogger(inline.logLevel ?? 'info');
  const warnings = [];
  const note = (message) => warnings.push(stripVTControlCharacters(String(message)).trim());
  const { warn, warnOnce } = logger;
  logger.warn = (message, options) => {
    note(message);
    warn(message, options);
  };
  logger.warnOnce = (message, options) => {
    if (!warnings.includes(stripVTControlCharacters(String(message)).trim())) note(message);
    warnOnce(message, options);
  };
  await build({ ...inline, customLogger: logger });
  return { warnings };
}

/** `--base <path>` (as `vite build --base`), nothing else. */
export function parseArgs(argv) {
  const args = { base: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base' && argv[i + 1] !== undefined) args.base = argv[++i];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

async function main() {
  const { base } = parseArgs(process.argv.slice(2));
  const { warnings } = await strictBuild({
    root: HERE,
    configFile: join(HERE, 'vite.config.js'),
    ...(base === null ? {} : { base }),
  });
  if (warnings.length) {
    console.error(`\nThe demo built with ${warnings.length} warning${warnings.length === 1 ? '' : 's'}; a warning fails this build:`);
    for (const w of warnings) console.error(`\n${w}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
