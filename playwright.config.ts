import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:4317',
    viewport: { width: 1400, height: 850 },
    // Software WebGL, so the viewport also works on machines without a GPU.
    launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] },
  },
  webServer: {
    command: 'npm run dev -- --port 4317 --strictPort --bypass-lock',
    url: 'http://localhost:4317',
    reuseExistingServer: false,
  },
});
