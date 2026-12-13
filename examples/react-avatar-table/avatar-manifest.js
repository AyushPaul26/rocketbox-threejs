// What the dev server answers under ./avatars/ with: the avatar list
// (index.json), found in the repository's out/ folder, and the files next to
// it. No dependencies: vite.config.js and the test (avatar-manifest.test.mjs)
// both import it.

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

/**
 * Where the list is looked for under out/, in this order:
 * - index.json: release zips unzipped into out/ (every zip carries it);
 * - release/index.json: the packager's output folder (`npm run package`);
 * - report.json: a pipeline build (`npm run build`), slimmed to the same shape.
 */
export const MANIFEST_PLACES = ['index.json', 'release/index.json', 'report.json'];

const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** The pipeline's report.json in the shape of the release manifest. */
function fromReport(report) {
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
  return { avatars };
}

/**
 * The avatar list for the folder `out`:
 * - `{ status: 'ok', place, json }`: the first of MANIFEST_PLACES that exists,
 *   as JSON text. Each avatar keeps only the levels whose .glb is in `out` or
 *   in one of `alsoIn` (public/avatars/), so the page offers what it can load:
 *   a release's index.json lists every level, whichever zips were unzipped.
 * - `{ status: 'missing' }`: none of the three files is there.
 * - `{ status: 'unreadable', place, reason }`: the first one there is not the
 *   JSON expected (cut short, or another file by that name).
 */
export function avatarManifest(out, alsoIn = []) {
  const place = MANIFEST_PLACES.find((name) => isFile(join(out, name)));
  if (!place) return { status: 'missing' };
  let manifest;
  try {
    const parsed = JSON.parse(readFileSync(join(out, place), 'utf8'));
    manifest = place === 'report.json' ? fromReport(parsed) : parsed;
    if (!Array.isArray(manifest?.avatars)) throw new Error('it has no "avatars" list');
  } catch (err) {
    return { status: 'unreadable', place, reason: err instanceof Error ? err.message : String(err) };
  }
  const onDisk = (file) => typeof file === 'string' && [out, ...alsoIn].some((dir) => isFile(join(dir, file)));
  const avatars = manifest.avatars.map((a) => ({
    ...a,
    levels: Object.fromEntries(Object.entries(a.levels ?? {}).filter(([lod, l]) => onDisk(l?.file ?? `${a.id}.${lod}.glb`))),
  }));
  return { status: 'ok', place, json: JSON.stringify({ ...manifest, avatars }) };
}

const TYPES = { '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.json': 'application/json' };

/**
 * The handler for the dev server: ./avatars/ is the folder `out`. Files in
 * `publicAvatars` (public/avatars/) win and are left to Vite. Anything else
 * under /avatars/ that is not there answers 404 in plain text, never next():
 * Vite answers a missing file with index.html and a 200, which a loader then
 * fails to parse.
 */
export function serveAvatars(out, publicAvatars) {
  const plain = (res, status, text) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(`${text}\n`);
  };
  return (req, res, next) => {
    let path;
    try {
      path = decodeURIComponent((req.url ?? '').split('?')[0]);
    } catch {
      return next();
    }
    if (!path.startsWith('/avatars/')) return next();
    const name = path.slice('/avatars/'.length);
    const mine = resolve(publicAvatars, name);
    if (mine.startsWith(publicAvatars + sep) && isFile(mine)) return next();

    if (name === 'index.json') {
      const list = avatarManifest(out, [publicAvatars]);
      if (list.status === 'missing') {
        return plain(res, 404, `No avatar list: none of ${MANIFEST_PLACES.map((place) => `out/${place}`).join(', ')} exists in ${resolve(out, '..')}.`);
      }
      if (list.status === 'unreadable') return plain(res, 500, `out/${list.place} cannot be read: ${list.reason}`);
      res.setHeader('Content-Type', TYPES['.json']);
      return res.end(list.json);
    }
    // The posed thumbnails (out/thumbs-posed/) win over the build's upstream previews.
    const posed = /^thumbs\/[A-Za-z0-9_]+\.webp$/.test(name) ? resolve(out, name.replace('thumbs/', 'thumbs-posed/')) : null;
    const file = posed && isFile(posed) ? posed : resolve(out, name);
    const type = TYPES[file.slice(file.lastIndexOf('.'))];
    if (!type || !file.startsWith(out + sep) || !isFile(file)) return plain(res, 404, `No ${name} in out/ or public/avatars/.`);
    res.setHeader('Content-Type', type);
    createReadStream(file).pipe(res);
  };
}
