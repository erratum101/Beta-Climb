import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react'
import { syncStatusChrome } from '../app/session'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight,
  ChevronRight,
  Clock,
  Flag,
  Layers,
  MapPin,
  Pencil,
  Route,
  Share2,
  Sparkles,
  MessageCircleMore,
} from 'lucide-react'
import { attemptHref, formatSeconds, formatDayLabel } from '../entities/attempt'
import { attemptMediaUrl } from '../shared/api'
import { AttemptRow, BackLink, useOrigin, Save, share, Sheet, WallPhoto } from '../features/community/Kit'
import { community, updateBook, status, useBook } from '../features/community/model'
import { routeHolds } from '../features/analysis/routeOverlay'
import { WallForm, SearchField, matches } from '../features/climbs/RoutePicker'
import { Comments } from '../features/community/Comments'

export function WallPage() {
  const { id } = useParams()
  const { catalog, sorted, entries, notes, replies } = useBook()
  const origin = useOrigin()
  const [discussion, discuss] = useState(false)
  const [list, setList] = useState(false)
  const [editing, setEditing] = useState(false)
  const [movie, setMovie] = useState(false)
  const [pastPhoto, setPastPhoto] = useState(false)
  const [overlay, setOverlay] = useState(true)
  const wall = catalog.find((w) => w.id === id)
  useLayoutEffect(() => syncStatusChrome(), [pastPhoto, movie, wall])
  if (!wall) return <Navigate to="/climbs" replace />
  const records = entries(wall)
  const last = records[0]
  const thread = wall.photo ? wall.id : 'wall:' + wall.id
  const holds = last?.thumbnailUrl ? routeHolds(last).holds : []
  const peak = Math.max(1, ...records.map((a) => a.durationSec || 0))
  const runtime = last?.durationSec ? formatSeconds(last.durationSec) : '—'
  return (
    <main className={pastPhoto ? 'screen bc bc-detail is-past-photo' : 'screen bc bc-detail'}
      onScroll={event => {
        const screen = event.currentTarget
        const drawer = screen.querySelector<HTMLElement>('.bc-drawer')
        if (drawer) setPastPhoto(drawer.getBoundingClientRect().top <= screen.getBoundingClientRect().top)
      }}>
      <div className="bc-visual">
        {movie && last ? (
          <video playsInline controls src={last.mediaUrl || attemptMediaUrl(last.id)} />
        ) : (
          <WallPhoto key={last?.id} wall={wall} record={last} markers={overlay} />
        )}
        <header className="bc-row">
          <BackLink fallback="/climbs" />
          {!wall.photo && <button className="bc-round" aria-label="Редактировать трассу" onClick={() => setEditing(true)}><Pencil /></button>}
          <button
            className="bc-round"
            aria-label="Поделиться"
            onClick={() => share([wall.name, wall.gym, wall.grade, wall.discipline].join(' · '))}
          >
            <Share2 size={19} />
          </button>
          <Save id={'wall:' + wall.id} />
        </header>
        {(!!holds.length || (last?.thumbnailUrl && !!notes?.[last.id]?.points.length) || (wall.photo && !last?.thumbnailUrl)) && !movie && (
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
          <button className="bc-muted" onClick={e => {
            setMovie(!movie)
            e.currentTarget.closest('main')?.scrollTo({ top: 0 })
          }}>
            {movie ? 'К фотографии' : 'Смотреть последнюю попытку'}
          </button>
        )}
        <button className="bc-row bc-muted" onClick={() => discuss(true)}>
          <MessageCircleMore size={20} /> Комментарии <span>{replies[thread]?.length ?? 0}</span>
        </button>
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
                    to={attemptHref(a)} state={origin}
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
          <Link className="bc-muted" to={'/compare/' + last.id} state={origin}>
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
        <NewAttempt key={wall.id} wallId={wall.id} />
      </div>
      {editing && <WallForm initial={wall} close={() => setEditing(false)} />}
      {list && <AttemptPicker wallId={wall.id} close={() => { setList(false); setMovie(false) }} />}
      {discussion && <Comments id={thread} title={wall.name} demo={community.findIndex(w => w.id === wall.id)} close={() => discuss(false)} />}
    </main>
  )
}

