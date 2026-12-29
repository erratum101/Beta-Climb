import http from 'node:http'
import https from 'node:https'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// The Compose frontend exposes nginx, which forwards /api to the local Java service.
const { FRONTEND_PORT = '5174' } = loadEnv('development', fileURLToPath(new URL('../', import.meta.url)), 'FRONTEND_PORT')
const { BETA_API_TARGET } = loadEnv('development', fileURLToPath(new URL('.', import.meta.url)), 'BETA_API_TARGET')
const apiTarget = BETA_API_TARGET || `http://127.0.0.1:${FRONTEND_PORT}`
// Railway closes idle TLS sockets. Reusing one makes the next poll fail with ECONNRESET.
const apiAgent = apiTarget.startsWith('https:')
  ? new https.Agent({ keepAlive: false })
  : new http.Agent({ keepAlive: false })

export default defineConfig({
  plugins: [react()],
  // The detector imports ONNX inside a worker, outside Vite's initial page scan.
  optimizeDeps: { include: ['onnxruntime-web/wasm'] },
  // Some static servers send .mjs as text/plain, which blocks the worker's dynamic import.
  worker: {
    rolldownOptions: {
      output: {
        assetFileNames: asset => asset.names.includes('ort-wasm-simd-threaded.mjs')
          ? 'assets/[name]-[hash].js'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
        agent: apiAgent,
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            const cookies = proxyRes.headers['set-cookie']
            if (!cookies) return
            // The API sees Railway's HTTPS hop and marks the cookie Secure.
            // The local page is HTTP, so the browser would drop that cookie and lose the upload.
            proxyRes.headers['set-cookie'] = cookies.map((cookie) => cookie.replace(/;\s*Secure/gi, ''))
          })
        },
      },
    },
  },
})
