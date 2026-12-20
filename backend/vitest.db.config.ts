import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/db/*.integration.ts'],
    fileParallelism: false,
    hookTimeout: 90_000,
    testTimeout: 15_000,
  },
});
