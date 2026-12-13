// Where Blender is, and whether it starts: shared by build.mjs and
// build-anims.mjs.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const INSTALL_PATHS = [
  '/Applications/Blender.app/Contents/MacOS/Blender',
  '/usr/bin/blender',
  '/usr/local/bin/blender',
  '/snap/bin/blender',
];

/**
 * The Blender executable: $BLENDER as given when it is set (a path, or a
 * command on PATH), else the first usual install path that exists. A wrong
 * $BLENDER is not replaced by another install: `probeBlender` reports it.
 */
export function findBlender(env = process.env, exists = existsSync) {
  if (env.BLENDER) return env.BLENDER;
  const found = INSTALL_PATHS.find((p) => exists(p));
  if (!found) throw new Error(`Blender not found (looked in ${INSTALL_PATHS.join(', ')}): set BLENDER to its executable`);
  return found;
}

const PROBE_TIMEOUT_MS = 30_000;

/**
 * Runs `<blender> --version`; resolves to its first line, throws when it does
 * not start, fails, or has not answered after `timeoutMs` (30 s).
 */
export function probeBlender(blender, timeoutMs = PROBE_TIMEOUT_MS) {
  return new Promise((done, fail) => {
    const no = (why) => fail(new Error(`could not start Blender (${blender}): ${why}. Set BLENDER to its executable`));
    const child = spawn(blender, ['--version'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (c) => (output += c));
    child.stderr.on('data', (c) => (output += c));
    child.on('error', (err) => {
      clearTimeout(timer);
      no(err.message);
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      if (timedOut) no(`--version gave no answer in ${timeoutMs / 1000} s`);
      else if (status !== 0) no(`--version exited with ${status ?? signal}`);
      else done(output.split('\n').find((l) => l.trim())?.trim() ?? '');
    });
  });
}
