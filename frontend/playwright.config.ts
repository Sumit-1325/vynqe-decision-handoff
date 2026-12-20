import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'src/tests',
  use: { channel: 'chrome', baseURL: 'http://127.0.0.1:5188' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5188 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:5188',
  },
});
