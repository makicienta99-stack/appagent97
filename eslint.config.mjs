// ESLint flat config for the customer site, its build scripts and its tests.
// Owner: netlify-engineer (Nico). Runs as part of test:netlify, the D-008 release gate.
// The console has its own tree (console/**) and is not linted here.
// TypeScript Functions (*.mts) are not linted: no TypeScript parser is in the dependency list (spec §11).

import js from '@eslint/js';
import globals from 'globals';

// Spec §2: innerHTML is banned outside lib/dom.js. Nodes are built with el() and textContent.
const DOM_MESSAGE = 'Build DOM with el() or textContent from lib/dom.js (spec §2). innerHTML and similar sinks are banned.';
const DOM_SINKS = [
  { property: 'innerHTML', message: DOM_MESSAGE },
  { property: 'outerHTML', message: DOM_MESSAGE },
  { property: 'insertAdjacentHTML', message: DOM_MESSAGE },
  { object: 'document', property: 'write', message: DOM_MESSAGE },
  { object: 'document', property: 'writeln', message: DOM_MESSAGE },
];

export default [
  {
    ignores: [
      'node_modules/**',
      'public/dist/**',
      'console/**',
      'knowledge/**',
      'docs/**',
      '.claude/**',
      '.netlify/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      'eqeqeq': ['error', 'always'],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-var': 'error',
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
    },
  },
  {
    // E2E specs run in Node, but their page.evaluate() callbacks run in the browser (document, caches).
    files: ['public/js/**/*.js', 'tests/e2e/**/*.{js,mjs}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    files: ['public/js/**/*.js'],
    ignores: ['public/js/lib/dom.js'],
    rules: {
      'no-restricted-properties': ['error', ...DOM_SINKS],
    },
  },
  {
    files: ['public/sw.js', 'public/sw-manifest.js'],
    languageOptions: {
      globals: globals.serviceworker,
    },
  },
];
