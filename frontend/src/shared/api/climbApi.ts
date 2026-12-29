import { endpoints } from './endpoints'
import type { AthleteProfile, Attempt, ClimbApi, CreateAttemptInput } from './types'

const PROFILE_ID_KEY = 'beta-climb.profile-id'

interface SavedProfile {
  id: string
  profile: AthleteProfile
}

async function request(url: string, options?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { credentials: 'same-origin', ...options })
  } catch {
    throw new Error('Не удалось связаться с сервером. Проверь соединение и попробуй ещё раз.')
  }
}

function forProfile(url: string, profileId: string) {
  return `${url}?${new URLSearchParams({ profileId })}`
}

export async function uploadSizeLimit(signal: AbortSignal): Promise<number> {
  const response = await request(endpoints.attempts + '/max-file-bytes', { signal })
  if (!response.ok) throw new Error('Не удалось проверить лимит загрузки.')
  const limit: unknown = await response.json()
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit)) throw new Error('Не удалось проверить лимит загрузки.')
  return limit
}

export function attemptMediaUrl(id: string) {
  const profileId = localStorage.getItem(PROFILE_ID_KEY)
  return profileId ? forProfile(`${endpoints.attempt(id)}/media`, profileId) : undefined
}

export class DraftUnavailable extends Error {}

export async function prepareDraft(
  input: CreateAttemptInput, signal: AbortSignal, onUploaded: (id: string) => void,
) {
  const profileId = localStorage.getItem(PROFILE_ID_KEY)
  if (!profileId) throw new Error('Для загрузки видео нужен профиль.')
  let id = input.draftId
  if (input.file) {
    const body = new FormData()
    body.append('profileId', profileId)
    body.append('file', input.file)
    const response = await request(endpoints.attempts + '/drafts', {
      method: 'POST', headers: { 'Idempotency-Key': input.idempotencyKey }, body, signal,
    })
    if (response.status === 413) throw new Error('Видео слишком большое. Выбери более короткую запись.')
    if (!response.ok) throw new Error('Не удалось загрузить видео для подготовки. Повтори попытку.')
    const draft: Attempt = await response.json()
    id = draft.id
  }
  signal.throwIfAborted()
  if (!id) throw new DraftUnavailable('Черновик недоступен. Выбери видео заново.')
  onUploaded(id)
  const url = forProfile(endpoints.attempt(id), profileId)
  const deadline = Date.now() + 10 * 60_000
  while (Date.now() < deadline) {
    const response = await request(url, { signal, cache: 'no-store' })
    if (response.status === 404 || response.status === 410) {
      throw new DraftUnavailable('Черновик больше недоступен. Выбери видео заново.')
    }
    if (!response.ok) throw new Error('Не удалось получить подготовленное видео. Повтори попытку.')
    const draft: Attempt = await response.json()
    if (draft.status === 'failed' || draft.status === 'rejected') {
      throw new DraftUnavailable(draft.rejectReason || 'Сервер не смог преобразовать видео.')
    }
    if (draft.routeName != null) {
      throw new DraftUnavailable('Эта попытка уже сохранена. Выбери другое видео.')
    }
    // The media endpoint serves the original until the worker publishes both files.
    if (draft.thumbnailUrl && draft.mediaUrl) {
      const [media, samples] = await Promise.all([
        request(draft.mediaUrl, { signal, cache: 'no-store' }),
        request(draft.thumbnailUrl, { signal, cache: 'no-store' }),
      ])
      if (!media.ok) throw new Error('Не удалось открыть подготовленное видео.')
      if (!samples.ok) throw new Error('Не удалось загрузить контрольные кадры. Повтори проверку.')
      const [video, sheet] = await Promise.all([media.blob(), samples.blob()])
      return { video, sheet, expiresAt: Date.parse(draft.createdAt) + 24 * 60 * 60_000 }
    }
    await new Promise(resolve => setTimeout(resolve, 1500))
    signal.throwIfAborted()
  }
  throw new Error('Сервер ещё готовит видео. Повтори проверку, загружать файл заново не нужно.')
}

