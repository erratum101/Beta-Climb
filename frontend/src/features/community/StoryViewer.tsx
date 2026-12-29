import { usePreviousStep } from '../../app/SwipeBack'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Pause, Play, Trash2, X } from 'lucide-react'
import { Avatar } from './Feed'
import { syncStatusChrome } from '../../app/session'
import { routePath, updateBook } from './model'
import type { DemoStory } from './storyDemos'
import './storyViewer.css'

export type LocalStory = { id: string; file: File }
type Item = DemoStory | LocalStory
type Group = { name: string; avatar: string | null; items: Item[] }

type Props = {
  groups: Group[]
  start: number
  flags: string[]
  close: () => void
  remove?: (id: string) => Promise<boolean>
  error?: string
}

function expandPreview(viewer: HTMLElement) {
  const preview = document.querySelector<HTMLElement>('.bc-stories.is-open > [data-first-story] > span:first-child')
  if (!preview || getComputedStyle(preview).getPropertyValue('--preview') !== '1' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  const card = preview.getBoundingClientRect()
  if (card.right <= 0) return
  const screen = viewer.getBoundingClientRect()
  const scale = Math.max(card.width / screen.width, card.height / screen.height)
  const x = card.left - screen.left + (card.width - screen.width) / 2
  const y = card.top - screen.top + (card.height - screen.height) / 2
  const insetY = (screen.height - card.height / scale) / 2
  const insetX = (screen.width - card.width / scale) / 2
  return viewer.animate([
    {
      transform: `translate(${x}px, ${y}px) scale(${scale})`,
      clipPath: `inset(${insetY}px ${insetX}px round ${card.width / scale / 2}px)`,
    },
    { transform: 'translate(0, 0) scale(1)', clipPath: 'inset(0px 0px round 0px)' },
  ], { duration: 360, easing: 'cubic-bezier(0.3, 0.72, 0.24, 1)' })
}

export function StoryViewer({ groups: initialGroups, start, flags, close, remove, error }: Props) {
  // Keep the open sequence stable while the feed updates or an item is deleted.
  const [groups] = useState(initialGroups)
  function firstUnseen(group: number) {
    return Math.max(0, groups[group].items.findIndex((s) => !flags.includes('story-seen:' + s.id)))
  }
  const [cursor, setCursor] = useState(() => ({ group: start, index: firstUnseen(start) }))
  const { group, index } = cursor
  const { name, avatar, items } = groups[group]
  const item = items[index]
  const viewer = useRef<HTMLElement>(null)
  usePreviousStep(true, close)
  const closeButton = useRef<HTMLButtonElement>(null)
  const origin = useRef<number | null>(null)
  const [paused, setPaused] = useState(false)
  const [holding, setHolding] = useState(false)
  const press = useRef<{ time: number; x: number; y: number } | null>(null)
  const skipTap = useRef(false)
  const [hidden, setHidden] = useState(document.hidden)
  const [deleting, setDeleting] = useState(false)
  const video = 'file' in item && item.file.type.startsWith('video/')

  function tapZone(direction: 1 | -1) {
    return (
      <button
        className={direction === 1 ? 'bc-story-next' : 'bc-story-prev'}
        aria-label={direction === 1 ? 'Следующая история' : 'Предыдущая история'}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          press.current = { time: e.timeStamp, x: e.clientX, y: e.clientY }
          skipTap.current = false
          setHolding(true)
        }}
        onPointerUp={(e) => {
          const start = press.current
          if (!e.isPrimary || !start) return
          skipTap.current = e.timeStamp - start.time >= 220 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12
          press.current = null
          setHolding(false)
        }}
        onLostPointerCapture={() => {
          if (!press.current) return
          press.current = null
          skipTap.current = true
          setHolding(false)
        }}
        onClick={(e) => {
          if (!skipTap.current || e.detail === 0) move(direction)
        }}
      />
    )
  }

  function move(direction: 1 | -1) {
    if (deleting) return
    const next = index + direction
    if (items[next]) setCursor({ group, index: next })
    else if (direction === -1 && group > 0) setCursor({ group: group - 1, index: groups[group - 1].items.length - 1 })
    else if (direction === 1 && groups[group + 1]) setCursor({ group: group + 1, index: firstUnseen(group + 1) })
    else if (direction === 1) close()
  }

  useLayoutEffect(() => {
    const opening = expandPreview(viewer.current!)
    // Let the first frame paint before starting the clock on a cold mount.
    opening?.pause()
    const frame = opening && requestAnimationFrame(() => opening.play())
    syncStatusChrome()
    const root = document.getElementById('root')!
    const previous = document.activeElement
    const inert = root.inert
    root.inert = true
    const focusTarget = opening ? viewer.current : closeButton.current
    focusTarget?.focus({ preventScroll: true })
    const visibility = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      opening?.cancel()
      document.removeEventListener('visibilitychange', visibility)
      root.inert = inert
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [])

  // The viewer must be out of the DOM before reading the underlying screen's color.
  useEffect(() => () => syncStatusChrome(), [])

  useEffect(() => {
    window.addEventListener('popstate', close)
    return () => window.removeEventListener('popstate', close)
  }, [close])

  return createPortal(
    <section
      ref={viewer}
      className="bc-story-viewer"
      tabIndex={-1}
      aria-label={name}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
        if (e.target instanceof HTMLVideoElement) return
        if (e.key === 'ArrowLeft') move(-1)
        if (e.key === 'ArrowRight') move(1)
      }}
      onTouchStart={(e) => { origin.current = e.touches[0].clientY }}
      onTouchEnd={(e) => {
        if (origin.current !== null && e.changedTouches[0].clientY - origin.current > 80) close()
        origin.current = null
      }}
    >
      <StoryFrame
        key={item.id}
        item={item}
        index={index}
        count={items.length}
        paused={paused || holding || hidden || deleting}
        seen={flags.includes('story-seen:' + item.id)}
        next={() => move(1)}
      />
      {tapZone(-1)}
      {tapZone(1)}
      <header>
        {avatar ? <span className="bc-face"><img src={avatar} alt="" /></span> : <Avatar />}
        <strong>{name}</strong>
        <span aria-live="polite">{index + 1} / {items.length}</span>
        {!video && (
          <button aria-label={paused ? 'Продолжить' : 'Пауза'} onClick={() => setPaused(!paused)}>
            {paused || holding ? <Play /> : <Pause />}
          </button>
        )}
        <button ref={closeButton} aria-label="Закрыть" onClick={close}><X /></button>
      </header>
      {'photo' in item ? (
        <footer>
          <p>{item.caption}</p>
          {item.wall && (
            <Link to={routePath(item.wall.id)}>{item.wall.name} · {item.wall.grade} <ArrowUpRight size={17} /></Link>
          )}
        </footer>
      ) : (
        <footer className="bc-story-local">
          <span>{error || 'Только на этом устройстве'}</span>
          <button
            aria-label="Удалить историю"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true)
              if (await remove?.(item.id)) close()
              else setDeleting(false)
            }}
          >
            <Trash2 size={20} />
          </button>
        </footer>
      )}
    </section>,
    document.body,
  )
}

