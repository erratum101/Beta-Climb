import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { syncDocumentChrome, useSession } from '../app/session'
import { loadGoogleScript, startGoogleSignIn } from '../shared/googleSignIn'
import { finishYandexSignIn, startYandexSignIn } from '../shared/yandexSignIn'

function GoogleMark() {
  return (
    <svg className="login-mark" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332C2.438 15.983 5.482 18 9 18z" />
      <path fill="#FBBC05" d="M3.964 10.707A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.707V4.961H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.039l3.007-2.332z" />
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0 5.482 0 2.438 2.017.957 4.961L3.964 7.293C4.672 5.163 6.656 3.58 9 3.58z" />
    </svg>
  )
}

function AppleMark() {
  return (
    <svg className="login-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M16.37 12.73c-.03-2.9 2.37-4.29 2.48-4.36-1.35-1.98-3.46-2.25-4.21-2.28-1.79-.18-3.5 1.05-4.41 1.05-.91 0-2.32-1.03-3.81-.99-1.96.03-3.77 1.14-4.78 2.9-2.04 3.54-.52 8.78 1.46 11.65.97 1.4 2.13 2.98 3.65 2.92 1.46-.06 2.02-.95 3.79-.95 1.77 0 2.27.95 3.81.92 1.58-.03 2.57-1.43 3.53-2.84 1.11-1.63 1.57-3.21 1.6-3.29-.03-.02-3.07-1.18-3.11-4.73zM13.77 4.79c.8-.97 1.34-2.32 1.19-3.67-1.15.05-2.55.77-3.38 1.74-.74.86-1.39 2.23-1.22 3.55 1.29.1 2.6-.65 3.41-1.62z"
      />
    </svg>
  )
}

function MailMark() {
  return (
    <svg className="login-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M4 6.75A2.75 2.75 0 0 1 6.75 4h10.5A2.75 2.75 0 0 1 20 6.75v10.5A2.75 2.75 0 0 1 17.25 20H6.75A2.75 2.75 0 0 1 4 17.25V6.75Zm2.16.62 5.22 3.9a1.05 1.05 0 0 0 1.24 0l5.22-3.9a1.25 1.25 0 0 0-.59-.37H6.75c-.22 0-.43.06-.59.37Zm12.34 1.72-4.62 3.46a2.55 2.55 0 0 1-3.06 0L6.2 9.09v8.16c0 .14.11.25.25.25h11.3c.14 0 .25-.11.25-.25V9.09Z"
      />
    </svg>
  )
}

function YandexMark() {
  return (
    <svg className="login-mark" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#FC3F1D" />
      <text x="12" y="16.4" textAnchor="middle" fill="#fff" fontSize="13" fontWeight="700" fontFamily="Arial, sans-serif">
        Я
      </text>
    </svg>
  )
}

function VkMark() {
  return (
    <svg className="login-mark" viewBox="0 0 24 24" aria-hidden="true">
      <text x="12" y="16.2" textAnchor="middle" fill="currentColor" fontSize="11" fontWeight="800" fontFamily="Arial, sans-serif">
        VK
      </text>
    </svg>
  )
}

