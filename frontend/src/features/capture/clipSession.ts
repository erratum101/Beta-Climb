export type ClipSession = {
  draftId: string
  idempotencyKey: string
  href: string
  expiresAt: number
  start: number
  end: number
  position: number
  backgroundIndex: number | null
}

function storageKey() {
  const profile = localStorage.getItem('beta-climb.profile-id')
  return profile && 'beta-climb.clip.v1:' + profile
}

export function readClipSession(href: string): ClipSession | null {
  try {
    const key = storageKey()
    if (!key) return null
    const saved: ClipSession | null = JSON.parse(localStorage.getItem(key) || 'null')
    if (!saved) return null
    if (typeof saved.draftId !== 'string' || !saved.draftId ||
        typeof saved.idempotencyKey !== 'string' || !saved.idempotencyKey ||
        ![saved.start, saved.end, saved.position, saved.expiresAt].every(Number.isFinite) ||
        saved.expiresAt <= Date.now() || saved.start < 0 || saved.end <= saved.start ||
        ![null, 0, 1, 2].includes(saved.backgroundIndex)) {
      localStorage.removeItem(key)
      return null
    }
    return saved.href === href ? saved : null
  } catch {
    return null
  }
}

export function saveClipSession(session: ClipSession) {
  try {
    const key = storageKey()
    if (key) localStorage.setItem(key, JSON.stringify(session))
  } catch { /* The editor also works without persistent storage. */ }
}

export function clearClipSession() {
  try {
    const key = storageKey()
    if (key) localStorage.removeItem(key)
  } catch { /* Storage may be disabled. */ }
}
