import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, Timer, ChevronRight } from 'lucide-react'
import type { Attempt } from '../shared/api'
import { groupByDay, plural } from '../entities/attempt'
import { useBook, status } from '../features/community/model'
import { climbingScore, duration, summary, trainingPeriod, type Period } from '../features/community/statistics'
import { ScoreChart, type Score } from '../features/community/ScoreChart'
import { TrainingCalendar, type CalendarData } from '../features/community/TrainingCalendar'
import { DISCIPLINE_OPTIONS } from '../entities/profile'
import { AttemptRow, Empty, WallRow } from '../features/community/Kit'

const periods: Period[] = ['day', 'week', 'month', 'year']
const periodLabels = ['День', 'Неделя', 'Месяц', 'Год']
type Metric = { title: string; total: number; counts: number[]; summary: string }

function ProgressCharts({ metrics, labels, score, calendar }: {
  metrics: Metric[]; labels: string[]; score: Score; calendar: CalendarData
}) {
  // Keep the adjacent cards mounted as the carousel wraps from last to first.
  const [position, move] = useState(0)
  const [metricIndex, setMetric] = useState(0)
  const { title, total, counts, summary } = metrics[metricIndex]
  const peak = Math.max(1, ...counts)
  const [detail, inspect] = useState<string>()
  const point = labels.findIndex(label => label === detail)
  const drag = useRef<{ x: number; y: number; pointer: number } | null>(null)
  const track = useRef<HTMLDivElement>(null)
  const count = 3
  const cardAt = (offset: number) => ((position + offset) % count + count) % count
  const active = cardAt(0)
  function shift(step: number) {
    move(current => current + step)
    inspect(undefined)
  }
  function resetDrag() {
    drag.current = null
    track.current?.style.removeProperty('--drag')
    track.current?.classList.remove('is-dragging')
  }
  return (
    <section className="progress-charts" aria-label="Графики прогресса" aria-roledescription="Карусель">
      <div
        className="progress-viewport"
        tabIndex={0}
        role="group"
        aria-label="Влево и вправо — сменить график, вверх и вниз — выбрать значение"
        onKeyDown={e => {
          if (!e.currentTarget.contains(e.target as Node)) return
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            const step = e.key === 'ArrowRight' ? 1 : -1
            const group = (e.target as Element).closest('.progress-metric-switch')
            if (group) {
              const next = (metricIndex + step + metrics.length) % metrics.length
              setMetric(next)
              group.querySelectorAll('button')[next].focus()
            } else shift(step)
          } else if (active === 0 && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault()
            inspect(labels[Math.max(0, Math.min(labels.length - 1, point + (e.key === 'ArrowUp' ? 1 : -1)))])
          }
        }}
        onPointerDown={e => {
          // A sheet rendered through a portal still bubbles events through React.
          if (!e.currentTarget.contains(e.target as Node) || !e.isPrimary || e.button !== 0) return
          drag.current = { x: e.clientX, y: e.clientY, pointer: e.pointerId }
          if (!(e.target as Element).closest('button')) e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={e => {
          const start = drag.current
          if (!start || start.pointer !== e.pointerId) return
          const dx = e.clientX - start.x
          const dy = e.clientY - start.y
          if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return
          if (Math.abs(dy) > Math.abs(dx)) return resetDrag()
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId)
          const width = track.current!.clientWidth
          track.current!.classList.add('is-dragging')
          track.current!.style.setProperty('--drag', Math.max(-width, Math.min(width, dx)) + 'px')
        }}
        onPointerUp={e => {
          const start = drag.current
          if (!start || start.pointer !== e.pointerId) return
          const dx = e.clientX - start.x
          const dy = e.clientY - start.y
          if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) shift(-Math.sign(dx))
          else if (Math.abs(dx) < 6 && Math.abs(dy) < 6) {
            const card = track.current!.querySelector('[aria-hidden="false"]')!
            const rect = card.getBoundingClientRect()
            const bars = card.querySelector('.bc-bars')?.getBoundingClientRect()
            if (e.clientX < rect.left) shift(-1)
            else if (e.clientX > rect.right) shift(1)
            else if (bars && e.clientY >= bars.top && e.clientY <= bars.bottom) {
              const ratio = (e.clientX - bars.left) / bars.width
              inspect(labels[Math.max(0, Math.min(labels.length - 1, Math.floor(ratio * labels.length)))])
            }
          }
          resetDrag()
        }}
        onLostPointerCapture={e => { if (e.target === e.currentTarget) resetDrag() }}
        onPointerCancel={resetDrag}
      >
        <div className="progress-track" ref={track}>
          {[-2, -1, 0, 1, 2].map(offset => {
            const transform = `translateX(calc(${offset * 100}% + ${offset * 12}px + var(--drag, 0px)))`
            const index = cardAt(offset)
            if (index === 1) return (
              <article className="bc-chart score-chart" key={position + offset} aria-hidden={offset !== 0} style={{ transform }}>
                <ScoreChart result={score} active={offset === 0} />
              </article>
            )
            if (index === 2) return (
              <article className="bc-chart training-calendar" key={position + offset} inert={offset !== 0}
                aria-hidden={offset !== 0} style={{ transform }}>
                <TrainingCalendar key={calendar.startDate.getTime()} {...calendar} active={offset === 0} />
              </article>
            )
            return (
              <article className="bc-chart progress-bars-card" key={position + offset} inert={offset !== 0} aria-hidden={offset !== 0}
                style={{ transform }}>
                <div className="progress-period progress-metric-switch" role="group" aria-label="Показатель графика">
                  <span aria-hidden="true" style={{ transform: `translateX(${metricIndex * 100}%)` }} />
                  {metrics.map((metric, i) => (
                    <button key={metric.title} aria-pressed={metricIndex === i}
                      onClick={() => setMetric(i)}>{metric.title}</button>
                  ))}
                </div>
                <div className="bc-row">
                  <strong>{total}</strong>
                  <small>{point < 0 ? summary : labels[point] + ' · ' + counts[point]}</small>
                </div>
                <div className="bc-bars">
                  {counts.map((n, j) => (
                    <span key={j} title={labels[j] + ' · ' + n} data-empty={!n}
                      style={{ height: n ? (100 * n) / peak + '%' : '4px' }} />
                  ))}
                </div>
                <div className="bc-row">
                  <small>{labels[0]}</small>
                  {labels.length > 1 && <small>{labels.at(-1)}</small>}
                </div>
              </article>
            )
          })}
        </div>
      </div>
      <div className="progress-dots" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => <span key={i} data-current={i === active} />)}
      </div>
      <span className="visually-hidden" aria-live="polite">
        {active === 1 ? 'Успешность · ' + (score.score ?? 'Нет оценки') :
          active === 2 ? 'Дни лазания' : title + ' · ' + total}
        {active === 0 && point >= 0 && ' · ' + labels[point] + ' · ' + counts[point]}
      </span>
    </section>
  )
}

