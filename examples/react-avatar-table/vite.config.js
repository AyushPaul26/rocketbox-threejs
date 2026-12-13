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

// `--mode source` (npm run dev:source, npm run build:source) takes
// rocketbox-threejs from the repository's src/ folder instead of the npm
// package in node_modules: for working on the loader, and for the build of
// the project's site. In any other mode it does nothing.
function loaderSource(mode) {
  if (mode !== 'source') return {};
  return { 'rocketbox-threejs': resolve(import.meta.dirname, '../../src/lib/index.ts') };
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
