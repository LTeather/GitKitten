import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/ui',
  // One dev server feeds every worker; with one per core, animation and timing tests
  // time out under the load. Four run the whole suite reliably, and about as fast.
  workers: 4,
  use: {
    baseURL: 'http://127.0.0.1:1420',
    viewport: { width: 1440, height: 920 },
    // The app follows the system theme by default; pin it so colour checks do not
    // depend on the machine. Appearance tests emulate light mode themselves.
    colorScheme: 'dark',
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:1420',
    reuseExistingServer: !process.env.CI,
  },
});
