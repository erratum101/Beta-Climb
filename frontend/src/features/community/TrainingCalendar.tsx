import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { dayKey, plural } from '../../entities/attempt'
import type { Attempt } from '../../shared/api'
import { AttemptRow, Sheet } from './Kit'
import { calendarMonth } from './statistics'

export type CalendarData = { data: Attempt[]; startDate: Date; endDate: Date }
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

export function TrainingCalendar({ data, startDate, endDate, active }: CalendarData & { active: boolean }) {
  const [offset, setOffset] = useState(0)
  const [selected, select] = useState<Date>()
  const { first, firstColumn, dates } = calendarMonth(endDate, offset)
  const canBrowse = first > startDate || offset !== 0
  const today = dayKey(endDate.toISOString())
  const sessions = new Map<string, Attempt[]>()
  for (const attempt of data) {
    const key = dayKey(attempt.createdAt)
    if (!sessions.has(key)) sessions.set(key, [])
    sessions.get(key)!.push(attempt)
  }
  const attempts = selected && sessions.get(dayKey(selected.toISOString()))
  return (
    <>
      <div className="bc-row calendar-month">
        {!canBrowse ? <CalendarDays /> : (
          <button aria-label="Предыдущий месяц" disabled={first <= startDate} onClick={() => setOffset(offset - 1)}>
            <ChevronLeft size={18} />
          </button>
        )}
        <h2 className="bc-grow" aria-live="polite">{first.toLocaleDateString('ru', { month: 'long' })} {first.getFullYear()}</h2>
        {canBrowse && (
          <button aria-label="Следующий месяц" disabled={offset === 0} onClick={() => setOffset(offset + 1)}>
            <ChevronRight size={18} />
          </button>
        )}
        <strong aria-label={plural(sessions.size, 'день', 'дня', 'дней') + ' за период'}>{sessions.size}</strong>
      </div>
      <div className="calendar-grid" key={offset}>
        {weekdays.map(name => <small key={name}>{name}</small>)}
        {dates.map((date, index) => {
          const key = dayKey(date.toISOString())
          const count = sessions.get(key)?.length ?? 0
          const style = index === 0 ? { gridColumnStart: firstColumn } : undefined
          const current = key === today ? 'date' : undefined
          return count ? (
            <button key={key} style={style} aria-current={current} onClick={() => select(date)}
              aria-label={date.toLocaleDateString('ru', { day: 'numeric', month: 'long' }) + ' · ' +
                plural(count, 'попытка', 'попытки', 'попыток')}>
              {index + 1}
            </button>
          ) : (
            <span key={key} style={style} aria-current={current} data-outside={date < startDate || date > endDate}>
              {index + 1}
            </span>
          )
        })}
      </div>
      {active && selected && attempts && (
        <Sheet close={() => select(undefined)}
          title={selected.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })}>
          <section>
            <h3>{plural(attempts.length, 'попытка', 'попытки', 'попыток')}</h3>
            {attempts.map(a => <AttemptRow key={a.id} a={a} />)}
          </section>
        </Sheet>
      )}
    </>
  )
}
