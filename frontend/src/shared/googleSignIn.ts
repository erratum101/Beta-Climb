import { ageFromParts } from './accountProfile'
import { rememberDeviceAccount } from './deviceAccounts'

const SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
const ACCOUNT_KEY = 'beta-climb.google-account'
const BASIC_SCOPE = 'openid email profile'
const FULL_SCOPE = `${BASIC_SCOPE} https://www.googleapis.com/auth/user.birthday.read https://www.googleapis.com/auth/user.gender.read`

export interface GoogleAccount {
  sub: string
  email: string
  name: string
  givenName: string
  picture: string
  ageYears: number | null
  gender: 'male' | 'female' | null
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

function requestAccessToken(clientId: string, scope: string): Promise<string | null | 'invalid_scope'> {
  const oauth = window.google?.accounts.oauth2
  if (!oauth) return Promise.reject(new Error('Google ещё загружается. Нажмите ещё раз.'))

  return new Promise((resolve, reject) => {
    let settled = false
    let leftPage = false
    let cancelTimer = 0
    const cleanup = () => {
      window.clearTimeout(cancelTimer)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
    }
    const finish = (token: string | null | 'invalid_scope') => {
      if (settled) return
      settled = true
      cleanup()
      resolve(token)
    }
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const onBlur = () => {
      leftPage = true
    }
    const onFocus = () => {
      if (!leftPage || settled) return
      window.clearTimeout(cancelTimer)
      // Окно закрыли без ответа. Успешный колбэк обычно приходит раньше и отменяет этот таймер.
      cancelTimer = window.setTimeout(() => finish(null), 1200)
    }
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)

    const client = oauth.initTokenClient({
      client_id: clientId,
      scope,
      callback: (response) => {
        if (response.access_token) {
          finish(response.access_token)
          return
        }
        if (response.error === 'invalid_scope') {
          finish('invalid_scope')
          return
        }
        if (!response.error || response.error === 'access_denied' || response.error === 'popup_closed_by_user') {
          finish(null)
          return
        }
        fail(new Error('Google не подтвердил вход.'))
      },
      error_callback: (error) => {
        if (error.type === 'popup_closed' || error.type === 'popup_closed_by_user') finish(null)
        else if (error.type === 'popup_failed_to_open') {
          fail(new Error('Браузер заблокировал окно Google. Разрешите всплывающие окна и нажмите ещё раз.'))
        } else fail(new Error('Не удалось открыть окно Google.'))
      },
    })
    client.requestAccessToken({ prompt: 'select_account' })
  })
}

interface PersonField<T> {
  metadata?: { primary?: boolean }
  value?: T
  url?: string
  date?: { year?: number; month?: number; day?: number }
}

function primary<T extends { metadata?: { primary?: boolean } }>(items: T[] | undefined): T | undefined {
  return items?.find((item) => item.metadata?.primary) ?? items?.[0]
}

async function readPerson(token: string): Promise<{ ageYears: number | null; gender: 'male' | 'female' | null; picture: string }> {
  try {
    const response = await fetch('https://people.googleapis.com/v1/people/me?personFields=birthdays,genders,photos', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) return { ageYears: null, gender: null, picture: '' }
    const body = (await response.json()) as {
      birthdays?: PersonField<string>[]
      genders?: PersonField<string>[]
      photos?: PersonField<string>[]
    }
    const birthday = primary(body.birthdays)?.date
    const gender = primary(body.genders)?.value
    return {
      ageYears: ageFromParts(birthday?.year, birthday?.month, birthday?.day),
      gender: gender === 'male' || gender === 'female' ? gender : null,
      picture: primary(body.photos)?.url ?? '',
    }
  } catch {
    return { ageYears: null, gender: null, picture: '' }
  }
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
  const body = (await response.json()) as { sub?: string; email?: string; name?: string; given_name?: string; picture?: string }
  if (!body.sub) throw new Error('Google не отдал данные аккаунта.')
  const person = await readPerson(token)
  return {
    sub: body.sub,
    email: body.email ?? '',
    name: body.name ?? '',
    givenName: body.given_name ?? '',
    picture: person.picture || body.picture || '',
    ageYears: person.ageYears,
    gender: person.gender,
  }
}

export function startGoogleSignIn(): Promise<GoogleAccount | null> {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  if (!clientId) return Promise.reject(new Error('Вход через Google не настроен.'))

  return requestAccessToken(clientId, FULL_SCOPE).then(async (token) => {
    if (token === 'invalid_scope') token = await requestAccessToken(clientId, BASIC_SCOPE)
    if (!token || token === 'invalid_scope') return null
    const account = await readAccount(token)
    try {
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account))
    } catch {
      /* private mode */
    }
    rememberDeviceAccount({
      provider: 'google',
      id: account.sub,
      email: account.email,
      name: account.name,
      picture: account.picture,
      ageYears: account.ageYears,
      gender: account.gender ?? '',
    })
    return account
  })
}
