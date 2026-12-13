import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { serveAvatars } from './avatar-manifest.js';

const here = import.meta.dirname;
const out = resolve(here, '../../out');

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
      server.middlewares.use(serveAvatars(out, join(here, 'public', 'avatars')));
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
