import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { mountCanvasLoop, releaseBackgroundLoop } from '../shared/hiddenLoop'
import { isResumeEntry, readRememberedRoute } from '../shared/routeMemory'
import { SiteIntro } from './SiteIntro'

export const SPLASH_ENTER_KEY = 'beta-climb.from-splash'

const SPLASH_ENTER_PATHS = new Set(['/login', '/register', '/welcome', '/home', '/climbs', '/history', '/profile'])

export function useSplashEnter() {
  const [enter, setEnter] = useState(() => {
    try {
      return sessionStorage.getItem(SPLASH_ENTER_KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    if (!enter) return
    try {
      sessionStorage.removeItem(SPLASH_ENTER_KEY)
    } catch {
      /* private mode */
    }
    const timer = window.setTimeout(() => setEnter(false), 700)
    return () => window.clearTimeout(timer)
  }, [enter])

  return enter
}

function markSplashArrival(href: string) {
  const path = href.split(/[?#]/)[0]
  try {
    if (SPLASH_ENTER_PATHS.has(path)) sessionStorage.setItem(SPLASH_ENTER_KEY, '1')
    else sessionStorage.removeItem(SPLASH_ENTER_KEY)
  } catch {
    /* private mode */
  }
}

export function SplashPage() {
  const navigate = useNavigate()
  const { profile, ready } = useSession()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [videoReady, setVideoReady] = useState(false)
  const showVideo = ready && !profile

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    return mountCanvasLoop(canvas, '/bg.mp4', () => setVideoReady(true))
  }, [])

  function finish() {
    const saved = readRememberedRoute()
    let href = saved && isResumeEntry(window.location.pathname) ? saved : profile ? '/climbs' : '/login'
    const path = href.split(/[?#]/)[0]
    if (path === '/onboarding') href = '/login'
    if (path !== '/login') releaseBackgroundLoop()
    markSplashArrival(href)
    navigate(href, { replace: true })
  }

  return (
    <div className="screen splash-screen">
      <h1 className="visually-hidden">Beta Climb</h1>
      <canvas ref={canvasRef} className="splash-primer" aria-hidden="true" />
      <div className="splash-cover" aria-hidden="true" />
      <SiteIntro ready={ready && (!showVideo || videoReady)} onExit={() => {}} onDone={finish} />
    </div>
  )
}
