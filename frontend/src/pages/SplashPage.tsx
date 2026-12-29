import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { isResumeEntry, readRememberedRoute } from '../shared/routeMemory'
import { SiteIntro } from './SiteIntro'
import { useLoginBackground } from './loginBackground'

export const SPLASH_ENTER_KEY = 'beta-climb.from-splash'
const OPENED_KEY = 'beta-climb.opened'
let opened = false
export function hasOpenedApp() {
  try { return opened || sessionStorage.getItem(OPENED_KEY) === '1' } catch { return opened }
}

const SPLASH_ENTER_PATHS = new Set(['/login', '/onboarding', '/home', '/climbs', '/history', '/profile', '/rating'])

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

export function markSplashArrival(href: string) {
  const path = href.split(/[?#]/)[0]
  try {
    if (SPLASH_ENTER_PATHS.has(path)) sessionStorage.setItem(SPLASH_ENTER_KEY, '1')
    else sessionStorage.removeItem(SPLASH_ENTER_KEY)
  } catch {
    /* private mode */
  }
}

export function SplashPage({ onResume }: { onResume?: () => void }) {
  const navigate = useNavigate()
  const { profile, ready } = useSession()
  const { host, ready: videoReady } = useLoginBackground(ready && !profile)

  function finish() {
    opened = true
    try { sessionStorage.setItem(OPENED_KEY, '1') } catch { /* private mode */ }
    if (onResume) {
      markSplashArrival(profile ? window.location.pathname : '/login')
      onResume()
      return
    }
    const saved = readRememberedRoute()
    const href = saved && isResumeEntry(window.location.pathname) ? saved : profile ? '/home' : '/login'
    markSplashArrival(href)
    navigate(href, { replace: true })
  }

  return (
    <div className="screen splash-screen">
      <h1 className="visually-hidden">Beta Climb</h1>
      <div ref={host} className="login-media" aria-hidden="true" />
      {(!videoReady || profile) && <div className="splash-cover" aria-hidden="true" />}
      <SiteIntro ready={ready && (!!profile || videoReady)} onExit={() => {}} onDone={finish} />
    </div>
  )
}
