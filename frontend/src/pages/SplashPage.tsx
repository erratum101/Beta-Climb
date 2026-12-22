import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { isResumeEntry, readRememberedRoute } from '../shared/routeMemory'
import { SiteIntro } from './SiteIntro'

export const SPLASH_ENTER_KEY = 'beta-climb.from-splash'

const SPLASH_ENTER_PATHS = new Set(['/onboarding', '/welcome', '/home', '/climbs', '/history', '/profile'])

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

  function finish() {
    const saved = readRememberedRoute()
    let href = saved && isResumeEntry(window.location.pathname) ? saved : profile ? '/home' : '/onboarding'
    const path = href.split(/[?#]/)[0]
    if (path === '/login' || path === '/register') href = '/onboarding'
    markSplashArrival(href)
    navigate(href, { replace: true })
  }

  return (
    <div className="screen splash-screen">
      <h1 className="visually-hidden">Beta Climb</h1>
      <div className="splash-cover" aria-hidden="true" />
      <SiteIntro ready={ready} onExit={() => {}} onDone={finish} />
    </div>
  )
}
