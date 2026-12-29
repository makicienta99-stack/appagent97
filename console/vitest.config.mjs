// Console tests (Node, stubbed HTTP only). `npm run test:netlify` runs these in the Netlify build (D-008 gate).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.mjs'],
    environment: 'node',
    globalSetup: ['tests/global-setup.mjs'],
    testTimeout: 20000,
    pool: 'forks',
    restoreMocks: true,
  },
});
