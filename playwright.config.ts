import { defineConfig, devices } from '@playwright/test';

const DATA_DIR = 'node_modules/.cache/e2e-data';

export default defineConfig({
  testDir: 'e2e',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1400, height: 850 },
    // Software WebGL, so the viewport also works on machines without a GPU.
    launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] },
  },
  projects: [
    // Storage in the browser, as with `npm run dev`.
    { name: 'browser', testIgnore: 'server.spec.ts', use: { baseURL: 'http://localhost:4317' } },
    // Storage in files, as in the Docker image.
    { name: 'server', testMatch: 'server.spec.ts', use: { baseURL: 'http://localhost:4319' } },
  ],
  webServer: [
    {
      command: 'npm run dev -- --port 4317 --strictPort --bypass-lock',
      url: 'http://localhost:4317',
      reuseExistingServer: false,
    },
    {
      command: `rm -rf ${DATA_DIR} && npm run build && node server/index.mjs`,
      env: {
        PORT: '4319',
        DATA_DIR,
        ADMIN_USERNAME: 'boss',
        ADMIN_PASSWORD: 'test-admin-password',
        REGISTRATION: 'true',
      },
      url: 'http://localhost:4319/api/health',
      reuseExistingServer: false,
    },
  ],
});
