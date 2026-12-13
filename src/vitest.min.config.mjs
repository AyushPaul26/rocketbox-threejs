import { defineConfig } from 'vitest/config';

// The same tests on the lowest three the peer range allows: the `three-min`
// devDependency (three r160) stands in for `three`. It is inlined so the
// addons' own `import … from 'three'` take that copy too.
export default defineConfig({
  resolve: {
    alias: [{ find: /^three(?=$|\/)/, replacement: 'three-min' }],
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    env: { THREE: 'min' },
    server: { deps: { inline: [/[\\/]three-min[\\/]/] } },
  },
});
