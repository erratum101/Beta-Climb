import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Bell, Bookmark, ChevronRight, Mountain, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { attemptHref, attemptStatusLabel, formatDayLabel } from '../../entities/attempt'
import { routeHolds } from '../analysis/routeOverlay'
import { ClimbCover } from '../climbs/ClimbCover'
import { attemptMediaUrl, type Attempt } from '../../shared/api'
import { useBook, routePath, photoOf, toggle, type Wall } from './model'

export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      className="bc-sheet"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>
        <header className="bc-row">
          <h2>{title}</h2>
          <button className="bc-round" aria-label="Закрыть" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body,
  )
}

export function Segment({
  options,
  index,
  select,
}: {
  options: string[]
  index: number
  select: (i: number) => void
}) {
  return (
    <div className="bc-tabs">
      {options.map((name, i) => (
        <button key={name} aria-pressed={i === index} onClick={() => select(i)}>
          {name}
        </button>
      ))}
    </div>
  )
}

export function AttemptRow({ a }: { a: Attempt }) {
  return (
    <Link className="bc-item" to={attemptHref(a)}>
      <span className="bc-thumb">
        <ClimbCover thumbnailUrl={a.thumbnailUrl} mediaUrl={a.mediaUrl || attemptMediaUrl(a.id)} />
      </span>
      <div>
        <strong>
          {a.gradeLabel && a.gradeLabel + ' · '}
          {a.fileName}
        </strong>
        <small>
          {formatDayLabel(a.createdAt)} · {attemptStatusLabel(a)}
        </small>
      </div>
      <ChevronRight />
    </Link>
  )
}

export function WallRow({ wall }: { wall: Wall }) {
  const { entries } = useBook()
  const src = photoOf(wall, entries(wall))
  return (
    <Link className="bc-item" to={routePath(wall.id)}>
      <span className="bc-thumb">{src ? <img src={src} alt="" /> : <Mountain />}</span>
      <div>
        <strong>{wall.name}</strong>
        <small>
          {wall.grade} · {wall.gym}
        </small>
      </div>
    </Link>
  )
}

export function Recommendations() {
  const { catalog } = useBook()
  return (
    <section>
      <Link className="bc-row bc-section" to="/climbs">
        <h2>Рекомендуем</h2>
        <ArrowRight />
      </Link>
      <div className="bc-rail bc-mini">
        {catalog
          .slice()
          .reverse()
          .map((w) => (
            <WallRow key={w.id} wall={w} />
          ))}
      </div>
    </section>
  )
}

export function Save({ id }: { id: string }) {
  const on = useBook().flags.includes('save:' + id)
  return (
    <button
      aria-pressed={on}
      aria-label={on ? 'Убрать из сохранённых' : 'Сохранить'}
      onClick={() => toggle('save:' + id)}
    >
      <Bookmark fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}

export function Inbox() {
  const [panel, set] = useState('')
  const { flags, sorted, catalog, posts } = useBook()
  const saved = catalog.filter((w) => flags.includes('save:wall:' + w.id))
  const savedPosts = flags.some((f) => f.startsWith('save:') && !f.startsWith('save:wall:'))
  const own = sorted.filter((a) => posts.some((p) => p.attempt === a.id && flags.includes('save:' + p.id)))
  const joined = flags.filter((f) => f.startsWith('join:'))
  const bookmarks = panel === 'Сохранённое'
  return (
    <>
      <button className="bc-round" aria-label="Сохранённое" onClick={() => set('Сохранённое')}>
        <Bookmark />
      </button>
      <button className="bc-round" aria-label="Уведомления" onClick={() => set('Уведомления')}>
        <Bell />
      </button>
      {panel && (
        <Sheet title={panel} close={() => set('')}>
          {bookmarks ? (
            <>
              {!saved.length && !savedPosts && <p>Здесь появятся сохранённые трассы и публикации.</p>}
              {saved.map((w) => (
                <WallRow wall={w} key={w.id} />
              ))}
              {own.map((a) => (
                <AttemptRow a={a} key={a.id} />
              ))}
              {savedPosts && (
                <Link className="bc-action" to="/home?feed=saved" onClick={() => set('')}>
                  Сохранённые публикации
                </Link>
              )}
            </>
          ) : (
            <>
              {!sorted.length && !joined.length && <p>Здесь появятся статусы разборов и выбранные события.</p>}
              {joined.map((f) => (
                <p key={f}>Вы участвуете · {f.slice(5)}</p>
              ))}
              {sorted.slice(0, 5).map((a) => (
                <AttemptRow a={a} key={a.id} />
              ))}
            </>
          )}
        </Sheet>
      )}
    </>
  )
}

export async function share(text: string) {
  try {
    if (navigator.share) await navigator.share({ text })
    else {
      await navigator.clipboard.writeText(text)
      window.alert('Текст скопирован')
    }
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) window.prompt('Скопируй текст', text)
  }
}

// Manual annotations on the sample photographs, independent of the analysis API.
const contacts: Record<string, [number, number, string][]> = {
  sun: [
    [12, 72, 'Левая рука'],
    [67, 84, 'Правая нога'],
    [83, 11, 'Правая рука'],
  ],
  wave: [
    [24, 8, 'Левая рука'],
    [71, 38, 'Правая рука'],
    [24, 82, 'Левая нога'],
  ],
  pine: [
    [58, 14, 'Правая рука'],
    [69, 58, 'Правая нога'],
  ],
  sea: [
    [77, 12, 'Правая рука'],
    [72, 50, 'Левая рука'],
  ],
}
export function WallPhoto({ wall, record, markers = true }: { wall: Wall; record?: Attempt; markers?: boolean }) {
  const [picked, set] = useState('')
  const [aspect, setAspect] = useState(1.5)
  const image = record?.thumbnailUrl || wall.photo
  const demo = !record?.thumbnailUrl
  if (!image) return <Mountain size={80} />
  return (
    <div
      className={demo ? 'bc-wall-photo is-demo' : 'bc-wall-photo'}
      style={demo ? undefined : { width: 'min(100cqw,' + 100 * aspect + 'cqh)', aspectRatio: aspect }}
    >
      <img
        src={image}
        alt={wall.name}
        onLoad={(e) => setAspect(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
      />
      {markers &&
        demo &&
        contacts[wall.id]?.map(([x, y, name]) => (
          <button
            key={name}
            className="bc-contact"
            style={{ left: x + '%', top: y + '%' }}
            aria-label={name}
            aria-pressed={picked === name}
            onClick={() => set(picked === name ? '' : name)}
          />
        ))}
      {markers && demo && picked && <span className="bc-contact-name">{picked}</span>}
      {markers &&
        record?.thumbnailUrl &&
        routeHolds(record).holds.map((h) => (
          <Link
            className="bc-hold"
            key={h.id}
            aria-label="Посмотреть зацепы в разборе"
            style={{ left: h.x * 100 + '%', top: h.y * 100 + '%' }}
            to={attemptHref(record)}
          />
        ))}
    </div>
  )
}
