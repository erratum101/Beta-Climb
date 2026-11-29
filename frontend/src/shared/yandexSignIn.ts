const ACCOUNT_KEY = 'beta-climb.yandex-account'

export interface YandexAccount {
  id: string
  email: string
  name: string
}

interface FinishBody {
  id?: string
  email?: string
  name?: string
  message?: string
}

let pendingCode = ''
let pending: Promise<YandexAccount> | null = null

export function startYandexSignIn() {
  const redirectUri = `${window.location.origin}/login`
  window.location.assign(`/api/auth/yandex/start?redirect_uri=${encodeURIComponent(redirectUri)}`)
}

export function finishYandexSignIn(code: string, redirectUri: string): Promise<YandexAccount> {
  if (pending && pendingCode === code) return pending
  pendingCode = code
  pending = requestAccount(code, redirectUri).catch((error: unknown) => {
    if (pendingCode === code) {
      pending = null
      pendingCode = ''
    }
    throw error
  })
  return pending
}

async function requestAccount(code: string, redirectUri: string): Promise<YandexAccount> {
  let response: Response
  try {
    response = await fetch('/api/auth/yandex', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, redirectUri }),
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
  }
  try {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account))
  } catch {
    /* private mode */
  }
  return account
}
