import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Flag, Mountain, Route } from 'lucide-react'
import { dayKey, groupByDay, plural } from '../entities/attempt'
import { useBook, status } from '../features/community/model'
import { AttemptRow, Segment, WallRow } from '../features/community/Kit'

export function HistoryPage() {
  const [period, choose] = useState(0)
  const { sorted, catalog, entries, links } = useBook()
  const length = [7, 30, 12][period]
  const dates = Array.from({ length }, (_, i) => {
    const date = new Date()
    const offset = i - length + 1
    date.setHours(0, 0, 0, 0)
    if (period === 2) date.setMonth(date.getMonth() + offset, 1)
    else date.setDate(date.getDate() + offset)
    return date
  })
  const data = sorted.filter((a) => new Date(a.createdAt) >= dates[0])
  const counts = dates.map(
    (d, i) =>
      data.filter((a) => new Date(a.createdAt) >= d && (!dates[i + 1] || new Date(a.createdAt) < dates[i + 1]))
        .length,
  )
  const peak = Math.max(1, ...counts)
  const projects = catalog.filter(
    (w) => data.some((a) => links[a.id] === w.id) && status(entries(w)) === 'В работе',
  )
  const tops = data.filter((a) => a.result === 'sent')
  const grades = new Map<string, number>()
  for (const a of data) {
    const grade = a.gradeLabel || catalog.find((w) => w.id === links[a.id])?.grade
    if (grade) grades.set(grade, (grades.get(grade) || 0) + 1)
  }
  const [all, showAll] = useState(false)
  const label = (d: Date) =>
    d.toLocaleDateString('ru-RU', period === 2 ? { month: 'short' } : { day: 'numeric', month: 'short' })
  return (
    <main className="screen bc">
      <h1>Прогресс</h1>
      <Segment options={['Неделя', 'Месяц', 'Год']} index={period} select={choose} />
      <div className="bc-stats">
        <div>
          <CalendarDays />
          {new Set(data.map((a) => dayKey(a.createdAt))).size}
          <small>Дни лазания</small>
        </div>
        <div>
          <Route />
          {data.length}
          <small>Попытки</small>
        </div>
        <div>
          <Flag />
          {tops.length}
          <small>Пройдено</small>
        </div>
        <div>
          <Mountain />
          {projects.length}
          <small>Проекты</small>
        </div>
      </div>
      <div className="bc-chart">
        <h2>Попытки</h2>
        {data.length ? (
          <>
            <small>
              Максимум за {period === 2 ? 'месяц' : 'день'} · {peak}
            </small>
            <div className="bc-bars">
              {counts.map((n, i) => (
                <span
                  key={i}
                  title={label(dates[i]) + ' · ' + n}
                  style={{ height: Math.max(5, (100 * n) / peak) + '%' }}
                  data-hot={n === peak}
                />
              ))}
            </div>
            <div className="bc-row">
              <small>{label(dates[0])}</small>
              <small>{label(dates.at(-1)!)}</small>
            </div>
          </>
        ) : (
          <p>За этот период попыток пока нет.</p>
        )}
      </div>
      {!data.length && (
        <Link className="bc-action" to="/attempt/new">
          Добавить запись
        </Link>
      )}
      {grades.size > 0 && (
        <section>
          <h2>По категориям</h2>
          {[...grades].sort().map(([g, n]) => (
            <div className="bc-row bc-meter" key={g}>
              {g}
              <progress value={n} max={data.length} />
              {n}
            </div>
          ))}
        </section>
      )}
      {!!projects.length && (
        <section>
          <h2>В работе</h2>
          {projects.map((w) => (
            <WallRow key={w.id} wall={w} />
          ))}
        </section>
      )}
      {!!sorted.length && (
        <div className="bc-row">
          <h2>История</h2>
          <button onClick={() => showAll(!all)}>{all ? 'За период' : 'За всё время'}</button>
        </div>
      )}
      {groupByDay(all ? sorted : data).map((group) => (
        <section key={group.key}>
          <div className="bc-row">
            <strong>{group.label}</strong>
            <small>{plural(group.attempts.length, 'попытка', 'попытки', 'попыток')}</small>
          </div>
          {group.attempts.map((a) => (
            <AttemptRow a={a} key={a.id} />
          ))}
        </section>
      ))}
    </main>
  )
}
