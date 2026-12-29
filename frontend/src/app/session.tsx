import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { climbApi } from '../shared/api'
import { readClientKind } from '../shared/clientKind'
import type { AthleteProfile, Attempt, CreateAttemptInput } from '../shared/api'
import { clipOf } from '../entities/attempt'

interface SessionValue {
  ready: boolean
  profile: AthleteProfile | null
  attempts: Attempt[]
  night: boolean
  setNight: (next: boolean | ((current: boolean) => boolean)) => void
  saveProfile: (profile: AthleteProfile) => Promise<void>
  openAccount: (profileId: string) => Promise<void>
  startAttempt: (input: CreateAttemptInput) => Promise<Attempt>
  statusError: boolean
  resetLocal: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

const SESSION_CACHE = 'beta-climb.loaded-session.v1'

function readLoadedSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE)
    if (!raw) return null
    const saved = JSON.parse(raw) as Pick<SessionValue, 'profile' | 'attempts'> & { id: string | null }
    return saved.id === localStorage.getItem('beta-climb.profile-id') && Array.isArray(saved.attempts) ? saved : null
  } catch {
    return null
  }
}

const THEME_KEY = 'beta-climb.theme'
const THEME_SET_KEY = 'beta-climb.theme-set'
const THEME_SYSTEM_KEY = 'beta-climb.theme-system'

function readStoredNight(): boolean | null {
  try {
    if (localStorage.getItem(THEME_SET_KEY) !== '1') return null
    const stored = localStorage.getItem(THEME_KEY)
    if (stored === 'dark') return true
    if (stored === 'light') return false
  } catch {
    return null
  }
  return null
}

function persistNight(on: boolean) {
  try {
    localStorage.setItem(THEME_SET_KEY, '1')
    localStorage.setItem(THEME_KEY, on ? 'dark' : 'light')
  } catch {
    /* private mode */
  }
}

