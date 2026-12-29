import { useEffect, useMemo, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation, useOutlet } from 'react-router-dom'
import { useSession } from './session'
import {
  CAPTURE_GUIDE_STEPS,
  captureGuideSeen,
  markCaptureGuideSeen,
  CaptureGuideBody,
  CaptureSource,
  useSourceHandoff,
} from '../features/capture/CaptureGuide'
import { BottomNav } from '../shared/ui/BottomNav'
import { ScreenStack, usePreviousStep } from './SwipeBack'
import { useClientKind } from '../shared/clientKind'
import { LandingPage } from '../pages/LandingPage'
import { SplashPage, SPLASH_ENTER_KEY, hasOpenedApp } from '../pages/SplashPage'
import { readRememberedRoute } from '../shared/routeMemory'
import { readClipSession } from '../features/capture/clipSession'
import { OnboardingPage, ProfilePage } from '../pages/ProfilePage'
import { HomePage } from '../pages/HomePage'
import { WallPage } from '../pages/WallPage'
import { ClimbsPage } from '../pages/ClimbsPage'
import { SavedPage, NotificationsPage } from '../pages/LibraryPages'
import { HistoryPage } from '../pages/HistoryPage'
import { NewAttemptPage } from '../pages/NewAttemptPage'
import { ProcessingPage } from '../pages/ProcessingPage'
import { AnalysisPage } from '../pages/AnalysisPage'
import { ComparePage } from '../pages/ComparePage'
import { RatingPage } from '../pages/RatingPage'
import { LoginPage } from '../pages/LoginPage'
import { RegisterPage } from '../pages/RegisterPage'

function RequireProfile() {
  const { profile, ready } = useSession()
  // A restored URL mounts here directly, bypassing the normal /app intro.
  const [restoring, setRestoring] = useState(!hasOpenedApp() && (!ready || document.documentElement.classList.contains('splash-entry')))
  if (restoring) return <SplashPage onResume={() => setRestoring(false)} />
  if (!ready) return null
  if (!profile) return <Navigate to="/login" replace />
  return <Outlet />
}

function AppEntry() {
  const { profile, ready } = useSession()
  if (!hasOpenedApp()) return <SplashPage />
  if (!ready) return null
  return <Navigate to={profile ? readRememberedRoute() ?? '/home' : '/login'} replace />
}

function TabsLayout() {
  const location = useLocation()
  const outlet = useOutlet()
  const [guideOpen, setGuideOpen] = useState(false)
  const [guideStep, setGuideStep] = useState(0)
  const [resume, setResume] = useState(() => readClipSession(location.pathname + location.search))
  const sourceHandoff = useSourceHandoff(!!resume)
  const [splashPath, setSplashPath] = useState(() =>
    sessionStorage.getItem(SPLASH_ENTER_KEY) === '1' ? location.pathname : null,
  )
  const splashEnter = splashPath === location.pathname

  useEffect(() => {
    if (splashPath === null) return
    sessionStorage.removeItem(SPLASH_ENTER_KEY)
    if (location.pathname !== splashPath) {
      setSplashPath(null)
      return
    }
    const timer = window.setTimeout(() => setSplashPath(null), 1100)
    return () => window.clearTimeout(timer)
  }, [splashPath, location.pathname])

  useEffect(() => {
    setGuideOpen(false)
    setGuideStep(0)
    if (!resume) sourceHandoff.reset()
  }, [location.pathname])

  const guide = useMemo(
    () => ({
      open: guideOpen,
      step: guideStep,
      start() {
        if (captureGuideSeen()) {
          sourceHandoff.openSource()
          return
        }
        sourceHandoff.reset()
        setGuideStep(0)
        setGuideOpen(true)
      },
      back() {
        if (guideStep === 0) {
          setGuideOpen(false)
          return
        }
        setGuideStep(guideStep - 1)
      },
      next() {
        if (guideStep >= CAPTURE_GUIDE_STEPS.length - 1) {
          markCaptureGuideSeen()
          sourceHandoff.openSource()
          return
        }
        setGuideStep(guideStep + 1)
      },
    }),
    [guideOpen, guideStep, sourceHandoff.openSource],
  )

  usePreviousStep(guideOpen && !sourceHandoff.source, guide.back)

  const shellClass = [
    'app-shell',
    splashEnter ? 'is-splash-enter' : '',
    guide.open ? 'is-guide' : '',
    sourceHandoff.leaving ? 'is-leaving' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={shellClass}>
      <div className="app-field" inert={sourceHandoff.leaving}>
        <div className={guide.open ? 'field-stage is-guide' : 'field-stage'}>
          <div className="route-transition">
            <div className="bc-outlet" inert={guide.open}>
              {outlet}
            </div>
          </div>
          <div className="home-guide" aria-hidden={!guide.open} inert={!guide.open}>
            <CaptureGuideBody step={guide.step} />
          </div>
        </div>
      </div>
      <div inert={sourceHandoff.leaving}>
        <BottomNav guide={guide} />
      </div>
      {sourceHandoff.source ? <CaptureSource resume={resume} onBack={() => {
        setResume(null)
        sourceHandoff.reset()
      }} /> : null}
    </div>
  )
}

export function AppRouter() {
  const location = useLocation()
  const kind = useClientKind()

  let openedApp = false
  try {
    if (location.pathname === '/login') sessionStorage.setItem('beta-climb.desktop-app', '1')
    openedApp = sessionStorage.getItem('beta-climb.desktop-app') === '1'
  } catch {
    openedApp = false
  }

  if ((kind === 'desktop' && !openedApp) || (kind === 'mobile' && location.pathname === '/')) {
    return <LandingPage mode={kind === 'desktop' ? 'desktop' : 'mobile'} />
  }

  return (
    <ScreenStack>{location => (
      <Routes location={location}>
        <Route path="/" element={<AppEntry />} />
        <Route path="/app" element={<AppEntry />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/welcome" element={<Navigate to="/home" replace />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route element={<RequireProfile />}>
          <Route element={<TabsLayout />}>
            <Route path="/home" element={<HomePage />} />
            <Route path="/climbs" element={<ClimbsPage />} />
            <Route path="/search" element={<ClimbsPage search />} />
            <Route path="/saved" element={<SavedPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/rating" element={<RatingPage />} />
          </Route>
          <Route path="/climbs/:id" element={<WallPage />} />
          <Route path="/attempt/new" element={<NewAttemptPage />} />
          <Route path="/attempt/:id/processing" element={<ProcessingPage />} />
          <Route path="/attempt/:id" element={<AnalysisPage />} />
          <Route path="/compare/:id" element={<ComparePage />} />
        </Route>
        <Route path="*" element={<Navigate to={kind === 'mobile' ? '/app' : '/'} replace />} />
      </Routes>
    )}</ScreenStack>
  )
}
