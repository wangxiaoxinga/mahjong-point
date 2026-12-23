import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const apiProxy = { target: `http://127.0.0.1:${process.env.PRACTICE_PORT || 8787}`, changeOrigin: true }

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    proxy: { '/api/practice': apiProxy, '/api/discard': apiProxy, '/api/photo': apiProxy },
    watch: { ignored: ['**/artifacts/**', '**/tools/mjai_data/**', '**/tools/paipu-import/output/**', '**/backend/target/**', '**/backend/.cache/**', '**/backend/local/**'] },
  },
  optimizeDeps: { entries: ['index.html'] },
  build: {
    // The portable HTML contains all modules and has no preload links.
    modulePreload: { polyfill: false },
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
  },
})