function systemNight(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function rememberSystem(on: boolean) {
  try {
    localStorage.setItem(THEME_SYSTEM_KEY, on ? 'dark' : 'light')
  } catch {
    /* private mode */
  }
}

function clearNightOverride() {
  try {
    localStorage.removeItem(THEME_SET_KEY)
    localStorage.removeItem(THEME_KEY)
  } catch {
    /* private mode */
  }
}

function readNightPreference(): boolean {
  const system = systemNight()
  const systemValue = system ? 'dark' : 'light'
  let seen: string | null = null
  try {
    seen = localStorage.getItem(THEME_SYSTEM_KEY)
  } catch {
    seen = null
  }
  rememberSystem(system)
  const stored = readStoredNight()
  if (stored != null && (seen == null || seen === systemValue)) return stored
  clearNightOverride()
  return system
}

function channel(value: number) {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function chromeLuminance(color: string) {
  const match = color.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
  if (!match) return 1
  const r = channel(Number(match[1]))
  const g = channel(Number(match[2]))
  const b = channel(Number(match[3]))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** iOS красит блюр под часами по цвету документа. Светлый или тёмный материал берётся из яркости этого цвета, не из темы. */
export function syncStatusChrome() {
  const root = document.documentElement
  root.style.removeProperty('--chrome')
  document.querySelectorAll('meta[name="color-scheme"]').forEach((node) => node.remove())
  if (readClientKind() === 'desktop') {
    root.style.colorScheme = 'normal'
    return
  }
  const color = getComputedStyle(root).backgroundColor
  root.style.colorScheme = chromeLuminance(color) < 0.22 ? 'dark' : 'light'
  const theme = document.querySelector('meta[name="theme-color"]')
  if (theme && color) theme.setAttribute('content', color)
}

function applyNightTheme(on: boolean) {
  const root = document.documentElement
  root.classList.toggle('is-night', on)
  root.classList.toggle('is-light', !on)
  root.classList.remove('is-boot-dark')
  if (!root.classList.contains('is-landing-menu')) {
    document.querySelectorAll('meta[name="theme-color"]').forEach((node) => node.remove())
  }
  syncStatusChrome()
}

export function syncDocumentChrome() {
  applyNightTheme(document.documentElement.classList.contains('is-night'))
}

function releaseCover(url?: string) {
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
}

function withOpeningCover(attempt: Attempt, frame?: Blob): Attempt {
  if (attempt.thumbnailUrl || !frame) return attempt
  return { ...attempt, thumbnailUrl: URL.createObjectURL(frame) }
}

function mergeCover(previous: Attempt, next: Attempt): Attempt {
  const local = previous.thumbnailUrl?.startsWith('blob:') ? previous.thumbnailUrl : ''
  if (!local) return next
  if (next.thumbnailUrl) {
    releaseCover(local)
    return next
  }
  return { ...next, thumbnailUrl: local }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const location = useLocation()
  const [loaded] = useState(readLoadedSession)
  const [ready, setReady] = useState(!!loaded)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [profile, setProfile] = useState<AthleteProfile | null>(loaded?.profile ?? null)
  const [attempts, setAttempts] = useState<Attempt[]>(loaded?.attempts ?? [])
  useEffect(() => {
    if (!ready) return
    try {
      const id = localStorage.getItem('beta-climb.profile-id')
      sessionStorage.setItem(SESSION_CACHE, JSON.stringify({ id, profile, attempts },
        (_, value) => typeof value === 'string' && value.startsWith('blob:') ? undefined : value))
    } catch { /* Storage may be unavailable. */ }
  }, [ready, profile, attempts])
  const [statusError, setStatusError] = useState(false)
  const [night, setNightState] = useState(() => {
    const on = readNightPreference()
    applyNightTheme(on)
    return on
  })
  const nightRef = useRef(night)
  nightRef.current = night

  useLayoutEffect(() => {
    applyNightTheme(night)
  }, [night, location.pathname])

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    let lastSystem = query.matches
    const onChange = () => {
      const next = query.matches
      if (next === lastSystem) return
      lastSystem = next
      clearNightOverride()
      rememberSystem(next)
      nightRef.current = next
      setNightState(next)
    }
    query.addEventListener('change', onChange)
    document.addEventListener('visibilitychange', onChange)
    window.addEventListener('pageshow', onChange)
    return () => {
      query.removeEventListener('change', onChange)
      document.removeEventListener('visibilitychange', onChange)
      window.removeEventListener('pageshow', onChange)
    }
  }, [])

  useEffect(() => {
    let alive = true
    const refresh = async () => {
      try {
        const nextProfile = await climbApi.getProfile()
        const nextAttempts = nextProfile ? await climbApi.listAttempts() : []
        if (!alive) return
        setProfile(current => loaded && current !== loaded.profile ? current : nextProfile)
        setAttempts(current => loaded && current !== loaded.attempts ? current : nextAttempts.map(clipOf))
        setLoadError(null)
        setReady(true)
      } catch (error) {
        if (alive && !loaded) setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить данные.')
      }
    }
    void refresh()
    return () => {
      alive = false
    }
  }, [])

  const pending = attempts.filter((attempt) => attempt.status === 'processing').map((attempt) => attempt.id).join(',')
  useEffect(() => {
    setStatusError(false)
    if (!pending) return
    let active = true
    let timer: number
    async function poll() {
      const results = await Promise.allSettled(pending.split(',').map((id) => climbApi.getAttempt(id)))
      if (!active) return
      setStatusError(results.some((result) => result.status === 'rejected'))
      const updates = new Map<string, Attempt | null>()
      const ids = pending.split(',')
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') updates.set(ids[index], result.value ? clipOf(result.value) : result.value)
      })
      setAttempts((items) => items.flatMap((item) => {
        if (!updates.has(item.id)) return item
        const next = updates.get(item.id)
        if (!next) {
          releaseCover(item.thumbnailUrl)
          return []
        }
        return mergeCover(item, next)
      }))
      timer = window.setTimeout(poll, 2500)
    }
    timer = window.setTimeout(poll, 2000)
    return () => { active = false; window.clearTimeout(timer) }
  }, [pending])

  const value: SessionValue = {
    ready,
    profile,
    attempts,
    night,
    setNight: (next) => {
      const nextNight = typeof next === 'function' ? next(nightRef.current) : next
      nightRef.current = nextNight
      persistNight(nextNight)
      setNightState(nextNight)
    },
    saveProfile: async (next) => {
      const saved = { ...next, nickname: next.nickname.trim() }
      await climbApi.saveProfile(saved)
      if (!profile) setAttempts((await climbApi.listAttempts()).map(clipOf))
      setProfile(saved)
    },
    openAccount: async (profileId) => {
      climbApi.rememberProfile(profileId)
      const nextProfile = await climbApi.getProfile()
      if (!nextProfile) throw new Error('Не удалось открыть профиль.')
      setProfile(nextProfile)
      setAttempts((await climbApi.listAttempts()).map(clipOf))
      setReady(true)
    },
    startAttempt: async (input) => {
      const attempt = await climbApi.createAttempt(input)
      const clipped = withOpeningCover(clipOf(attempt), input.frame)
      setAttempts((items) => [clipped, ...items.filter((item) => item.id !== clipped.id)])
      return clipped
    },
    statusError,
    resetLocal: async () => {
      await climbApi.reset()
      setProfile(null)
      setAttempts([])
    },
  }

  return (
    <SessionContext.Provider value={value}>
      {loadError ? (
        <div className="screen screen-center">
          <p role="alert">{loadError}</p>
          <button className="btn btn-light" onClick={() => window.location.reload()}>Попробовать снова</button>
        </div>
      ) : children}
    </SessionContext.Provider>
  )
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('SessionProvider отсутствует')
  return value
}
