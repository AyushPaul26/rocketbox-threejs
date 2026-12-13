import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { MANIFEST_PLACES, avatarManifest } from './avatar-manifest.js';

const here = import.meta.dirname;
const out = resolve(here, '../../out');

const TYPES = { '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.json': 'application/json' };

/**
 * In development, ./avatars/ is the repository's out/ folder: index.json
 * (avatar-manifest.js says which file it is), <Name>.mid.glb, thumbs/ and
 * animations/. Files you copied into public/avatars/ win. A build copies
 * nothing: point ?base= or VITE_AVATAR_BASE at wherever the files are served.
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
          const manifest = avatarManifest(out);
          if (manifest === null) {
            // Not next(): Vite would answer a missing file with index.html and a 200.
            res.statusCode = 404;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            return res.end(`No avatar list. Looked for ${MANIFEST_PLACES.map((place) => join(out, place)).join(', ')}.\n`);
          }
          res.setHeader('Content-Type', TYPES['.json']);
          return res.end(manifest);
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

export default defineConfig({
  base: './',
  plugins: [react(), serveOut()],
  // rocketbox-threejs is linked from ../../src; make it use this project's
  // copy of three.js, never a second one from the repository root.
  resolve: { dedupe: ['three'] },
  // three.js (~700 kB) and React in one chunk: fine for an example.
  build: { chunkSizeWarningLimit: 1000 },
});
