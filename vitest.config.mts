import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
      // Tests import server code directly, outside Next's server bundle where
      // this guard is a no-op.
      'server-only': fileURLToPath(
        new URL('./node_modules/server-only/empty.js', import.meta.url)
      ),
    },
  },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    // Netlify sets NODE_ENV=production, and React's production build has no `act`.
    env: { NODE_ENV: 'test' },
  },
})
