import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

// Port 5175 keeps LOOP clear of other local projects using Vite's default 5173.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5175, strictPort: true },
  preview: { port: 5175, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // CSS stays off in tests, except the raw text of the global stylesheet, which focus.test.ts
    // reads to check the shared :focus-visible rule. Plain CSS imports are still stubbed.
    css: { include: [/\/src\/styles\/index\.css\?raw$/] },
  },
})
