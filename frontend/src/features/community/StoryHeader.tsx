import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { animate, useMotionValue, useReducedMotion, useSpring } from 'motion/react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router-dom'
import { Avatar } from './Feed'
import { Inbox } from './Kit'

const DROP_DISTANCE = 10
const SNAP_DISTANCE = 28
const DROP_STAGE = 0.28
const TURN_DISTANCE = 64
const MIN_OPEN_PULL = 144
const MAX_OPEN_PULL = 400

export function StoryHeader({ children }: { children: ReactNode }) {
  const id = useId()
  const header = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const progress = useMotionValue(0)
  const extra = useMotionValue(0)
  // Follow the finger without stepping between touch events or bouncing past zero.
  const turn = useSpring(0, { stiffness: 540, damping: 47, restDelta: 0.001, restSpeed: 0.02 })
  const pullRange = useRef({ distance: MAX_OPEN_PULL, available: MAX_OPEN_PULL })
  const reduced = useReducedMotion()

  // Measure the untransformed slots so the same avatars can travel in both directions.
  useLayoutEffect(() => {
    const row = rail.current!
    const trigger = toggle.current!
    function measure() {
      const cards = Array.from(row.children) as HTMLElement[]
      const slots = row.querySelectorAll('[data-stack]').length
      const center = trigger.offsetLeft + trigger.offsetWidth / 2
      const offsets = cards.map((card) => {
        const slot = Number(card.dataset.stack ?? slots - 1)
        const toCenter = center - card.offsetLeft - card.offsetWidth / 2
        return toCenter + (slot - (slots - 1) / 2) * 23
      })
      cards.forEach((card, i) => {
        card.style.setProperty('--from-x', offsets[i] + 'px')
        card.style.setProperty('--delay', String(Math.min(i * 0.085, 0.42)))
        // Personal cards and later stories unfold behind the preview portraits.
        card.style.setProperty('--layer', String(cards.length - i + (card.hasAttribute('data-stack') ? cards.length : 0)))
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    return () => observer.disconnect()
  }, [children])

  useLayoutEffect(() => {
    const row = rail.current!
    const top = header.current!
    const screen = top.parentElement!
    let frame = 0
    function renderPull() {
      const value = progress.get()
      const pull = reduced ? 0 : extra.get()
      const { distance, available } = pullRange.current
      const turnEnd = TURN_DISTANCE / distance
      screen.style.setProperty('--pull', String(value))
      top.style.setProperty('--drop', String(Math.min(1, value / DROP_STAGE)))
      screen.style.setProperty('--spread', String(Math.max(0, (value - DROP_STAGE) / (1 - DROP_STAGE))))
      // Padding follows finger travel, independently of the shorter opening threshold.
      screen.style.setProperty('--stretch', String(pull * distance / available))
      top.style.setProperty('--preview', String(Math.max(0, (pull - turnEnd) / (1 - turnEnd))))
      row.classList.toggle('is-open', value === 1)
      if (value === 0) {
        row.scrollLeft = 0
        row.style.removeProperty('--rail-offset')
      }
      // Paint the enlarged row before starting the fullscreen transition.
      if (value === 1 && extra.get() === 1 && !frame) {
        frame = requestAnimationFrame(() => {
          frame = 0
          if (progress.get() === 1 && extra.get() === 1) {
            const first = row.querySelector<HTMLButtonElement>('[data-first-story]')
            // Mount the viewer while the enlarged thumbnail is still measurable.
            flushSync(() => first?.click())
            const opening = document.querySelector('.bc-story-viewer')?.getAnimations()[0]
            const reset = () => {
              extra.jump(0)
              turn.jump(0)
            }
            if (opening) void opening.finished.then(reset, reset)
            else reset()
          }
        })
      }
    }
    const offProgress = progress.on('change', renderPull)
    const offExtra = extra.on('change', renderPull)
    const offTurn = turn.on('change', (value) => {
      top.style.setProperty('--overpull', String(Math.min(1, Math.max(0, value))))
    })
    return () => {
      offProgress()
      offExtra()
      offTurn()
      cancelAnimationFrame(frame)
    }
  }, [progress, extra, turn, reduced])

  function settle(open: boolean) {
    setExpanded(open)
    extra.jump(0)
    turn.set(0)
    const target = Number(open)
    const value = progress.get()
    const distance = Math.abs(target - value)
    progress.stop()
    if (reduced || !distance) progress.set(target)
    else animate(progress, target, {
      duration: (open ? 0.46 : 0.36) * Math.sqrt(distance),
      ease: [0.36, 0.08, 0.2, 1],
    })
  }

  const isExpanded = useEffectEvent(() => expanded)
  const snap = useEffectEvent(settle)

  useEffect(() => {
    const screen = header.current!.parentElement!
    let start: { x: number; y: number; open: boolean; origin: number } | undefined
    let dragging = false
    let dropped = false
    let snapped = false
    let committed = false
    // Even a single fast swipe must show the row before turning and zooming.
    let queuedPull = 0
    function followPull(pull: number) {
      if (!reduced) turn.set(Math.min(1, pull * pullRange.current.distance / TURN_DISTANCE))
    }
    const stopListening = progress.on('change', (value) => {
      if (value === 1 && queuedPull) {
        followPull(queuedPull)
        animate(extra, queuedPull, { duration: 0.22, ease: 'easeInOut' })
        queuedPull = 0
      }
      if (value === 0) queuedPull = 0
    })
    function begin(event: TouchEvent | PointerEvent) {
      if (screen.scrollTop > 0 && !isExpanded()) return
      if ('touches' in event ? event.touches.length !== 1 : event.pointerType !== 'mouse' || event.button !== 0) return
      const point = 'touches' in event ? event.touches[0] : event
      const open = isExpanded()
      const origin = point.clientY + (open ? 0 : SNAP_DISTANCE)
      start = { x: point.clientX, y: point.clientY, open, origin }
      dragging = dropped = snapped = committed = false
    }
    function stretch(y: number) {
      if (!start || committed) return
      const pull = Math.min(1, Math.max(0, (y - start.origin) / pullRange.current.distance))
      committed = pull === 1
      if (reduced && !committed) return
      if (progress.get() < 1) queuedPull = pull
      else {
        followPull(pull)
        extra.stop()
        extra.set(pull)
      }
    }
    function move(event: TouchEvent | PointerEvent) {
      if (!start || ('touches' in event ? event.touches.length !== 1 : event.pointerType !== 'mouse')) return
      const { clientX, clientY } = 'touches' in event ? event.touches[0] : event
      const dy = clientY - start.y
      if (!dragging) {
        if (Math.abs(dy) < 5 && Math.abs(clientX - start.x) < 5) return
        const nativeScroll = dy < 0 ? !start.open : screen.scrollTop > 0
        if (Math.abs(clientX - start.x) >= Math.abs(dy) || nativeScroll || !event.cancelable) {
          start = undefined
          return
        }
        if ('pointerId' in event) screen.setPointerCapture(event.pointerId)
        extra.stop()
        const viewport = window.visualViewport
        const height = viewport?.height ?? window.innerHeight
        const available = Math.max(MIN_OPEN_PULL, height + (viewport?.offsetTop ?? 0) - start.origin)
        // A strong pull should be reachable without dragging to the bottom bezel.
        const distance = Math.max(MIN_OPEN_PULL, Math.min(available * 0.75, height * 0.44, MAX_OPEN_PULL))
        pullRange.current = { available, distance }
        dragging = true
      }
      if (event.cancelable) event.preventDefault()
      if (committed) return
      if (!start.open && !snapped && !dropped && !reduced && dy >= DROP_DISTANCE && dy < SNAP_DISTANCE) {
        dropped = true
        animate(progress, DROP_STAGE, { duration: 0.16, ease: 'easeOut' })
      }
      if (!snapped && (start.open ? dy <= -SNAP_DISTANCE : dy >= SNAP_DISTANCE)) {
        snapped = true
        snap(!start.open)
      }
      if (start.open !== snapped) stretch(clientY)
    }
    function finish(event: TouchEvent | PointerEvent) {
      if ('pointerType' in event && event.pointerType !== 'mouse') return
      if (dragging && start && start.open !== snapped && (event.type === 'touchend' || event.type === 'pointerup')) {
        const point = 'changedTouches' in event ? event.changedTouches[0] : event
        if (point && point.clientY >= start.origin + pullRange.current.distance) stretch(point.clientY)
      }
      if (dragging && dropped && !snapped) snap(false)
      if (!committed) queuedPull = 0
      if (dragging && !committed) {
        turn.set(0)
        if (extra.get()) animate(extra, 0, { duration: 0.3, ease: [0.18, 0.8, 0.24, 1] })
      }
      start = undefined
      dragging = false
    }
    function scroll() {
      const y = Math.max(0, screen.scrollTop)
      if (isExpanded() && !dragging && y > 0) snap(false)
      screen.classList.toggle('tabs-hidden', y > 0)
    }
    const controller = new AbortController()
    const { signal } = controller
    // Let the browser handle horizontal swipes and native vertical feed scrolling.
    screen.addEventListener('touchstart', begin, { signal, passive: true })
    screen.addEventListener('touchmove', move, { signal, passive: false })
    screen.addEventListener('touchend', finish, { signal })
    screen.addEventListener('touchcancel', finish, { signal })
    screen.addEventListener('pointerdown', begin, { signal })
    screen.addEventListener('pointermove', move, { signal })
    screen.addEventListener('pointerup', finish, { signal })
    screen.addEventListener('pointercancel', finish, { signal })
    screen.addEventListener('dragstart', (e) => { if (start) e.preventDefault() }, { signal })
    screen.addEventListener('scroll', scroll, { signal })
    return () => {
      stopListening()
      controller.abort()
    }
  }, [extra, progress, turn, reduced])

  return (
    <header className="bc-top bc-story-header" ref={header}>
      <div className="bc-row">
        <Link to="/profile" className="bc-story-profile" aria-label="Профиль">
          <Avatar />
        </Link>
        <button
          ref={toggle}
          className="bc-story-toggle"
          aria-controls={id}
          aria-expanded={expanded}
          aria-label={expanded ? 'Свернуть истории' : 'Раскрыть истории'}
          onClick={() => settle(!expanded)}
        />
        <Inbox />
      </div>
      <div className="bc-story-space">
        <div
          id={id}
          ref={rail}
          className="bc-rail bc-stories"
          inert={!expanded}
          onScroll={(e) => e.currentTarget.style.setProperty('--rail-offset', e.currentTarget.scrollLeft + 'px')}
        >
          {children}
        </div>
      </div>
    </header>
  )
}
