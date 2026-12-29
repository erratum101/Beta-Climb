import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { SCREEN_HANDOFF_MS, prefersReducedMotion } from './motion'

type Phase = 'settled' | 'leaving' | 'entering' | 'in'

export function RouteTransition({
  transitionKey,
  animate = true,
  name,
  children,
}: {
  transitionKey: string
  animate?: boolean
  name: 'screen' | 'pane'
  children: ReactNode
}) {
  const [shownKey, setShownKey] = useState(transitionKey)
  const [phase, setPhase] = useState<Phase>('settled')
  const [settled, setSettled] = useState(false)
  const previousView = useRef(children)
  const live = shownKey === transitionKey

  // A group of tabs keeps the same outer key while its visible route changes.
  useLayoutEffect(() => {
    if (live) previousView.current = children
  }, [live, children])

  useLayoutEffect(() => {
    if (shownKey === transitionKey) {
      // The user can return to this tab while the exit timer is still pending.
      setPhase((current) => current === 'leaving' ? 'settled' : current)
      return
    }
    if (!animate || prefersReducedMotion()) {
      setPhase('settled')
      setShownKey(transitionKey)
      return
    }

    // Wait a frame so the outgoing screen is painted, then fade it.
    // Keep the longer tutorial handoff for whole screens only.
    let abort = false
    let timer = 0
    const frame = requestAnimationFrame(() => {
      if (abort) return
      setPhase('leaving')
      timer = window.setTimeout(() => {
        if (abort) return
        setSettled(true)
        setPhase('entering')
        setShownKey(transitionKey)
      }, name === 'pane' ? 140 : SCREEN_HANDOFF_MS)
    })

    return () => {
      abort = true
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [animate, name, shownKey, transitionKey])

  useEffect(() => {
    if (phase !== 'entering') return
    const frame = requestAnimationFrame(() => setPhase('in'))
    return () => cancelAnimationFrame(frame)
  }, [phase])

  useEffect(() => {
    if (phase !== 'in') return
    const timer = window.setTimeout(() => setPhase('settled'), 240)
    return () => window.clearTimeout(timer)
  }, [phase])

  const shellClass = ['route-transition', phase === 'leaving' ? 'is-leaving' : '', settled ? 'is-settled' : '']
    .filter(Boolean)
    .join(' ')
  const layerClass = [
    'route-enter-layer',
    phase === 'entering' || phase === 'in' ? 'is-entering' : '',
    phase === 'in' ? 'is-in' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={shellClass}>
      <div className={layerClass} key={shownKey} data-route-layer={name}>
        {live ? children : previousView.current}
      </div>
    </div>
  )
}
