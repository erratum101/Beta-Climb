import { ageFromIso } from './accountProfile'
import { rememberDeviceAccount } from './deviceAccounts'

const ACCOUNT_KEY = 'beta-climb.yandex-account'
const VERIFIER_KEY = 'beta-climb.yandex-pkce'
const CLIENT_ID = '5fcec81543c74eb1beccda755564e77d'

export interface YandexAccount {
  id: string
  email: string
  name: string
  sex: string
  birthday: string
  picture: string
}

interface FinishBody {
  id?: string
  email?: string
  name?: string
  sex?: string
  birthday?: string
  picture?: string
  message?: string
}

interface SavedProof {
  state?: string
  verifier?: string
}

let pendingCode = ''
let pending: Promise<YandexAccount> | null = null

export async function startYandexSignIn() {
  const redirectUri = `${window.location.origin}/login`
  const state = randomString(32)
  const verifier = randomString(64)
  try {
    sessionStorage.setItem(VERIFIER_KEY, JSON.stringify({ state, verifier }))
  } catch {
    /* private mode */
  }
  const authorize = new URL('https://oauth.yandex.ru/authorize')
  authorize.searchParams.set('response_type', 'code')
  authorize.searchParams.set('client_id', CLIENT_ID)
  authorize.searchParams.set('redirect_uri', redirectUri)
  authorize.searchParams.set('scope', 'login:info login:email')
  authorize.searchParams.set('state', state)
  authorize.searchParams.set('code_challenge', await codeChallenge(verifier))
  authorize.searchParams.set('code_challenge_method', 'S256')
  window.location.assign(authorize.toString())
}

export function finishYandexSignIn(
  code: string,
  redirectUri: string,
  state: string | null,
): Promise<YandexAccount> {
  if (pending && pendingCode === code) return pending
  pendingCode = code
  pending = requestAccount(code, redirectUri, state).catch((error: unknown) => {
    if (pendingCode === code) {
      pending = null
      pendingCode = ''
    }
    throw error
  })
  return pending
}

async function requestAccount(code: string, redirectUri: string, state: string | null): Promise<YandexAccount> {
  const codeVerifier = takeVerifier(state)
  let response: Response
  try {
    response = await fetch('/api/auth/yandex', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, redirectUri, codeVerifier }),
    })
  } catch {
    throw new Error('Не удалось войти через Яндекс.')
  }
  const body = (await response.json().catch(() => null)) as FinishBody | null
  if (!response.ok || !body?.id) {
    throw new Error(body?.message || 'Не удалось войти через Яндекс.')
  }
  const account = {
    id: body.id,
    email: body.email ?? '',
    name: body.name ?? '',
    sex: body.sex ?? '',
    birthday: body.birthday ?? '',
    picture: body.picture ?? '',
  }
  try {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account))
  } catch {
    /* private mode */
  }
  rememberDeviceAccount({
    provider: 'yandex',
    id: account.id,
    email: account.email,
    name: account.name,
    picture: account.picture,
    ageYears: ageFromIso(account.birthday),
    gender: account.sex === 'male' || account.sex === 'female' ? account.sex : '',
  })
  return account
}

function takeVerifier(state: string | null) {
  try {
    const raw = sessionStorage.getItem(VERIFIER_KEY)
    sessionStorage.removeItem(VERIFIER_KEY)
    if (!raw) return ''
    const saved = JSON.parse(raw) as SavedProof
    if (!saved.verifier || (state && saved.state && saved.state !== state)) return ''
    return saved.verifier
  } catch {
    return ''
  }
}

function randomString(length: number) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let value = ''
  for (const byte of bytes) value += alphabet[byte % alphabet.length]
  return value
}

async function codeChallenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const binary = Array.from(new Uint8Array(digest), (byte) => String.fromCharCode(byte)).join('')
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
