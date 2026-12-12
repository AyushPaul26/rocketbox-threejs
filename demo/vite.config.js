import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// The demo serves the pipeline's output folder (out/) as its static files:
// /report.json and /<Name>.<lod>.glb.
export default defineConfig({
  root: resolve(import.meta.dirname),
  publicDir: resolve(import.meta.dirname, '../out'),
  server: { port: 5173 },
  build: { outDir: resolve(import.meta.dirname, '../dist'), emptyOutDir: true },
});
