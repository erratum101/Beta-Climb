const AVATAR_KEY = 'beta-climb.avatar'

export function readAvatar(): string | null {
  try {
    return localStorage.getItem(AVATAR_KEY)
  } catch {
    return null
  }
}

export function storeAvatar(value: string | null) {
  try {
    if (value) localStorage.setItem(AVATAR_KEY, value)
    else localStorage.removeItem(AVATAR_KEY)
  } catch {
    /* private mode or quota */
  }
}