function NewAttempt({ wallId }: { wallId: string }) {
  const origin = useOrigin()
  const navigate = useNavigate()
  const target = '/attempt/new?wall=' + wallId
  const timer = useRef<number | undefined>(undefined)
  useLayoutEffect(() => () => clearTimeout(timer.current), [])
  const [complete, setComplete] = useState(false)
  const [progress, setProgress] = useState(0)
  const drag = useRef<{ id: number; start: number; range: number } | null>(null)
  const cancelClick = useRef(false)
  const [dragging, setDragging] = useState(false)

  function reset() {
    drag.current = null
    setProgress(0)
    setDragging(false)
  }

  return (
    <Link className="bc-action bc-new" to={target} state={origin}
      draggable={false}
      data-dragging={dragging}
      style={{ '--slide': progress } as CSSProperties}
      data-complete={progress === 1}
      onPointerDown={e => {
        if (complete || !e.isPrimary || e.button !== 0) return
        cancelClick.current = false
        const track = e.currentTarget
        const bounds = track.getBoundingClientRect()
        const end = bounds.right - bounds.height / 2
        const range = Math.max(bounds.height, Math.min(bounds.width - bounds.height, end - e.clientX))
        drag.current = { id: e.pointerId, start: e.clientX, range }
        track.setPointerCapture(e.pointerId)
        setDragging(true)
      }}
      onPointerMove={e => {
        const d = drag.current
        if (d?.id !== e.pointerId) return
        const dx = e.clientX - d.start
        if (Math.abs(dx) > 5) cancelClick.current = true
        setProgress(dx <= 5 ? 0 : Math.min(dx / d.range, 1))
      }}
      onPointerUp={e => {
        const d = drag.current
        if (d?.id !== e.pointerId) return
        const dx = e.clientX - d.start
        if (dx >= d.range * 0.8) {
          drag.current = null
          setProgress(1)
          setComplete(true)
          timer.current = window.setTimeout(() => navigate(target, { state: origin }), 430)
          return
        }
        if (Math.abs(dx) > 5) cancelClick.current = true
        reset()
      }}
      onLostPointerCapture={e => {
        if (drag.current?.id === e.pointerId) reset()
      }}
      onClick={e => {
        if (timer.current !== undefined || (e.detail && cancelClick.current)) e.preventDefault()
      }}
    >
      <span className="bc-grip" aria-hidden>
        <span><ArrowRight /></span>
      </span>
      <span className="bc-go" aria-hidden>Полезли!</span>
      <span className="bc-new-label">Новая попытка</span>
      <span className="bc-hints" aria-hidden>
        <ChevronRight /><ChevronRight />
      </span>
    </Link>
  )
}

function AttemptPicker({ wallId, close }: { wallId: string; close: () => void }) {
  const { sorted, catalog, links } = useBook()
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [query, change] = useState('')
  const name = (id: string) => catalog.find(w => w.id === links[id])?.name || 'Без трассы'
  const visible = sorted.filter(a => matches(a.fileName + ' ' + name(a.id), query))
  const moved = Object.entries(draft).filter(([id, next]) => next === wallId && links[id] && links[id] !== next)
  return (
    <Sheet title="Попытки на трассе" close={close}>
      <SearchField query={query} change={change} label="Имя видео или трасса" />
      <div className="bc-rows">
        {visible.map(a => (
          <label key={a.id} className="bc-choice">
            <input type="checkbox" checked={(draft[a.id] ?? links[a.id]) === wallId}
              onChange={e => setDraft({ ...draft, [a.id]: e.target.checked ? wallId : links[a.id] === wallId ? '' : links[a.id] })} />
            <span className="bc-grow">
              <strong>{a.fileName}</strong>
              <small>{formatDayLabel(a.createdAt)} · {name(a.id)}</small>
            </span>
          </label>
        ))}
        {!visible.length && <p>Нет подходящих записей</p>}
      </div>
      {!!moved.length && <p role="status">Записей, которые будут перенесены с других трасс, — {moved.length}.</p>}
      <button className="bc-action bc-apply" onClick={() => {
        if (updateBook(b => ({ ...b, links: { ...b.links, ...draft } }))) close()
      }}>Сохранить выбор</button>
    </Sheet>
  )
}
