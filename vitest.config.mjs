// Vitest config for the customer site (D-008 gate: `npm run test:unit`).
// Console tests live in console/tests with console/vitest.config.mjs (Ezra).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.mjs'],
    environment: 'node',
    reporters: process.env.CI ? ['default'] : ['default'],
    // A failing test is never skipped or retried: no `retry`, no `bail`, no `allowOnly`.
    allowOnly: false,
  },
});
