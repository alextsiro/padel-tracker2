import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Mirror the `@/*` path in tsconfig.json so route handlers resolve.
    alias: {
      '@': dirname(fileURLToPath(import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // Widen this list as areas gain tests (see docs/agents/TESTING.md).
      include: ['lib/**/*.ts', 'app/api/**/*.ts', 'app/not-found.tsx', 'components/**/*.tsx'],
      reporter: ['text', 'lcov'],
      thresholds: {
        lines: 70,
        statements: 70,
        functions: 70,
        branches: 70,
      },
    },
  },
});
