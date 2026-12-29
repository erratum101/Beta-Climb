const SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
const ACCOUNT_KEY = 'beta-climb.google-account'

export interface GoogleAccount {
  sub: string
  email: string
  name: string
}

interface TokenResponse {
  access_token?: string
  error?: string
}

interface TokenClient {
  requestAccessToken: (override?: { prompt?: string }) => void
}

interface GoogleAccounts {
  oauth2: {
    initTokenClient: (config: {
      client_id: string
      scope: string
      callback: (response: TokenResponse) => void
      error_callback?: (error: { type: string }) => void
    }) => TokenClient
  }
}

declare global {
  interface Window {
    google?: { accounts: GoogleAccounts }
  }
}

let loading: Promise<void> | null = null

export function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts.oauth2) return Promise.resolve()
  if (loading) return loading
  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_SRC
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      loading = null
      reject(new Error('Не удалось загрузить вход Google.'))
    }
    document.head.appendChild(script)
  })
  return loading
}

function requestAccessToken(clientId: string): Promise<string | null> {
  const oauth = window.google?.accounts.oauth2
  if (!oauth) return Promise.reject(new Error('Google ещё загружается. Нажмите ещё раз.'))

  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      callback: (response) => {
        if (response.access_token) {
          resolve(response.access_token)
          return
        }
        if (response.error === 'access_denied') {
          resolve(null)
          return
        }
        reject(new Error('Google не подтвердил вход.'))
      },
      error_callback: (error) => {
        if (error.type === 'popup_closed') resolve(null)
        else if (error.type === 'popup_failed_to_open') {
          reject(new Error('Браузер заблокировал окно Google. Разрешите всплывающие окна и нажмите ещё раз.'))
        } else reject(new Error('Не удалось открыть окно Google.'))
      },
    })
    client.requestAccessToken({ prompt: 'select_account' })
  })
}

async function readAccount(token: string): Promise<GoogleAccount> {
  let response: Response
  try {
    response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    throw new Error('Не удалось получить аккаунт Google.')
  }
  if (!response.ok) throw new Error('Google не отдал данные аккаунта.')
  const body = (await response.json()) as { sub?: string; email?: string; name?: string }
  if (!body.sub) throw new Error('Google не отдал данные аккаунта.')
  return {
    sub: body.sub,
    email: body.email ?? '',
    name: body.name ?? '',
  }
}

export function startGoogleSignIn(): Promise<GoogleAccount | null> {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  if (!clientId) return Promise.reject(new Error('Вход через Google не настроен.'))

  return requestAccessToken(clientId).then(async (token) => {
    if (!token) return null
    const account = await readAccount(token)
    try {
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account))
    } catch {
      /* private mode */
    }
    return account
  })
}
