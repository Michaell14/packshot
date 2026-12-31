import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': resolve(import.meta.dirname, 'apps/studio/src') } },
  test: { include: ['packages/*/test/**/*.test.ts', 'apps/studio/test/**/*.test.ts'] },
})
