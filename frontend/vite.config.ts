import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const YANDEX_REDIRECTS = new Set([
  'http://localhost:5173/login',
  'https://www.betaclimb.ru/login',
  'https://www.betaclimb.online/login',
  'https://beta-climb-khaki.vercel.app/login',
])

function rootEnv(name: string) {
  const file = fileURLToPath(new URL('../.env', import.meta.url))
  const text = fs.readFileSync(file, 'utf8')
  const line = text.split(/\r?\n/).find((row) => row.startsWith(`${name}=`))
  return line ? line.slice(name.length + 1).trim() : ''
}

function yandexAuthDev(): Plugin {
  return {
    name: 'yandex-auth-dev',
    enforce: 'pre',
    configureServer(server) {
      const handleYandex: Parameters<typeof server.middlewares.use>[0] = async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (url.pathname === '/api/auth/yandex/start' && (req.method === 'GET' || req.method === 'HEAD')) {
          const redirectUri = url.searchParams.get('redirect_uri') ?? ''
          if (!YANDEX_REDIRECTS.has(redirectUri)) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ message: 'Некорректный адрес возврата.' }))
            return
          }
          const clientId = rootEnv('YANDEX_CLIENT_ID')
          if (!clientId) {
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ message: 'Вход через Яндекс не настроен.' }))
            return
          }
          const authorize = new URL('https://oauth.yandex.ru/authorize')
          authorize.searchParams.set('response_type', 'code')
          authorize.searchParams.set('client_id', clientId)
          authorize.searchParams.set('redirect_uri', redirectUri)
          authorize.searchParams.set('scope', 'login:info login:email')
          res.statusCode = 302
          res.setHeader('Location', authorize.toString())
          res.end()
          return
        }
        if (url.pathname === '/api/auth/yandex' && req.method === 'POST') {
          try {
            const raw = await new Promise<string>((resolve, reject) => {
              const chunks: Buffer[] = []
              req.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
              req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
              req.on('error', reject)
            })
            const body = JSON.parse(raw) as { code?: string; redirectUri?: string; codeVerifier?: string }
            const code = body.code ?? ''
            const redirectUri = body.redirectUri ?? ''
            const codeVerifier = body.codeVerifier ?? ''
            if (!code || !YANDEX_REDIRECTS.has(redirectUri)) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ message: 'Некорректный адрес возврата.' }))
              return
            }
            const clientSecret = rootEnv('YANDEX_CLIENT_SECRET')
            if (!clientSecret && !codeVerifier) {
              res.statusCode = 500
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ message: 'Вход через Яндекс не настроен.' }))
              return
            }
            const form = new URLSearchParams({
              grant_type: 'authorization_code',
              code,
              client_id: rootEnv('YANDEX_CLIENT_ID') || '5fcec81543c74eb1beccda755564e77d',
            })
            if (clientSecret) form.set('client_secret', clientSecret)
            if (codeVerifier) form.set('code_verifier', codeVerifier)
            const tokenResponse = await fetch('https://oauth.yandex.ru/token', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: form,
            })
            const token = (await tokenResponse.json()) as { access_token?: string }
            if (!tokenResponse.ok || !token.access_token) {
              res.statusCode = 401
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ message: 'Не удалось войти через Яндекс.' }))
              return
            }
            const infoResponse = await fetch('https://login.yandex.ru/info?format=json', {
              headers: { Authorization: `OAuth ${token.access_token}` },
            })
            const info = (await infoResponse.json()) as {
              id?: string
              default_email?: string
              real_name?: string
              display_name?: string
              login?: string
              sex?: string
              birthday?: string
              is_avatar_empty?: boolean
              default_avatar_id?: string
            }
            if (!infoResponse.ok || !info.id) {
              res.statusCode = 401
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ message: 'Яндекс не отдал данные аккаунта.' }))
              return
            }
            const avatarId = info.is_avatar_empty === false ? info.default_avatar_id ?? '' : ''
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({
              id: info.id,
              email: info.default_email ?? '',
              name: info.real_name || info.display_name || info.login || '',
              sex: info.sex ?? '',
              birthday: info.birthday ?? '',
              picture: avatarId ? `https://avatars.yandex.net/get-yapic/${avatarId}/islands-200` : '',
            }))
          } catch {
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ message: 'Не удалось войти через Яндекс.' }))
          }
          return
        }
        next()
      }
      return () => {
        server.middlewares.stack.unshift({ route: '', handle: handleYandex })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), yandexAuthDev()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.BETA_API_TARGET || 'https://beta-climb-production.up.railway.app',
        changeOrigin: true,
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
