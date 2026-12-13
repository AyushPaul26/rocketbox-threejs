import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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
  plugins: [react()],
  resolve: {
    alias: loaderSource(mode),
    // In source mode the loader is outside this folder: make it use
    // this project's copy of three.js, never one from the repository root.
    dedupe: ['three'],
  },
}));
