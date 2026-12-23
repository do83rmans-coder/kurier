import { defineConfig } from 'vitest/config'

// Aplikacja działa pod adresem https://<konto>.github.io/kurier/
export default defineConfig({
  base: '/kurier/',
  test: { include: ['tests/**/*.test.ts'] },
})
