// The avatar list the dev server answers ./avatars/index.json with, found in
// the repository's out/ folder. No dependencies: vite.config.js and the test
// (avatar-manifest.test.mjs) both import it.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Where the list is looked for under out/, in this order:
 * - index.json: release zips unzipped into out/ (every zip carries it);
 * - release/index.json: the packager's output folder (`npm run package`);
 * - report.json: a pipeline build (`npm run build`), slimmed to the same shape.
 */
export const MANIFEST_PLACES = ['index.json', 'release/index.json', 'report.json'];

/** The manifest as JSON text, or null when `out` holds none of the three files. */
export function avatarManifest(out) {
  for (const place of MANIFEST_PLACES.slice(0, 2)) {
    const file = join(out, place);
    if (existsSync(file)) return readFileSync(file, 'utf8');
  }
  const reportFile = join(out, 'report.json');
  if (!existsSync(reportFile)) return null;
  const report = JSON.parse(readFileSync(reportFile, 'utf8'));
  const avatars = report.avatars.map((a) => ({
    id: a.name,
    gender: a.gender,
    age: a.age,
    profession: a.profession,
    thumbnail: { file: a.thumbnail },
    bones: a.lods.mid?.bones ?? Object.values(a.lods)[0]?.bones,
    levels: Object.fromEntries(
      Object.entries(a.lods).map(([lod, l]) => [
        lod,
        {
          file: l.file,
          bytes: l.bytes,
          gzipBytes: l.gzipBytes,
          triangles: l.triangles,
          morphTargets: l.morphTargets,
          textures: l.textures?.length,
        },
      ]),
    ),
  }));
  return JSON.stringify({ avatars });
}
