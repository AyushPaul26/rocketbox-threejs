// Guards for names and paths that come from data files (avatars.json,
// report.json) or the command line, so a bad entry can never read or write
// outside cache/ or out/.

import { isAbsolute, relative, resolve, sep } from 'node:path';

const ID = /^[\w-]+$/;

/** Throws unless `id` is a plain avatar id: letters, digits, `_` and `-`. */
export function checkId(id, what = 'avatar id') {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error(`invalid ${what}: ${JSON.stringify(id)}`);
  return id;
}

/** `path` resolved, after checking that it stays inside `root`. */
export function inside(root, ...parts) {
  const full = resolve(root, ...parts);
  const rel = relative(root, full);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`path escapes ${root}: ${parts.join('/')}`);
  }
  return full;
}
