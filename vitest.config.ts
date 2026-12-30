import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: [
            'packages/contracts/src/**/*.test.ts',
            'packages/i18n/src/**/*.test.ts',
            'packages/bridge/src/**/*.test.ts',
            'packages/core/src/**/*.test.ts',
            'packages/server/src/**/*.test.ts',
            'packages/cli/src/**/*.test.ts',
            'scripts/**/*.test.ts',
            'tests/unit/**/*.test.ts',
          ],
          environment: 'node',
          passWithNoTests: true,
        },
      },
      {
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          maxWorkers: 4,
          testTimeout: 120_000,
          hookTimeout: 60_000,
          passWithNoTests: true,
        },
      },
    ],
  },
});
