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
export type Reply = { id: string; text: string; created?: number; parent?: string; edited?: boolean; liked?: boolean }
export type RouteNotes = { grade: string; points: { x: number; y: number }[] }
type Notebook = {
  notes?: Record<string, RouteNotes>
  walls: Wall[]
  links: Record<string, string>
  flags: string[]
  replies: Record<string, Reply[]>
  posts: Publication[]
  recent?: string[]
  place?: string
  read?: string[]
  joinedAt?: Record<string, number>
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
    if (!raw) return empty
    const book: Notebook = { ...empty, ...JSON.parse(raw) }
    // Older notebooks stored plain strings. Stable ids keep replies attached after edits.
    for (const [post, messages] of Object.entries(book.replies)) {
      book.replies[post] = messages.map((message, index) => typeof message === 'string'
        ? { id: 'legacy-' + index, text: message }
        : message)
    }
    return book
  } catch {
    return empty
  }
}
export function updateBook(change: (book: Notebook) => Notebook) {
  try {
    localStorage.setItem(key(), JSON.stringify(change(parse(snapshot()))))
    window.dispatchEvent(new Event(eventName))
    return true
  } catch {
    window.alert('Не удалось сохранить изменения. Проверь свободное место и доступ к хранилищу браузера.')
    return false
  }
}
export function linkAttempt(id: string, wall: string) {
  return updateBook((b) => ({ ...b, links: { ...b.links, [id]: wall } }))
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
  const catalog = useMemo(() => [...book.walls, ...community], [book.walls])
  const sorted = useMemo(() => attempts.map(a => {
    const grade = book.notes?.[a.id]?.grade?.trim() || a.gradeLabel || catalog.find(w => w.id === book.links[a.id])?.grade
    return grade ? { ...a, gradeLabel: grade } : a
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [attempts, book, catalog])
  const entries = (wall: Wall) => sorted.filter((a) => book.links[a.id] === wall.id)
  return { ...book, sorted, entries, catalog }
}
export function status(entries: Attempt[]) {
  return entries.some((a) => a.result === 'sent') ? 'Пройдена' : entries.length ? 'В работе' : 'В планах'
}
