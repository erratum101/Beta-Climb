import { useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import {
  ArrowRight,
  ChevronLeft,
  ChevronsRight,
  Clock,
  Flag,
  Layers,
  MapPin,
  Route,
  Share2,
  Sparkles,
} from 'lucide-react'
import { attemptHref, formatSeconds, formatDayLabel } from '../entities/attempt'
import { attemptMediaUrl } from '../shared/api'
import { AttemptRow, Save, share, Sheet, WallPhoto } from '../features/community/Kit'
import { linkAttempt, status, useBook } from '../features/community/model'
import { routeHolds } from '../features/analysis/routeOverlay'

export function WallPage() {
  const { id } = useParams()
  const { catalog, sorted, entries, links } = useBook()
  const [list, setList] = useState(false)
  const [movie, setMovie] = useState(false)
  const [overlay, setOverlay] = useState(true)
  const wall = catalog.find((w) => w.id === id)
  if (!wall) return <Navigate to="/climbs" replace />
  const records = entries(wall)
  const last = records[0]
  const holds = last?.thumbnailUrl ? routeHolds(last).holds : []
  const peak = Math.max(1, ...records.map((a) => a.durationSec || 0))
  const runtime = last?.durationSec ? formatSeconds(last.durationSec) : '—'
  return (
    <main className="screen bc bc-detail">
      <div className="bc-visual">
        {movie && last ? (
          <video playsInline controls src={last.mediaUrl || attemptMediaUrl(last.id)} />
        ) : (
          <WallPhoto wall={wall} record={last} markers={overlay} />
        )}
        <header className="bc-row">
          <Link className="bc-round" aria-label="К трассам" to="/climbs">
            <ChevronLeft />
          </Link>
          <button
            className="bc-round"
            aria-label="Поделиться"
            onClick={() => share([wall.name, wall.gym, wall.grade, wall.discipline].join(' · '))}
          >
            <Share2 size={19} />
          </button>
          <Save id={'wall:' + wall.id} />
        </header>
        {(!!holds.length || (wall.photo && !last?.thumbnailUrl)) && !movie && (
          <button
            className="bc-round bc-layer"
            aria-label="Показать зацепы"
            aria-pressed={overlay}
            onClick={() => setOverlay(!overlay)}
          >
            <Layers />
          </button>
        )}
      </div>
      <section className="bc-drawer">
        <div className="bc-tags">
          <span>{wall.grade}</span>
          <span>{wall.discipline}</span>
          <span>
            {wall.terrain} {wall.angle}
          </span>
        </div>
        <h1>{wall.name}</h1>
        <p>
          <MapPin size={16} /> {wall.gym} · {wall.color}
          {wall.photo ? ' · Демо' : ''}
        </p>
        <div className="bc-stats">
          <div>
            <Route />
            {records.length}
            <small>Попытки</small>
          </div>
          <div>
            <Clock />
            {runtime}
            <small>Последняя</small>
          </div>
          <div>
            <Sparkles />
            {records.reduce((n, a) => n + a.moments.length, 0)}
            <small>Моменты</small>
          </div>
          <div>
            <Flag />
            {status(records)}
            <small>Статус</small>
          </div>
        </div>
        {last && (
          <button className="bc-muted" onClick={() => setMovie(!movie)}>
            {movie ? 'К фотографии' : 'Смотреть последнюю попытку'}
          </button>
        )}
        <div className="bc-chart">
          <h2>История попыток</h2>
          {last ? (
            <>
              <small>Длительность · {formatDayLabel(last.createdAt)}</small>
              <div className="bc-bars">
                {[...records].reverse().map((a) => (
                  <Link
                    key={a.id}
                    aria-label={a.fileName + ' ' + formatSeconds(a.durationSec)}
                    to={attemptHref(a)}
                    style={{ height: Math.max(6, (100 * a.durationSec) / peak) + '%' }}
                    data-hot={a.id === last.id}
                  />
                ))}
              </div>
            </>
          ) : (
            <p>Запиши первую попытку или выбери видео из истории.</p>
          )}
        </div>
        {records.map((a) => (
          <AttemptRow a={a} key={a.id} />
        ))}
        {records.length > 1 && (
          <Link className="bc-muted" to={'/compare/' + last.id}>
            Сравнить попытки
          </Link>
        )}
        {sorted.length > 0 && (
          <button className="bc-muted" onClick={() => setList(true)}>
            Выбрать попытки из истории
          </button>
        )}
      </section>
      <div className="bc-footer">
        <Link className="bc-action bc-new" to={'/attempt/new?wall=' + wall.id}>
          <ArrowRight />
          Новая попытка
          <ChevronsRight />
        </Link>
      </div>
      {list && (
        <Sheet title="Попытки на трассе" close={() => setList(false)}>
          <p>У каждой записи может быть одна трасса. Выбор сохраняется на устройстве.</p>
          {sorted.map((a) => (
            <label key={a.id} className="bc-row">
              <input
                type="checkbox"
                checked={links[a.id] === wall.id}
                onChange={(e) => linkAttempt(a.id, e.target.checked ? wall.id : '')}
              />
              <span>
                {a.fileName}
                <small>
                  {formatDayLabel(a.createdAt)} · {catalog.find((w) => w.id === links[a.id])?.name || 'Без трассы'}
                </small>
              </span>
            </label>
          ))}
          <button className="bc-action" onClick={() => setList(false)}>
            Готово
          </button>
        </Sheet>
      )}
    </main>
  )
}
