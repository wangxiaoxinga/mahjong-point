import { defineConfig } from '@playwright/test';
const port = Number(process.env.E2E_PORT || 5180);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid E2E_PORT');
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './e2e', fullyParallel: false,
  use: { baseURL, channel: 'chrome', headless: true, screenshot: 'only-on-failure' },
  webServer: { command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`, url: baseURL },
});
