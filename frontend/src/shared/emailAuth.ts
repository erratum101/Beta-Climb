import { endpoints } from './api/endpoints'
import type { AthleteProfile } from './api/types'

interface AuthBody {
  profileId?: string
  message?: string
}

async function postAccount(url: string, body: unknown, fallback: string): Promise<string> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Не удалось связаться с сервером. Проверь соединение и попробуй ещё раз.')
  }
  const payload = (await response.json().catch(() => null)) as AuthBody | null
  if (!response.ok || !payload?.profileId) {
    throw new Error(payload?.message || fallback)
  }
  return payload.profileId
}

export function loginWithEmail(email: string, password: string) {
  return postAccount(endpoints.login, { email, password }, 'Неверный имейл или пароль.')
}

export function registerWithEmail(email: string, password: string, profile: AthleteProfile) {
  return postAccount(endpoints.register, { email, password, profile }, 'Не удалось создать аккаунт.')
}
