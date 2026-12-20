import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/release/*.integration.ts'],
    hookTimeout: 90_000,
    testTimeout: 420_000,
    fileParallelism: false,
  },
});
