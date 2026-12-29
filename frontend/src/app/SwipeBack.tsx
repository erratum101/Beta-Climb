import { Activity, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType, type Location } from 'react-router-dom'
import { prefersReducedMotion } from '../shared/ui/motion'
import { flushSync } from 'react-dom'

// Nested screens can supply a previous step without invoking a form's Cancel action.
type StepRequest = CustomEvent<{ back?: () => void }>
export function usePreviousStep(enabled: boolean, back: () => void) {
  useLayoutEffect(() => {
    if (!enabled) return
    const register = (event: Event) => { (event as StepRequest).detail.back = back }
    window.addEventListener('beta-previous-step', register)
    return () => window.removeEventListener('beta-previous-step', register)
  }, [enabled, back])
}

function previousStep(back: () => void) {
  if (!document.startViewTransition || prefersReducedMotion()) return back()
  const html = document.documentElement
  html.classList.add('step-back')
  const slide = document.startViewTransition(() => flushSync(back))
  void slide.finished.finally(() => html.classList.remove('step-back'))
}

type Frame = { location: Location; index: number }
const root = /^\/(?:app|login|register|onboarding|welcome)?$/
const loading = '.splash-screen, .video-progress, .review-loading, [aria-busy="true"]'

function parentPath(location: Location) {
  const { pathname, state } = location
  if (screenId(location) === '/profile/settings') return '/profile'
  if (pathname === '/onboarding' || pathname === '/register') return '/login'
  if (root.test(pathname) || pathname === '/home') return
  if (typeof state?.from === 'string' && /^\/[^/]/.test(state.from) && state.from !== pathname) return state.from
  if (pathname.startsWith('/compare/')) return pathname.replace('/compare/', '/attempt/')
  if (pathname.startsWith('/climbs/') || pathname === '/search') return '/climbs'
  if (pathname.startsWith('/attempt/') && pathname !== '/attempt/new') return '/history'
  return '/home'
}

function screenId({ pathname, search }: Location) {
  return pathname === '/profile' && new URLSearchParams(search).has('settings') ? '/profile/settings' : pathname
}

