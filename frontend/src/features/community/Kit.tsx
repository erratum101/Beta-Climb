import { usePreviousStep } from '../../app/SwipeBack'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IconBookmark, IconBell, IconChevron, IconClimb, IconFall } from '../../shared/ui/icons'
import { SvgIcon } from '../../shared/ui/SvgIcon'
import { ArrowRight, ChevronLeft, Mountain } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useNotices } from './notices'
import { attemptHref, attemptStatusLabel, formatDayLabel } from '../../entities/attempt'
import { routeHolds } from '../analysis/routeOverlay'
import { ClimbCover } from '../climbs/ClimbCover'
import { attemptMediaUrl, type Attempt } from '../../shared/api'
import { useBook, routePath, photoOf, toggle, type Wall } from './model'

export function Sheet({ title, close, children, locked, videoProgress, previous = close }: { previous?: () => void; title: string; locked?: boolean; close: () => void; children: ReactNode; videoProgress?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  usePreviousStep(!locked && !videoProgress, () => {
    if (ref.current === Array.from(document.querySelectorAll('dialog[open]')).at(-1)) previous()
  })
  function dismiss() {
    if (locked) return
    const node = ref.current
    if (!node || matchMedia('(prefers-reduced-motion: reduce)').matches) return close()
    if (node.classList.contains('is-closing')) return
    node.classList.add('is-closing')
    const animation = node.getAnimations()[0]
    if (animation) void animation.finished.then(close, () => {})
    else close()
  }
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      className={`bc-sheet${videoProgress ? ' is-video-progress' : ''}`}
      onCancel={e => { e.preventDefault(); dismiss() }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss()
      }}
    >
      <div>
        {!videoProgress && <header className="bc-row">
          <h2>{title}</h2>
          <button className="bc-round" aria-label="Закрыть" disabled={locked} onClick={dismiss}>
            <SvgIcon src="/X.svg" />
          </button>
        </header>}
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

export function AttemptResultIcon({ attempt, size = 26 }: { attempt: Attempt; size?: number }) {
  if (attempt.status !== 'ready') return null
  if (attempt.result === 'sent') return <IconClimb size={size} />
  if (attempt.result === 'failed') return <IconFall size={size} />
  return null
}

export function AttemptRow({ a }: { a: Attempt }) {
  const pending = a.status === 'processing'
  const complete = a.status === 'ready'
  return (
    <Link className="bc-item" data-analysis={a.status} to={attemptHref(a)} state={useOrigin()}>
      <span className="bc-thumb">
        <ClimbCover thumbnailUrl={a.thumbnailUrl} mediaUrl={a.mediaUrl || attemptMediaUrl(a.id)} />
      </span>
      <div>
        <strong>
          {a.gradeLabel && a.gradeLabel + ' · '}
          {a.routeName || a.fileName}
        </strong>
        <small>
          {formatDayLabel(a.createdAt)} · {attemptStatusLabel(a)}
        </small>
      </div>
      <AttemptResultIcon attempt={a} />
      {pending || complete ? (
        <svg className="analysis-ring" width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"
          fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="13" cy="13" r="11" opacity=".22" />
          <circle className="analysis-arc" cx="13" cy="13" r="11" transform="rotate(-90 13 13)" pathLength="100" strokeDasharray="100"
            strokeDashoffset={complete ? 0 : { holds: 72, movement: 48, rules: 26, done: 18 }[a.stage]} />
          <path d="M8 13.2l3.3 3.3L18 9.7" pathLength="1" strokeDasharray="1" strokeDashoffset={complete ? 0 : 1} />
        </svg>
      ) : <IconChevron />}
    </Link>
  )
}

export function WallRow({ wall }: { wall: Wall }) {
  const { entries } = useBook()
  const src = photoOf(wall, entries(wall))
  return (
    <Link className="bc-item" to={routePath(wall.id)} state={useOrigin()}>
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
      className="bc-save"
      aria-pressed={on}
      aria-label={on ? 'Убрать из сохранённых' : 'Сохранить'}
      onClick={() => toggle('save:' + id)}
    >
      <IconBookmark saved={on} />
    </button>
  )
}

export function useOrigin() {
  const { pathname, search, state } = useLocation()
  return { from: pathname + search, parent: state }
}

export function BackLink({ fallback = '/home' }: { fallback?: string }) {
  const { state } = useLocation()
  return (
    <Link className="bc-round" aria-label="Назад" to={state?.from || fallback} state={state?.parent}>
      <ChevronLeft />
    </Link>
  )
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="bc-empty">
      {icon}
      <h2>{title}</h2>
      {children}
    </div>
  )
}

export function Inbox() {
  const { unread } = useNotices()
  const origin = useOrigin()
  return (
    <>
      <Link to="/saved" state={origin} className="bc-round bc-header-action" aria-label="Сохранённое">
        <IconBookmark />
      </Link>
      <Link to="/notifications" state={origin} className="bc-round bc-header-action" aria-label="Уведомления">
        <IconBell />
        {!!unread.length && <span className="bc-unread" aria-label={`Новых уведомлений · ${unread.length}`} />}
      </Link>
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
  const { notes } = useBook()
  const origin = useOrigin()
  const points = record && notes?.[record.id]?.points
  const [picked, set] = useState('')
  const [aspect, setAspect] = useState(1.5)
  const image = record?.thumbnailUrl || wall.photo
  const demo = !record?.thumbnailUrl
  if (!image) return (
    <div className="bc-cover-empty">
      <Mountain size={52} strokeWidth={1.3} />
      <span>Здесь появится кадр попытки</span>
    </div>
  )
  return (
    <div
      className={demo ? 'bc-wall-photo is-demo' : 'bc-wall-photo'}
      style={demo ? undefined : { width: 'min(100cqw,' + 100 * aspect + 'cqh)', aspectRatio: aspect }}
    >
      <img
        src={image}
        alt={wall.name}
        onLoad={(e) => {
          const ratio = e.currentTarget.naturalWidth / e.currentTarget.naturalHeight
          setAspect(ratio)
          e.currentTarget.closest<HTMLElement>('.bc-wall, .bc-visual')?.style.setProperty('--wall-aspect', String(Math.min(1, ratio)))
        }}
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
        (points?.length ? points : routeHolds(record).holds).map((h, index) => (
          <Link
            className="bc-hold"
            key={index}
            aria-label="Посмотреть зацепы в разборе"
            style={{ left: h.x * 100 + '%', top: h.y * 100 + '%' }}
            to={attemptHref(record)} state={origin}
          />
        ))}
    </div>
  )
}
