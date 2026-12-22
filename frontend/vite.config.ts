import http from 'node:http'
import https from 'node:https'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// The Compose frontend exposes nginx, which forwards /api to the local Java service.
const { FRONTEND_PORT = '5174' } = loadEnv('development', fileURLToPath(new URL('../', import.meta.url)), 'FRONTEND_PORT')
const apiTarget = process.env.BETA_API_TARGET || `http://127.0.0.1:${FRONTEND_PORT}`
// Railway closes idle TLS sockets. Reusing one makes the next poll fail with ECONNRESET.
const apiAgent = apiTarget.startsWith('https:')
  ? new https.Agent({ keepAlive: false })
  : new http.Agent({ keepAlive: false })

export default defineConfig({
  plugins: [react()],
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
