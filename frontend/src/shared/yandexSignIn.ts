import type { AthleteProfile } from './api'
const VERIFIER_KEY = 'beta-climb.yandex-pkce'

export interface YandexAccount {
  id: string
  profileId?: string
}

interface FinishBody {
  id?: string
  profileId?: string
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
  const config = await fetch('/api/auth/yandex/config?' + new URLSearchParams({ redirect_uri: redirectUri }))
  if (!config.ok) throw new Error('Вход через Яндекс не настроен для этого адреса.')
  const authorize = new URL((await config.json()).url)
  if (authorize.origin !== 'https://oauth.yandex.ru' || authorize.searchParams.get('redirect_uri') !== redirectUri) {
    throw new Error('Не удалось проверить адрес входа через Яндекс.')
  }
  const state = randomString(32)
  const verifier = randomString(64)
  try {
    sessionStorage.setItem(VERIFIER_KEY, JSON.stringify({ state, verifier }))
  } catch {
    throw new Error('Для входа нужен доступ к хранилищу браузера.')
  }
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
  if (!codeVerifier) throw new Error('Сессия входа истекла. Попробуй ещё раз.')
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
  return { id: body.id, profileId: body.profileId }
}

export async function registerYandex(profile: AthleteProfile) {
  const response = await fetch('/api/auth/yandex/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  })
  const body = (await response.json().catch(() => null)) as FinishBody | null
  if (!response.ok || !body?.profileId) throw new Error(body?.message || 'Не удалось создать профиль.')
  return body.profileId
}

function takeVerifier(state: string | null) {
  try {
    const raw = sessionStorage.getItem(VERIFIER_KEY)
    sessionStorage.removeItem(VERIFIER_KEY)
    if (!raw) return ''
    const saved = JSON.parse(raw) as SavedProof
    if (!saved.verifier || !state || saved.state !== state) return ''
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
