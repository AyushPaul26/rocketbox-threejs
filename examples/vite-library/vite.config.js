import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build runs from any folder.
  base: './',
  // rocketbox-threejs is linked from ../../src; make it use this project's
  // copy of three.js, never a second one from the repository root.
  resolve: { dedupe: ['three'] },
});