export const climbApi: ClimbApi = {
  rememberProfile(id) {
    localStorage.setItem(PROFILE_ID_KEY, id)
  },
  async getProfile() {
    const id = localStorage.getItem(PROFILE_ID_KEY)
    if (!id) return null
    const response = await request(endpoints.profile(id))
    if (response.status === 404) {
      localStorage.removeItem(PROFILE_ID_KEY)
      return null
    }
    if (!response.ok) throw new Error('Не удалось загрузить профиль. Попробуй ещё раз.')
    const saved: SavedProfile = await response.json()
    return saved.profile
  },
  async saveProfile(profile) {
    const id = localStorage.getItem(PROFILE_ID_KEY)
    const response = await request(id ? endpoints.profile(id) : endpoints.profiles, {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
    })
    if (!response.ok) {
      throw new Error(response.status === 400
        ? 'Проверь данные профиля и попробуй ещё раз.'
        : 'Не удалось сохранить профиль. Попробуй ещё раз.')
    }
    const saved: SavedProfile = await response.json()
    localStorage.setItem(PROFILE_ID_KEY, saved.id)
  },
  async reset() {
    localStorage.removeItem(PROFILE_ID_KEY)
  },
  async listAttempts() {
    const id = localStorage.getItem(PROFILE_ID_KEY)
    if (!id) return []
    const response = await request(forProfile(endpoints.attempts, id))
    if (!response.ok) throw new Error('Не удалось загрузить историю попыток.')
    return response.json()
  },
  async getAttempt(id) {
    const profileId = localStorage.getItem(PROFILE_ID_KEY)
    if (!profileId) return null
    const response = await request(forProfile(endpoints.attempt(id), profileId))
    if (response.status === 404) return null
    if (!response.ok) throw new Error('Не удалось обновить разбор.')
    return response.json()
  },
  async createAttempt({ file, draftId, idempotencyKey, durationSec, trim, confirmedRoute, onUploadProgress }) {
    const profileId = localStorage.getItem(PROFILE_ID_KEY)
    if (!profileId) throw new Error('Для загрузки видео нужен профиль.')
    const body = new FormData()
    body.append('profileId', profileId)
    if (file) body.append('file', file)
    if (confirmedRoute) {
      body.append('confirmedRoute', new Blob([JSON.stringify(confirmedRoute)], { type: 'application/json' }))
    }
    if (durationSec && Number.isFinite(durationSec)) body.append('durationSec', String(durationSec))
    if (trim && trim.end > trim.start) {
      body.append('trimStartSec', String(trim.start))
      body.append('trimEndSec', String(trim.end))
    }
    // XHR exposes multipart upload progress, unlike fetch in the browser.
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      const connectionError = () => reject(new Error('Не удалось связаться с сервером. Проверь соединение и попробуй ещё раз.'))
      xhr.open('POST', draftId ? endpoints.attempt(draftId) + '/confirm' : endpoints.attempts)
      xhr.setRequestHeader('Idempotency-Key', idempotencyKey)
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) {
          onUploadProgress?.(Math.min(99, Math.floor(event.loaded / event.total * 100)))
        }
      }
      xhr.upload.onload = () => onUploadProgress?.(100)
      xhr.onerror = connectionError
      xhr.onabort = connectionError
      xhr.ontimeout = connectionError
      xhr.onload = () => {
        if (xhr.status === 409) return reject(new Error('Черновик недоступен. Выбери видео заново.'))
        if (xhr.status === 413) return reject(new Error('Видео слишком большое. Выбери более короткую запись.'))
        if ([400, 415, 422].includes(xhr.status)) return reject(new Error('Сервер не принял файл. Проверь, что выбрано видео попытки.'))
        if (xhr.status < 200 || xhr.status >= 300) return reject(new Error('Загрузить видео не удалось. Попробуй ещё раз.'))
        try {
          resolve(JSON.parse(xhr.responseText))
        } catch {
          reject(new Error('Не удалось прочитать ответ сервера. Попробуй ещё раз.'))
        }
      }
      xhr.send(body)
    })
  },
}
