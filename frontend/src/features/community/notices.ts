import { attemptHref, attemptStatusLabel } from '../../entities/attempt'
import { updateBook, useBook } from './model'

export const activities = [
  { title: 'Встреча на Севере', detail: 'По субботам в 12:00 · Боулдеринг', tab: 'events' },
  { title: 'Вечер на скалодроме', detail: 'По пятницам в 19:00 · Свободное лазание', tab: 'events' },
  { title: 'Неделя на стене', detail: 'Три тренировки за семь дней', tab: 'challenges' },
  { title: 'Пять новых трасс', detail: 'Попробуй пять разных трасс с друзьями', tab: 'challenges' },
]

export function join(title: string) {
  const flag = 'join:' + title
  updateBook(b => {
    const leaving = b.flags.includes(flag)
    return {
      ...b,
      flags: leaving ? b.flags.filter(f => f !== flag) : [...b.flags, flag],
      joinedAt: { ...b.joinedAt, [title]: Date.now() },
      read: b.read?.filter(id => id !== flag),
    }
  })
}

export function useNotices() {
  const { sorted, catalog, links, flags, read = [], joinedAt } = useBook()
  const analyses = sorted.map(a => ({
    id: 'attempt:' + a.id + ':' + a.status,
    title: a.status === 'ready' ? 'Разбор готов' : attemptStatusLabel(a),
    detail: [catalog.find(w => w.id === links[a.id])?.name, a.fileName].filter(Boolean).join(' · '),
    time: Date.parse(a.createdAt),
    href: attemptHref(a),
    type: a.status,
  }))
  const events = activities.filter(item => flags.includes('join:' + item.title)).map(item => ({
    id: 'join:' + item.title,
    title: item.title,
    detail: item.detail,
    time: joinedAt?.[item.title] ?? 0,
    href: '/home?tab=' + item.tab,
    type: item.tab,
  }))
  const notices = [...analyses, ...events].sort((a, b) => b.time - a.time)
  const unread = notices.filter(n => !read.includes(n.id))
  function mark(ids: string[]) {
    updateBook(b => ({ ...b, read: Array.from(new Set([...(b.read ?? []), ...ids])) }))
  }
  return { notices, unread, mark }
}
