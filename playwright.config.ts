import { defineConfig } from '@playwright/test'
import { patience } from './tests/e2e/patience'

const port = Number(process.env.PORT ?? 5199)
/** `E2E_BUILT=1` tests what `npm run build` left in `apps/studio/dist`, the way CI does, and not the dev server. */
const server = process.env.E2E_BUILT ? 'preview' : 'dev'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000 * patience,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 1,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1280, height: 800 },
    trace: 'off',
    // A test may take long, but no single step of it does. Something that hangs is found by these and by `expect`.
    actionTimeout: 30_000 * patience,
    navigationTimeout: 45_000 * patience,
  },
  webServer: {
    // Vite starts no second server for a project, and whoever works on one has the first in the next window.
    command: `npm run ${server} -w @packshot/studio -- --port ${port} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${port}/editor/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000 * patience,
  },
})
