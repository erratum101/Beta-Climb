import { dayKey } from '../../entities/attempt.ts'
import type { Attempt } from '../../shared/api'

export function summary(data: Attempt[]) {
  const sent = data.filter(a => a.result === 'sent').length
  const failed = data.filter(a => a.result === 'failed').length
  const seconds = data.reduce((n, a) => n + (a.durationSec || 0), 0)
  return {
    days: new Set(data.map(a => dayKey(a.createdAt))).size,
    sent, failed,
    unknown: data.length - sent - failed,
    rate: sent + failed ? Math.round(100 * sent / (sent + failed)) + '%' : '—',
    seconds,
  }
}

export function duration(seconds: number) {
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  if (minutes >= 60) return Math.floor(minutes / 60) + ' ч' + (minutes % 60 ? ' ' + minutes % 60 + ' мин' : '')
  if (!minutes) return total + ' с'
  return minutes + ' мин' + (total % 60 ? ' ' + total % 60 + ' с' : '')
}

export const levels = [
  { min: 0, name: 'Старт' },
  { min: 20, name: 'Набор высоты' },
  { min: 40, name: 'Уверенный ход' },
  { min: 60, name: 'Высокий темп' },
  { min: 80, name: 'Вершина' },
]

export function climbingScore(data: Attempt[], links: Record<string, string>) {
  const { sent, failed } = summary(data)
  const known = sent + failed
  const routes = new Set<string>()
  const completed = new Set<string>()
  for (const a of data) {
    const id = links[a.id]
    if (!id || (a.result !== 'sent' && a.result !== 'failed')) continue
    routes.add(id)
    if (a.result === 'sent') completed.add(id)
  }
  // Count each route once, even when it took several attempts to finish.
  const success = known ? sent / known : 0
  const score = !known ? null : Math.round(routes.size
    ? 60 * success + 40 * completed.size / routes.size
    : 100 * success)
  const level = score === null ? -1 : levels.findLastIndex(l => score >= l.min)
  return { score, level, sent, known, completed: completed.size, routes: routes.size }
}

// Use calendar boundaries in the athlete's time zone, including days with a DST change.
export type Period = 'day' | 'week' | 'month' | 'year'
export function trainingPeriod(sorted: Attempt[], period: Period, now = new Date()) {
  if (period === 'day') {
    const today = new Date(now)
    today.setHours(0, 0, 0, 0)
    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)
    const data = sorted.filter(a => new Date(a.createdAt) >= today && new Date(a.createdAt) <= now)
    const previous = sorted.filter(a => new Date(a.createdAt) >= yesterday && new Date(a.createdAt) < today)
    const buckets = Array.from({ length: 24 }, (): Attempt[] => [])
    for (const a of data) buckets[new Date(a.createdAt).getHours()].push(a)
    const labels = buckets.map((_, hour) => String(hour).padStart(2, '0') + ':00')
    return { data, previous, buckets, labels, unit: 'час', startDate: today, endDate: now }
  }
  const length = { week: 7, month: 30, year: 12 }[period]
  const start = (offset: number) => {
    const d = new Date(now)
    d.setHours(0, 0, 0, 0)
    if (period === 'year') d.setMonth(d.getMonth() + offset, 1)
    else d.setDate(d.getDate() + offset)
    return d
  }
  const dates = Array.from({ length }, (_, i) => start(i - length + 1))
  const prior = start(1 - length * 2)
  const data = sorted.filter(a => new Date(a.createdAt) >= dates[0] && new Date(a.createdAt) <= now)
  const previous = sorted.filter(a => new Date(a.createdAt) >= prior && new Date(a.createdAt) < dates[0])
  const buckets = dates.map((d, i) => data.filter(a => {
    const at = new Date(a.createdAt)
    return at >= d && (!dates[i + 1] || at < dates[i + 1])
  }))
  const labels = dates.map(d => d.toLocaleDateString('ru-RU',
    period === 'year' ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' }))
  return { data, previous, buckets, labels, unit: period === 'year' ? 'месяц' : 'день', startDate: dates[0], endDate: now }
}

export function calendarMonth(endDate: Date, offset: number) {
  const first = new Date(endDate.getFullYear(), endDate.getMonth() + offset, 1)
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return {
    first,
    firstColumn: (first.getDay() + 6) % 7 + 1,
    dates: Array.from({ length: days }, (_, i) => new Date(first.getFullYear(), first.getMonth(), i + 1)),
  }
}
