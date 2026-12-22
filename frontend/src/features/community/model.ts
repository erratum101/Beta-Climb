import { useMemo, useSyncExternalStore } from 'react'
import { useSession } from '../../app/session'
import type { Attempt } from '../../shared/api'

export type Wall = {
  id: string
  name: string
  gym: string
  grade: string
  discipline: string
  terrain: string
  angle: string
  color: string
  photo?: string
}

export const community: Wall[] = [
  {
    id: 'sun',
    name: 'Солнечный кант',
    gym: 'Север',
    grade: '6B+',
    discipline: 'Боулдеринг',
    terrain: 'Нависание',
    angle: '25°',
    color: 'Оранжевый',
    photo: '/climbing/sun.webp',
  },
  {
    id: 'pine',
    name: 'Сосновый бор',
    gym: 'Карелия',
    grade: '6A',
    discipline: 'Боулдеринг',
    terrain: 'Вертикаль',
    angle: '0°',
    color: 'Скала',
    photo: '/climbing/pine.webp',
  },
  {
    id: 'wave',
    name: 'Синяя волна',
    gym: 'Север',
    grade: '7A',
    discipline: 'Боулдеринг',
    terrain: 'Плита',
    angle: '−5°',
    color: 'Синий',
    photo: '/climbing/wave.webp',
  },
  {
    id: 'sea',
    name: 'Морской бриз',
    gym: 'Крым',
    grade: '6c',
    discipline: 'Трудность',
    terrain: 'Нависание',
    angle: '10°',
    color: 'Скала',
    photo: '/climbing/sea.webp',
  },
]

export const authors = ['Максим Орлов', 'Анна Волкова', 'Лиза Соколова', 'Илья Миронов']
export const portrait = (i: number) => '/climbing/face' + i + '.webp'
export const routePath = (id: string) => '/climbs/' + encodeURIComponent(id)
export const photoOf = (wall: Wall, entries: Attempt[]) =>
  entries.find((a) => a.thumbnailUrl)?.thumbnailUrl || wall.photo

export type Publication = { id: string; caption: string; attempt: string; created: number }
type Notebook = {
  walls: Wall[]
  links: Record<string, string>
  flags: string[]
  replies: Record<string, string[]>
  posts: Publication[]
}
const empty: Notebook = { walls: [], links: {}, flags: [], replies: {}, posts: [] }
const eventName = 'beta-climb-notebook'
function subscribe(update: () => void) {
  window.addEventListener(eventName, update)
  window.addEventListener('storage', update)
  return () => {
    window.removeEventListener(eventName, update)
    window.removeEventListener('storage', update)
  }
}
function key() {
  return 'beta-climb.notebook.' + localStorage.getItem('beta-climb.profile-id')
}
function snapshot() {
  try {
    return localStorage.getItem(key())
  } catch {
    return null
  }
}
function parse(raw: string | null): Notebook {
  try {
    return raw ? JSON.parse(raw) : empty
  } catch {
    return empty
  }
}
export function updateBook(change: (book: Notebook) => Notebook) {
  try {
    localStorage.setItem(key(), JSON.stringify(change(parse(snapshot()))))
    window.dispatchEvent(new Event(eventName))
  } catch {
    window.alert('Не удалось сохранить изменения. Проверь свободное место и доступ к хранилищу браузера.')
  }
}
export function linkAttempt(id: string, wall: string) {
  updateBook((b) => ({ ...b, links: { ...b.links, [id]: wall } }))
}
export function toggle(flag: string) {
  updateBook((b) => ({
    ...b,
    flags: b.flags.includes(flag) ? b.flags.filter((x) => x !== flag) : [...b.flags, flag],
  }))
}
export function useBook() {
  const { attempts } = useSession()
  const raw = useSyncExternalStore(subscribe, snapshot)
  const book = useMemo(() => parse(raw), [raw])
  const sorted = useMemo(() => [...attempts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [attempts])
  const entries = (wall: Wall) => sorted.filter((a) => book.links[a.id] === wall.id)
  return { ...book, sorted, entries, catalog: [...book.walls, ...community] }
}
export function status(entries: Attempt[]) {
  return entries.some((a) => a.result === 'sent') ? 'Пройдена' : entries.length ? 'В работе' : 'В планах'
}
