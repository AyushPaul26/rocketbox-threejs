import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vite';

const out = resolve(import.meta.dirname, '../out');
const dist = resolve(import.meta.dirname, '../dist');

// The demo serves the pipeline's output folder (out/) as its static files:
// /report.json and /<Name>.<lod>.glb. A build copies only those top-level
// files, never out/raw (Blender's unoptimised exports, ~40 MB per avatar).
function copyAvatars() {
  return {
    name: 'copy-avatars',
    apply: 'build',
    closeBundle() {
      if (!existsSync(out)) return;
      mkdirSync(dist, { recursive: true });
      for (const name of readdirSync(out)) {
        const from = join(out, name);
        if (statSync(from).isFile() && (name.endsWith('.glb') || name === 'report.json')) {
          copyFileSync(from, join(dist, name));
        }
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  root: resolve(import.meta.dirname),
  base: './',
  publicDir: command === 'serve' ? out : false,
  server: { port: 5173 },
  build: { outDir: dist, emptyOutDir: true },
  plugins: [copyAvatars()],
}));
