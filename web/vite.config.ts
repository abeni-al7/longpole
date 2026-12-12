import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The page talks to the capture server only for live capture. In development the
// server runs on 8791 and Vite proxies /api to it; the hosted build calls it on
// Render (VITE_LONGPOLE_API).
export default defineConfig({
  plugins: [react()],
  // The core package lives beside web; watch it too so edits reload.
  server: { watch: { ignored: ['!**/core/src/**'] }, fs: { allow: ['..'] }, proxy: { '/api': { target: 'http://127.0.0.1:8791', changeOrigin: true } } },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
})
