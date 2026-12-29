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
    if (response.status === 401 && url === endpoints.register + '/complete') {
      throw new RegistrationExpired(payload?.message || fallback)
    }
    throw new Error(payload?.message || fallback)
  }
  return payload.profileId
}

export function loginWithEmail(email: string, password: string) {
  return postAccount(endpoints.login, { email, password }, 'Неверный имейл или пароль.')
}

const REGISTRATION = 'beta-climb.pending-registration.v1'

export function pendingRegistration(): { email: string; id: string } | null {
  try {
    const draft = JSON.parse(localStorage.getItem(REGISTRATION) || 'null')
    return typeof draft?.email === 'string' && typeof draft?.id === 'string' ? draft : null
  } catch { return null }
}

export function forgetRegistration() {
  localStorage.removeItem(REGISTRATION)
}

export async function beginRegistration(email: string, password: string) {
  const response = await fetch(endpoints.register + '/begin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body?.id) throw new Error(body?.message || 'Не удалось начать регистрацию.')
  localStorage.setItem(REGISTRATION, JSON.stringify({ email: email.toLowerCase(), id: body.id }))
}

export class RegistrationExpired extends Error {}

export function completeRegistration(id: string, profile: AthleteProfile) {
  return postAccount(endpoints.register + '/complete', { id, profile }, 'Не удалось завершить регистрацию.')
}
