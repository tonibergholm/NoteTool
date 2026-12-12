import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'choir-offline-shell',
      apply: 'build',
      generateBundle(_, bundle) {
        const worker = bundle['offline-worker.js']
        if (worker?.type !== 'chunk') throw new Error('Offline worker missing')
        const files = Object.keys(bundle).filter((file) => /^assets\/.*\.(js|css)$/.test(file))
        worker.code = worker.code.replace(
          'SHELL_FILES',
          JSON.stringify(files.map((file) => '/' + file))
        )
      }
    }
  ],
  build: {
    target: ['es2020', 'safari15'],
    sourcemap: true,
    rollupOptions: {
      input: { index: 'index.html', offline: 'offline-worker.ts' },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'offline' ? 'offline-worker.js' : 'assets/[name]-[hash].js'
      }
    }
  },
  server: {
    host: 'localhost',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: false
      }
    }
  }
})