export function ScreenStack({ children }: { children: (location: Location) => ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const action = useNavigationType()
  const host = useRef<HTMLDivElement>(null)
  const current = { location, index: window.history.state?.idx ?? 0 }
  const [stack, setStack] = useState<Frame[]>([current])
  const [leaving, setLeaving] = useState<Frame>()
  const [preview, setPreview] = useState(false)
  const replacing = useRef(false)
  const [outgoing, setOutgoing] = useState<Frame>()
  const top = stack.at(-1)!
  const parent = stack.at(-2)

  if (top.location !== location) {
    const found = stack.findIndex(frame => screenId(frame.location) === screenId(location))
    const reset = root.test(location.pathname) || root.test(top.location.pathname) || location.pathname === '/home' && found < 0
    // Revisiting a cached tab via a link is still a forward navigation.
    const back = replacing.current || (!reset && action === 'POP' && current.index < top.index)
    const keep = found >= 0 ? found : stack.length - Number(action === 'REPLACE')
    setStack(reset || (back && found < 0) ? [current] : [...stack.slice(0, keep), current].slice(-8))
    const animate = screenId(top.location) !== screenId(location) && !prefersReducedMotion()
    setLeaving(back && animate ? top : undefined)
    setOutgoing(!back && animate && !root.test(top.location.pathname) && !root.test(location.pathname) ? top : undefined)
    setPreview(false)
  }

  useLayoutEffect(() => {
    if (!outgoing) return
    const layer = host.current!.lastElementChild as HTMLElement
    const old = layer.previousElementSibling!
    if (layer.querySelector(loading) || old.querySelector(loading)) {
      setOutgoing(undefined)
      return
    }
    // Blend over an opaque previous screen so the background never flashes through.
    const timing = { duration: 380, fill: 'both' as const }
    const content = (screen: Element) => screen.querySelector('.bc-outlet') ?? screen.querySelector(':scope > main')
    const shrink = content(old)?.animate([
      { transform: 'scale(1)', easing: 'ease-out' },
      { transform: 'scale(.98)', offset: 0.55 },
      { transform: 'scale(.98)' },
    ], timing)
    const reveal = { offset: 0.28, easing: 'cubic-bezier(.25,.65,.3,1)' }
    const grow = content(layer)?.animate([
      { transform: 'scale(.98)' },
      { ...reveal, transform: 'scale(.98)' },
      { transform: 'scale(1)' },
    ], timing)
    const blend = layer.animate([{ opacity: 0 }, { ...reveal, opacity: 0 }, { opacity: 1 }], timing)
    const animations = [blend, shrink, grow].filter((item): item is Animation => !!item)
    // A slow first paint must not consume the whole transition.
    for (const animation of animations) animation.pause()
    let last = 0
    let elapsed = 0
    function tick(now: number) {
      if (last) elapsed += Math.min(32, now - last)
      last = now
      if (elapsed >= timing.duration) {
        setOutgoing(undefined)
        return
      }
      for (const animation of animations) animation.currentTime = elapsed
      frame = requestAnimationFrame(tick)
    }
    let frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      for (const animation of animations) animation.cancel()
    }
  }, [outgoing])

  useLayoutEffect(() => {
    replacing.current = false
    if (!leaving) return
    const node = host.current!.lastElementChild as HTMLElement
    const slide = node.animate([{ transform: getComputedStyle(node).transform }, { transform: 'translateX(100%)' }],
      { duration: 235, easing: 'cubic-bezier(.2,.7,.25,1)', fill: 'forwards' })
    slide.onfinish = () => setLeaving(undefined)
    return () => slide.cancel()
  }, [leaving])

  useLayoutEffect(() => {
    if (leaving) return
    const node = host.current!.lastElementChild as HTMLElement
    const fallback = parentPath(location)
    let start: Touch | undefined
    let step: (() => void) | undefined
    let distance = 0
    function cancel() {
      start = undefined
      if (!distance) return
      const from = node.style.transform
      distance = 0
      node.style.transform = ''
      const reset = node.animate([{ transform: from }, { transform: 'translateX(0)' }], { duration: 150, easing: 'ease-out' })
      reset.onfinish = () => setPreview(false)
    }
    function begin(event: TouchEvent) {
      cancel()
      const touch = event.touches[0]
      if (event.touches.length !== 1 || touch.clientX > 36) return
      if (node.querySelector(loading) || document.querySelector('dialog[open] .video-progress, .review-progress')) return
      if (event.target instanceof Element && event.target.closest('input[type="range"]')) return
      const request: StepRequest = new CustomEvent('beta-previous-step', { detail: {} })
      window.dispatchEvent(request)
      step = request.detail.back
      if (!step && (document.querySelector('dialog[open], .capture-source.is-closing') || !fallback)) return
      start = touch
    }
    function move(event: TouchEvent) {
      if (!start) return
      const dx = event.touches[0].clientX - start.clientX
      const dy = Math.abs(event.touches[0].clientY - start.clientY)
      if (dx < -8 || (dy > 10 && dy > dx)) return cancel()
      if (dx <= 8 && !distance) return
      if (event.cancelable) event.preventDefault()
      if (step || !parent || prefersReducedMotion()) return
      if (!distance) flushSync(() => setPreview(true))
      distance = Math.max(1, dx)
      node.style.transform = 'translate3d(' + distance + 'px,0,0)'
    }
    function end(event: TouchEvent) {
      if (!start) return
      const last = event.changedTouches[0]
      const dx = last.clientX - start.clientX
      if (dx < 72 || dx < 2 * Math.abs(last.clientY - start.clientY) || node.querySelector(loading) ||
        document.querySelector('dialog[open] .video-progress, .review-progress')) return cancel()
      if (event.cancelable) event.preventDefault()
      start = undefined
      if (step) return previousStep(step)
      if (parent && parent.index < top.index) navigate(parent.index - top.index)
      else if (fallback) {
        replacing.current = true
        navigate(fallback, { replace: true, state: location.state?.parent })
      }
    }
    function pop(event: PopStateEvent) {
      if (event.state?.idx < top.index && (node.querySelector(loading) || document.querySelector('dialog[open] .video-progress'))) {
        event.stopImmediatePropagation()
        window.history.go(top.index - event.state.idx)
        cancel()
      }
    }
    const controller = new AbortController()
    const options = { capture: true, signal: controller.signal }
    window.addEventListener('popstate', pop, options)
    window.addEventListener('touchstart', begin, { ...options, passive: true })
    window.addEventListener('touchmove', move, { ...options, passive: false })
    window.addEventListener('touchend', end, { ...options, passive: false })
    window.addEventListener('touchcancel', cancel, options)
    return () => controller.abort()
  }, [location, navigate, leaving, parent, top])

  const layers = leaving ? [...stack, leaving] : [...stack]
  // A return to a cached tab can remove the outgoing page from the stack.
  if (outgoing && !layers.includes(outgoing)) layers.splice(-1, 0, outgoing)
  return <div ref={host} className="route-transition screen-stack">
    {layers.map(frame => (
      <Activity key={screenId(frame.location)} mode={frame === top || frame === leaving || frame === outgoing || (preview && frame === parent) ? 'visible' : 'hidden'}>
        <div className="route-enter-layer" inert={frame !== top || !!leaving} data-route-layer="screen">
          {children(frame.location)}
        </div>
      </Activity>
    ))}
  </div>
}
