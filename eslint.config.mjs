// ESLint 9 flat config for the loader (src/), the demo (demo/) and the
// pipeline scripts (pipeline/*.mjs). Formatting is Prettier's job, and only
// for src/ (see .prettierignore); eslint-config-prettier turns off the style
// rules that would fight it.
//
// The loader builds with TypeScript 7, which has no JavaScript API yet, so
// typescript-eslint parses with the TypeScript 5.9 installed at the root.

import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/node_modules/', '**/dist/', 'out/', 'cache/', 'coverage/'],
  },
  {
    files: ['src/**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['demo/**/*.js'],
    ignores: ['demo/vite.config.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['scripts/readme-images/*.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['demo/vite.config.js', 'demo/**/*.mjs', 'pipeline/**/*.mjs', 'scripts/**/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Playwright runs page.evaluate() callbacks in the browser.
    // Playwright scripts: Node, plus browser code passed to page.evaluate.
    files: ['demo/screenshots.mjs', 'demo/leak-test.mjs', 'demo/showcase-screenshots.mjs', 'demo/anim-screenshots.mjs', 'scripts/readme-images.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  prettier,
);
