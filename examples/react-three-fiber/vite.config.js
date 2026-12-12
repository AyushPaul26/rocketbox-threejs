import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  // rocketbox-threejs is linked from ../../src; make it use this project's
  // copy of three.js, never a second one from the repository root.
  resolve: { dedupe: ['three'] },
});
