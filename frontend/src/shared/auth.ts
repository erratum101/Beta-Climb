import { endpoints } from './api/endpoints'
import { markSocialSession } from './api/climbApi'
import { ui } from './copy'
import { detectLang } from './lang'

const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client'
const APPLE_SCRIPT = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js'

export interface SignedInAccount {
  profileId: string | null
}

interface GoogleTokenResponse {
  access_token?: string
  error?: string
}

interface GoogleTokenClient {
  requestAccessToken: (override?: { prompt?: string }) => void
}

interface AppleSignIn {
  authorization?: { id_token?: string }
  user?: { name?: { firstName?: string; lastName?: string } }
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            callback: (response: GoogleTokenResponse) => void
            error_callback?: () => void
          }) => GoogleTokenClient
        }
      }
    }
    AppleID?: {
      auth: {
        init: (config: {
          clientId: string
          scope: string
          redirectURI: string
          usePopup: boolean
        }) => void
        signIn: () => Promise<AppleSignIn>
      }
    }
  }
}

function clientId(name: 'VITE_GOOGLE_CLIENT_ID' | 'VITE_APPLE_CLIENT_ID') {
  return (import.meta.env[name] ?? '').trim()
}

function loadScript(src: string) {
  const current = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`)
  if (current?.dataset.ready === '1') return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const script = current ?? document.createElement('script')
    const finish = () => {
      script.dataset.ready = '1'
      resolve()
    }
    script.addEventListener('load', finish, { once: true })
    script.addEventListener('error', () => reject(new Error('script')), { once: true })
    if (!current) {
      script.src = src
      script.async = true
      document.head.appendChild(script)
    }
  })
}

async function exchange(url: string, token: string, name?: string): Promise<SignedInAccount> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, name: name || undefined }),
    })
  } catch {
    throw new Error(ui(detectLang()).apiOffline)
  }
  if (response.status === 503) throw new Error(ui(detectLang()).signInUnavailable)
  if (!response.ok) throw new Error(ui(detectLang()).signInFailed)
  const saved: { profileId?: string | null } = await response.json()
  if (!saved.profileId) markSocialSession()
  return { profileId: saved.profileId ?? null }
}

function googleToken(client: string) {
  return new Promise<string | null>((resolve, reject) => {
    const google = window.google
    if (!google) {
      reject(new Error('google'))
      return
    }
    const flow = google.accounts.oauth2.initTokenClient({
      client_id: client,
      scope: 'openid email profile',
      callback: (response) => {
        if (response.access_token) resolve(response.access_token)
        else resolve(null)
      },
      error_callback: () => resolve(null),
    })
    flow.requestAccessToken({ prompt: 'select_account' })
  })
}

export async function signInWithGoogle(): Promise<SignedInAccount | null> {
  const id = clientId('VITE_GOOGLE_CLIENT_ID')
  if (!id) throw new Error(ui(detectLang()).signInUnavailable)
  await loadScript(GOOGLE_SCRIPT)
  const token = await googleToken(id)
  if (!token) return null
  return exchange(endpoints.authGoogle, token)
}

export async function signInWithApple(): Promise<SignedInAccount | null> {
  const id = clientId('VITE_APPLE_CLIENT_ID')
  if (!id) throw new Error(ui(detectLang()).signInUnavailable)
  await loadScript(APPLE_SCRIPT)
  const apple = window.AppleID
  if (!apple) throw new Error(ui(detectLang()).signInFailed)
  apple.auth.init({
    clientId: id,
    scope: 'name email',
    redirectURI: `${window.location.origin}/auth`,
    usePopup: true,
  })
  try {
    const result = await apple.auth.signIn()
    const token = result.authorization?.id_token
    if (!token) return null
    const given = result.user?.name
    const name = [given?.firstName, given?.lastName].filter(Boolean).join(' ')
    return exchange(endpoints.authApple, token, name)
  } catch (error) {
    const code = typeof error === 'object' && error && 'error' in error ? String(error.error) : ''
    if (code.includes('popup_closed') || code.includes('cancel')) return null
    throw new Error(ui(detectLang()).signInFailed)
  }
}
