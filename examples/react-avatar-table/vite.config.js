import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = import.meta.dirname;
const out = resolve(here, '../../out');

const TYPES = { '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.json': 'application/json' };

/**
 * The avatar list: the release manifest (out/release/index.json, the same
 * index.json every release zip carries) when it exists, else a slim one made
 * from the pipeline's out/report.json.
 */
function manifest() {
  const release = join(out, 'release', 'index.json');
  if (existsSync(release)) return readFileSync(release, 'utf8');
  const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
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

/**
 * In development, ./avatars/ is the repository's out/ folder: index.json,
 * <Name>.mid.glb, thumbs/ and animations/. Files you copied into
 * public/avatars/ win. A build copies nothing: point ?base= or
 * VITE_AVATAR_BASE at wherever the files are served.
 */
function serveOut() {
  return {
    name: 'serve-out',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0]);
        if (!path.startsWith('/avatars/') || existsSync(join(here, 'public', path))) return next();
        const name = path.slice('/avatars/'.length);
        if (name === 'index.json') {
          if (!existsSync(out)) return next();
          res.setHeader('Content-Type', TYPES['.json']);
          return res.end(manifest());
        }
        // The posed thumbnails (out/thumbs-posed/) win over the build's upstream previews.
        const posed = /^thumbs\/[A-Za-z0-9_]+\.webp$/.test(name) ? resolve(out, name.replace('thumbs/', 'thumbs-posed/')) : null;
        const file = posed && existsSync(posed) ? posed : resolve(out, name);
        const type = TYPES[file.slice(file.lastIndexOf('.'))];
        if (!type || !file.startsWith(out + sep) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', type);
        createReadStream(file).pipe(res);
      });
    },
  };
}

// `--mode source` (npm run dev:source, npm run build:source) takes
// rocketbox-threejs from the repository's src/ folder instead of the npm
// package in node_modules: for working on the loader, and for the build of
// the project's site. In any other mode it does nothing.
function loaderSource(mode) {
  if (mode !== 'source') return {};
  const entry = resolve(import.meta.dirname, '../../src/lib/index.ts');
  if (!existsSync(entry)) throw new Error(`--mode source needs the rocketbox-threejs repository around this folder: ${entry} is missing`);
  return { 'rocketbox-threejs': entry };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), serveOut()],
  resolve: {
    alias: loaderSource(mode),
    // In source mode the loader is outside this folder: make it use
    // this project's copy of three.js, never one from the repository root.
    dedupe: ['three'],
  },
  // three.js (~700 kB) and React in one chunk: fine for an example.
  build: { chunkSizeWarningLimit: 1000 },
}));