type FrameProps = {
  item: Item
  index: number
  count: number
  paused: boolean
  seen: boolean
  next: () => void
}

function StoryFrame({ item, index, count, paused, seen, next }: FrameProps) {
  const [src, setSrc] = useState('photo' in item ? item.photo : '')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const progress = useRef<HTMLSpanElement>(null)
  const player = useRef<HTMLVideoElement>(null)
  const resumeVideo = useRef(false)
  const video = 'file' in item && item.file.type.startsWith('video/')
  const advance = useEffectEvent(next)

  useLayoutEffect(() => {
    const el = player.current
    if (!el || !ready) return
    if (paused && !el.paused) {
      resumeVideo.current = true
      el.pause()
    } else if (!paused && resumeVideo.current) {
      resumeVideo.current = false
      void el.play().catch(() => {})
    }
  }, [paused, ready])

  useEffect(() => {
    if (!('file' in item)) return
    const url = URL.createObjectURL(item.file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [item])

  useEffect(() => {
    if (!ready || seen) return
    const flag = 'story-seen:' + item.id
    updateBook((book) => book.flags.includes(flag) ? book : { ...book, flags: [...book.flags, flag] })
  }, [ready, seen, item.id])

  const elapsed = useRef(0)
  useLayoutEffect(() => {
    if (!ready || video || paused) return
    const start = performance.now() - elapsed.current
    let frame: number
    function tick(now: number) {
      if (!progress.current) return
      elapsed.current = Math.max(0, now - start)
      const fraction = Math.min(1, elapsed.current / 6000)
      progress.current.style.transform = `scaleX(${fraction})`
      if (fraction === 1) advance()
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [ready, video, paused])

  return (
    <>
      {failed ? <p role="alert">Не удалось открыть историю</p> : src && (video ? (
        <video
          ref={player}
          src={src}
          playsInline
          controls
          autoPlay
          muted
          onPlay={(e) => {
            if (paused) {
              resumeVideo.current = true
              e.currentTarget.pause()
            }
          }}
          onLoadedData={() => setReady(true)}
          onError={() => setFailed(true)}
          onEnded={next}
          onTimeUpdate={({ currentTarget: el }) => {
            if (progress.current && el.duration > 0) {
              progress.current.style.transform = `scaleX(${el.currentTime / el.duration})`
            }
          }}
        />
      ) : (
        <img
          className={'file' in item ? 'is-local' : src === '/male-onboarding.webp' ? 'is-art' : undefined}
          src={src}
          alt=""
          onLoad={() => setReady(true)}
          onError={() => setFailed(true)}
        />
      ))}
      <div className="bc-story-progress" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div key={i}><span ref={i === index ? progress : null} style={{ transform: i < index ? 'none' : 'scaleX(0)' }} /></div>
        ))}
      </div>
    </>
  )
}