export function LoginPage() {
  const navigate = useNavigate()
  const { profile, ready } = useSession()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [googleBusy, setGoogleBusy] = useState(false)
  const [yandexBusy, setYandexBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const yandexHandled = useRef(false)

  useEffect(() => {
    if (ready && profile) navigate('/climbs', { replace: true })
  }, [navigate, profile, ready])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.clearStatusBar = '1'
    syncDocumentChrome()
    return () => {
      delete root.dataset.clearStatusBar
      syncDocumentChrome()
    }
  }, [])

  useEffect(() => {
    void loadGoogleScript().catch(() => {})
  }, [])

  useEffect(() => {
    if (!ready || yandexHandled.current) return
    const params = new URLSearchParams(window.location.search)
    const code = params.get('code')
    const error = params.get('error')
    if (!code && !error) return
    yandexHandled.current = true
    const redirectUri = `${window.location.origin}/login`
    window.history.replaceState(null, '', '/login')
    if (!code || error) {
      setAuthError('Вход через Яндекс отменён.')
      return
    }
    setYandexBusy(true)
    void finishYandexSignIn(code, redirectUri)
      .then(() => enterApp())
      .catch((reason: unknown) => {
        setAuthError(reason instanceof Error ? reason.message : 'Не удалось войти через Яндекс.')
      })
      .finally(() => setYandexBusy(false))
  }, [ready])

  useLayoutEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.muted = true
    video.defaultMuted = true
    video.volume = 0
    video.playsInline = true
    video.autoplay = true
    video.loop = true
    video.controls = false
    video.removeAttribute('controls')
    video.setAttribute('playsinline', '')
    video.setAttribute('webkit-playsinline', 'true')

    let alive = true
    let pending = false
    let blocked = false

    const start = (force = false) => {
      if (!alive) return
      video.muted = true
      video.defaultMuted = true
      if (!video.paused && !video.ended) return
      if (pending || (blocked && !force)) return
      pending = true
      const task = video.play()
      if (!task) {
        pending = false
        return
      }
      task.then(() => {
        pending = false
        blocked = false
      }).catch((error: unknown) => {
        pending = false
        if (error instanceof DOMException && error.name === 'NotAllowedError') blocked = true
      })
    }

    const unlock = () => {
      blocked = false
      start(true)
    }

    const onPause = () => {
      if (!alive || document.visibilityState === 'hidden') return
      start()
    }

    const onEnded = () => {
      if (!alive) return
      if (Number.isFinite(video.duration)) video.currentTime = 0
      blocked = false
      start(true)
    }

    const onVisible = () => {
      if (document.visibilityState === 'hidden') return
      blocked = false
      start(true)
    }

    const kick = () => start(false)
    video.addEventListener('loadeddata', kick)
    video.addEventListener('canplay', kick)
    video.addEventListener('pause', onPause)
    video.addEventListener('ended', onEnded)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true })
    start(true)

    return () => {
      alive = false
      video.removeEventListener('loadeddata', kick)
      video.removeEventListener('canplay', kick)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('ended', onEnded)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pointerdown', unlock, true)
    }
  }, [])

  function enterApp() {
    if (!ready || profile) return
    try {
      sessionStorage.setItem('beta-climb.desktop-app', '1')
    } catch {
      /* private mode */
    }
    navigate('/onboarding', { replace: true })
  }

  function signInGoogle() {
    if (!ready || profile || googleBusy) return
    setAuthError('')
    setGoogleBusy(true)
    void startGoogleSignIn()
      .then((account) => {
        if (account) enterApp()
      })
      .catch((error: unknown) => {
        setAuthError(error instanceof Error ? error.message : 'Не удалось войти через Google.')
      })
      .finally(() => setGoogleBusy(false))
  }

  const waiting = !ready || Boolean(profile) || googleBusy || yandexBusy

  return (
    <div className="screen login-screen">
      <h1 className="visually-hidden">Вход</h1>
      <div className="login-media" aria-hidden="true">
        <video
          ref={videoRef}
          src="/bg.mp4"
          poster="/bg.webp"
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
        />
      </div>
      <div className="login-sheet">
        {authError ? <p className="login-error" role="alert">{authError}</p> : null}
        <button type="button" className="login-btn is-google" disabled={waiting} onClick={signInGoogle}>
          <GoogleMark />
          <span>Вход через Google</span>
        </button>
        <button type="button" className="login-btn is-apple" disabled={waiting} onClick={enterApp}>
          <AppleMark />
          <span>Вход через Apple</span>
        </button>
        <button type="button" className="login-btn is-yandex" disabled={waiting} onClick={startYandexSignIn}>
          <YandexMark />
          <span>Вход через Яндекс</span>
        </button>
        <button type="button" className="login-btn is-vk" disabled={waiting} onClick={enterApp}>
          <VkMark />
          <span>Вход через VK</span>
        </button>
        <button type="button" className="login-btn is-email" disabled={waiting} onClick={() => navigate('/register')}>
          <MailMark />
          <span>Вход по имейлу</span>
        </button>
      </div>
    </div>
  )
}
