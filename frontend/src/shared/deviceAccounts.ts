import { ageFromIso } from './accountProfile'

export type DeviceProvider = 'google' | 'yandex'

export interface DeviceAccount {
  provider: DeviceProvider
  id: string
  email: string
  name: string
  picture: string
  ageYears: number | null
  gender: string
}

const LIST_KEY = 'beta-climb.device-accounts'
const GOOGLE_KEY = 'beta-climb.google-account'
const YANDEX_KEY = 'beta-climb.yandex-account'
const LIMIT = 8

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function detailsOf(body: Record<string, unknown>) {
  const gender = text(body.gender) || text(body.sex)
  const ageYears = typeof body.ageYears === 'number' ? body.ageYears : ageFromIso(text(body.birthday))
  return {
    picture: text(body.picture),
    ageYears,
    gender: gender === 'male' || gender === 'female' ? gender : '',
  }
}

function asLegacy(value: unknown, provider: DeviceProvider, idKey: 'sub' | 'id'): DeviceAccount | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Record<string, unknown>
  const id = text(body[idKey]) || text(body.id)
  if (!id) return null
  return { provider, id, email: text(body.email), name: text(body.name), ...detailsOf(body) }
}

function readList(): DeviceAccount[] {
  const value = readJson(LIST_KEY)
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const body = item as Record<string, unknown>
    const provider = body.provider === 'google' || body.provider === 'yandex' ? body.provider : null
    const id = text(body.id)
    if (!provider || !id) return []
    return [{ provider, id, email: text(body.email), name: text(body.name), ...detailsOf(body) }]
  })
}

export function listDeviceAccounts(): DeviceAccount[] {
  const merged = new Map<string, DeviceAccount>()
  const stored = [
    ...readList(),
    asLegacy(readJson(GOOGLE_KEY), 'google', 'sub'),
    asLegacy(readJson(YANDEX_KEY), 'yandex', 'id'),
  ]
  for (const account of stored) {
    if (!account) continue
    const key = `${account.provider}:${account.id}`
    if (!merged.has(key)) merged.set(key, account)
  }
  return [...merged.values()]
}

export function rememberDeviceAccount(account: DeviceAccount) {
  const next = [
    account,
    ...listDeviceAccounts().filter((item) => item.provider !== account.provider || item.id !== account.id),
  ].slice(0, LIMIT)
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(next))
  } catch {
    /* private mode */
  }
}
