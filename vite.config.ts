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
  build: {
    rolldownOptions: {
      output: {
        // Libraries change far less often than app code, so they get their own long-cached
        // chunks: an app release no longer re-downloads ~550 KiB of unchanged vendor code.
        // This also keeps every chunk under Vite's 500 kB advisory limit without raising it.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/,
              priority: 3,
            },
            { name: 'supabase', test: /node_modules[\\/](@supabase|iceberg-js)[\\/]/, priority: 2 },
            { name: 'vendor', test: /node_modules[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // CSS stays off in tests, except the raw text of the global stylesheet, which focus.test.ts
    // reads to check the shared :focus-visible rule. Plain CSS imports are still stubbed.
    css: { include: [/\/src\/styles\/index\.css\?raw$/] },
  },
})