export function HistoryPage() {
  const [params, change] = useSearchParams()
  const period = periods.find(p => p === params.get('period')) ?? 'week'
  const { sorted, catalog, entries, links } = useBook()
  const { data, previous, buckets, labels, unit, startDate, endDate } = trainingPeriod(sorted, period)
  const [breakdown, group] = useState(0)
  const [selected, select] = useState('')
  const [outcome, filter] = useState('')
  const [all, showAll] = useState(false)
  const stats = summary(data)
  const projects = catalog.filter(w => status(entries(w)) === 'В работе' && data.some(a => links[a.id] === w.id))
  const projectIds = new Set(projects.map(w => w.id))
  function metric(title: string, count: (items: Attempt[]) => number): Metric {
    const total = count(data)
    const counts = buckets.map(count)
    const max = Math.max(...counts)
    return { title, total, counts, summary: max
      ? 'Максимум за ' + unit + ' · ' + max + ' (' + labels[counts.indexOf(max)] + ')'
      : 'За этот период данных нет' }
  }
  const metrics = [
    metric('Попытки', items => items.length),
    metric('Успех', items => items.filter(a => a.result === 'sent').length),
    metric('Проекты', items => new Set(items.map(a => links[a.id]).filter(id => projectIds.has(id))).size),
  ]
  function groupOf(a: Attempt) {
    const wall = catalog.find(w => w.id === links[a.id])
    if (breakdown === 1) return wall?.terrain || 'Без типа стены'
    if (breakdown === 2) return wall?.gym || 'Без места'
    if (breakdown === 3) return wall?.discipline || DISCIPLINE_OPTIONS.find(d => d.value === a.discipline)?.label || 'Не указана'
    return a.gradeLabel || 'Без категории'
  }
  const groups = new Map<string, Attempt[]>()
  for (const a of data) {
    const key = groupOf(a)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(a)
  }
  const history = (all ? sorted : data).filter(a => (!selected || selected === groupOf(a)) && (!outcome || outcome === a.result))
  const diff = data.length - previous.length
  const routes = new Set(data.map(a => links[a.id]).filter(Boolean))
  const sentRoutes = new Set(data.filter(a => a.result === 'sent').map(a => links[a.id]).filter(Boolean))
  const reset = () => { select(''); filter(''); showAll(false) }
  const choose = (value: Period) => {
    reset()
    change({ period: value }, { replace: true })
  }
  return (
    <main className="screen bc">
      <header className="bc-page-title"><h1>Прогресс</h1></header>
      <div className="progress-period" role="group" aria-label="Период">
        <span aria-hidden="true" style={{ transform: `translateX(${periods.indexOf(period) * 100}%)` }} />
        {periods.map((value, i) => (
          <button key={value} aria-pressed={value === period} onClick={() => choose(value)}>{periodLabels[i]}</button>
        ))}
      </div>
      <ProgressCharts metrics={metrics} labels={labels} score={climbingScore(data, links)}
        calendar={{ data, startDate, endDate }} />
      {data.length ? (
        <>
          <section className="bc-results">
            <div className="bc-row">
              <h2>Прохождение</h2>
              <strong>{stats.rate}</strong>
            </div>
            <div className="bc-split">
              {[stats.sent, stats.failed, stats.unknown].map((n, i) => <span key={i} style={{ flexGrow: n }} />)}
            </div>
            <div className="bc-row">
              {['sent', 'failed', 'unknown'].map((value, i) => (
                <button key={value} aria-pressed={outcome === value} onClick={() => {
                  filter(outcome === value ? '' : value)
                  showAll(false)
                  select('')
                }}>
                  <b>{[stats.sent, stats.failed, stats.unknown][i]}</b>
                  {['Топы', 'Срывы', 'Без итога'][i]}
                </button>
              ))}
            </div>
            <small>Процент учитывает только попытки с известным результатом.</small>
          </section>
          <div className="bc-chart bc-summary">
            <div className="bc-row"><h2>Тренировки</h2><Timer size={20} /></div>
            <div className="bc-row">Дней на стене <b>{stats.days}</b></div>
            <div className="bc-row">Попыток за день <b>{(data.length / stats.days).toLocaleString('ru', { maximumFractionDigits: 1 })}</b></div>
            <div className="bc-row">Длительность видео <b>{duration(stats.seconds)}</b></div>
            <div className="bc-row">Пройдено трасс <b>{routes.size ? sentRoutes.size + ' из ' + routes.size : '—'}</b></div>
            <div className="bc-row">Моментов в разборах <b>{data.reduce((n, a) => n + a.moments.length, 0)}</b></div>
            {!!previous.length && <small>Изменение числа попыток за период · {diff > 0 ? '+' : ''}{diff} к предыдущему</small>}
          </div>
          <section className="bc-chart bc-breakdown">
            <div className="bc-row">
              <h2>Попытки</h2>
              <select aria-label="Группировка попыток" value={breakdown} onChange={e => { group(Number(e.target.value)); reset() }}>
                <option value="0">По категориям</option>
                <option value="1">По типу стены</option>
                <option value="2">По местам</option>
                <option value="3">По дисциплинам</option>
              </select>
            </div>
            <small>Успешные / все попытки</small>
            {[...groups].sort(([a], [b]) => a.localeCompare(b, 'ru', { numeric: true })).map(([name, items]) => {
              const sent = summary(items).sent
              return <button className="bc-row" key={name} aria-pressed={selected === name} onClick={() => {
                select(selected === name ? '' : name)
                filter('')
                showAll(false)
              }}>
                <span>{name}</span>
                <span className="bc-track"><i style={{ transform: 'scaleX(' + sent / items.length + ')' }} /></span>
                <b>{sent} / {items.length}</b><ChevronRight size={16} />
              </button>
            })}
          </section>
        </>
      ) : (
        <Empty icon={<CalendarDays />} title={sorted.length ? 'За этот период попыток нет' : 'Здесь будет твой прогресс'}>
          <p>Добавь видео, чтобы отслеживать дни лазания, категории и процент прохождения.</p>
          {sorted.length > 0 && period !== 'year' && <button onClick={() => choose('year')}>Посмотреть за год</button>}
          <Link className="bc-action" to="/attempt/new">Добавить запись</Link>
        </Empty>
      )}
      {!!projects.length && <section><h2>В работе</h2>{projects.map(w => <WallRow key={w.id} wall={w} />)}</section>}
      {!!sorted.length && <section>
        <div className="bc-row">
          <h2>История</h2>
          {selected || outcome ? <button className="bc-chip" onClick={reset}>Сбросить фильтр</button>
            : <button className="bc-chip" onClick={() => showAll(!all)}>{all ? 'За период' : 'Вся история'}</button>}
        </div>
        {(selected || outcome) && <small role="status">{selected || ({ sent: 'Топы', failed: 'Срывы', unknown: 'Без итога' } as Record<string, string>)[outcome]} · {history.length}</small>}
        {!history.length && <small>Нет подходящих попыток</small>}
      </section>}
      {groupByDay(history).map(day => (
        <section key={day.key}>
          <div className="bc-row">
            <strong>{day.label}</strong>
            <small>{plural(day.attempts.length, 'попытка', 'попытки', 'попыток')}</small>
          </div>
          {day.attempts.map(a => <AttemptRow a={a} key={a.id} />)}
        </section>
      ))}
    </main>
  )
}
