import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { syncDocumentChrome, syncStatusChrome, useSession } from '../app/session'
import { ageFromIso, profileFromAccount } from '../shared/accountProfile'
import { storeAvatar } from '../shared/avatar'
import { loadGoogleScript, startGoogleSignIn } from '../shared/googleSignIn'
import { LoginWelcome } from '../features/onboarding/LoginWelcome'
import { SPLASH_ENTER_KEY, useSplashEnter } from './SplashPage'
import { loginWithEmail } from '../shared/emailAuth'
import ScrollFloat from '../shared/ui/ScrollFloat'
import { listDeviceAccounts, type DeviceAccount } from '../shared/deviceAccounts'
import { finishYandexSignIn, startYandexSignIn } from '../shared/yandexSignIn'

const LOGIN_TITLE = 'Войдите по имейлу или через сервис'
const ACCOUNT_TITLE = 'Выберите аккаунт'
const SIGNUP_TITLE = 'Зарегистрируйтесь через почту и пароль'

function LoginTitle({ text }: { text: string }) {
  return (
    <ScrollFloat
      key={text}
      as="h2"
      containerClassName="login-auth-title"
      textClassName="login-auth-title-text"
      effect="float"
      splitBy="chars"
      direction="up"
      order="start"
      animationDuration={0.2}
      ease="back.inOut(2)"
      scrollStart="top 140%"
      playOnEnter
      stagger={0.02}
      distance={120}
      stretch={2.3}
    >
      {text}
    </ScrollFloat>
  )
}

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

function YandexMark() {
  return (
    <svg className="login-mark" viewBox="2.04 2 20 20" aria-hidden="true">
      <path fill="#FC3F1D" d="M2.04 12c0-5.523 4.476-10 10-10 5.522 0 10 4.477 10 10s-4.478 10-10 10c-5.524 0-10-4.477-10-10z" />
      <path fill="#fff" d="M13.32 7.666h-.924c-1.694 0-2.585.858-2.585 2.123 0 1.43.616 2.1 1.881 2.959l1.045.704-3.003 4.487H7.49l2.695-4.014c-1.55-1.111-2.42-2.19-2.42-4.015 0-2.288 1.595-3.85 4.62-3.85h3.003v11.868H13.32V7.666z" />
    </svg>
  )
}

const SLIDE_GRIP = 108

function authLayer(pop: HTMLElement | null) {
  return pop?.closest<HTMLElement>('.login-pop-layer') ?? null
}

function focusField(event: ReactPointerEvent<HTMLInputElement>) {
  const input = event.currentTarget
  if (document.activeElement === input) return
  // Не даём текущему полю потерять фокус до перехода: иначе клавиатура закрывается и открывается заново.
  event.preventDefault()
  input.focus({ preventScroll: true })
}

function focusNextField(event: ReactKeyboardEvent<HTMLInputElement>) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
  const form = event.currentTarget.form
  if (!form) return
  const fields = Array.from(form.querySelectorAll<HTMLInputElement>('input')).filter((input) => {
    if (input.disabled || input.tabIndex < 0) return false
    return !input.closest('[inert]')
  })
  const next = fields[fields.indexOf(event.currentTarget) + 1]
  if (!next) return
  event.preventDefault()
  next.focus({ preventScroll: true })
}

export function LoginPage() {
  const navigate = useNavigate()
  const { profile, ready, openAccount, saveProfile } = useSession()
  const splashEnter = useSplashEnter()
  const mediaRef = useRef<HTMLVideoElement>(null)
  const [googleBusy, setGoogleBusy] = useState(false)
  const [yandexBusy, setYandexBusy] = useState(false)
  const [emailBusy, setEmailBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [authOpen, setAuthOpen] = useState(false)
  const [authMounted, setAuthMounted] = useState(false)
  const [emailMode, setEmailMode] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [signingUp, setSigningUp] = useState(false)
  const [slide, setSlide] = useState(0)
  const [sliding, setSliding] = useState(false)
  const [settling, setSettling] = useState(false)
  const [committed, setCommitted] = useState(false)
  const [deviceAccounts] = useState<DeviceAccount[]>(listDeviceAccounts)
  const yandexHandled = useRef(false)
  const attemptRef = useRef(0)
  const closeAuthRef = useRef<() => void>(() => {})
  const emailLock = useRef(false)
  const trackRef = useRef<HTMLDivElement>(null)
  const gripRef = useRef<HTMLSpanElement>(null)
  const gripWidthRef = useRef(SLIDE_GRIP)
  const [gripWidth, setGripWidth] = useState(SLIDE_GRIP)
  const closeRef = useRef<HTMLButtonElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const slideRef = useRef(0)
  const settleFrame = useRef(0)
  const retractRef = useRef(false)
  const keyboardShownRef = useRef(false)
  const keyboardHoldRef = useRef(false)
  const ignoreScrimRef = useRef(0)
  const dragRef = useRef<{ pointer: number; startX: number; start: number; max: number } | null>(null)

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
    syncStatusChrome()
  }, [committed])

  useEffect(() => {
    void loadGoogleScript().catch(() => {})
  }, [])

  useEffect(() => {
    if (!ready || yandexHandled.current) return
    const params = new URLSearchParams(window.location.search)
    const code = params.get('code')
    const error = params.get('error')
    const state = params.get('state')
    if (!code && !error) return
    yandexHandled.current = true
    const redirectUri = `${window.location.origin}/login`
    window.history.replaceState(null, '', '/login')
    if (!code || error) {
      attemptRef.current += 1
      setYandexBusy(false)
      setGoogleBusy(false)
      setEmailBusy(false)
      emailLock.current = false
      setAuthError('')
      setCommitted(false)
      setAuthOpen(false)
      slideRef.current = 0
      setSlide(0)
      return
    }
    const attempt = ++attemptRef.current
    const track = trackRef.current
    if (track) {
      const max = Math.max(0, track.clientWidth - gripWidthRef.current)
      slideRef.current = max
      setSlide(max)
    }
    setCommitted(true)
    setAuthOpen(true)
    setYandexBusy(true)
    void finishYandexSignIn(code, redirectUri, state)
      .then((account) => {
        if (attempt !== attemptRef.current) return
        return enterWithAccount({
          name: account.name,
          email: account.email,
          ageYears: ageFromIso(account.birthday),
          gender: account.sex,
          picture: account.picture,
        })
      })
      .catch((reason: unknown) => {
        if (attempt !== attemptRef.current) return
        setAuthError(reason instanceof Error ? reason.message : 'Не удалось войти через Яндекс.')
      })
      .finally(() => {
        if (attempt === attemptRef.current) setYandexBusy(false)
      })
  }, [ready])

  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      const params = new URLSearchParams(window.location.search)
      if (params.get('code') || params.get('error') || !event.persisted) return
      attemptRef.current += 1
      setGoogleBusy(false)
      setYandexBusy(false)
      setEmailBusy(false)
      emailLock.current = false
      setAuthError('')
      setCommitted(false)
      setAuthOpen(false)
      setSigningUp(false)
      slideRef.current = 0
      setSlide(0)
    }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [])

  useLayoutEffect(() => {
    const video = mediaRef.current
    if (!video) return
    let alive = true
    let pending = false
    let blocked = false

    video.muted = true
    video.defaultMuted = true
    video.volume = 0
    video.playsInline = true
    video.autoplay = true
    video.loop = true
    video.controls = false
    video.preload = 'auto'
    video.removeAttribute('controls')
    video.setAttribute('muted', '')
    video.setAttribute('autoplay', '')
    video.setAttribute('playsinline', '')
    video.setAttribute('webkit-playsinline', 'true')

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
        const denied = error instanceof DOMException && error.name === 'NotAllowedError'
        if (denied && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) blocked = true
      })
    }

    const unlock = () => {
      blocked = false
      start(true)
    }

    const onPause = () => {
      if (!alive || video.ended || document.visibilityState === 'hidden') return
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

    const kick = () => start(true)
    video.addEventListener('loadeddata', kick)
    video.addEventListener('canplay', kick)
    video.addEventListener('pause', onPause)
    video.addEventListener('ended', onEnded)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onVisible)
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true })
    window.addEventListener('touchstart', unlock, { capture: true, passive: true })
    const timer = window.setInterval(() => {
      if (!alive || document.visibilityState === 'hidden') return
      if (video.paused) start(false)
    }, 300)
    start(true)

    return () => {
      alive = false
      window.clearInterval(timer)
      video.removeEventListener('loadeddata', kick)
      video.removeEventListener('canplay', kick)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('ended', onEnded)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onVisible)
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('touchstart', unlock, true)
    }
  }, [])

  useEffect(() => {
    if (!authOpen) return
    setAuthMounted(true)
  }, [authOpen])

  useLayoutEffect(() => {
    const grip = gripRef.current
    if (!grip) return
    const apply = () => {
      const width = Math.ceil(grip.offsetWidth)
      if (width <= 0 || width === gripWidthRef.current) return
      gripWidthRef.current = width
      setGripWidth(width)
    }
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(grip)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (!committed) return
    const track = trackRef.current
    if (!track) return
    const max = Math.max(0, track.clientWidth - gripWidthRef.current)
    if (Math.abs(slideRef.current - max) > 1) moveSlide(max)
  }, [committed, signingUp, gripWidth])

  useLayoutEffect(() => {
    if (!authMounted || !authOpen) return
    const track = trackRef.current
    const pop = popRef.current
    const screen = track?.closest('.login-screen')
    if (!track || !pop || !screen) return
    const from = track.getBoundingClientRect()
    const host = screen.getBoundingClientRect()
    const px = (value: number) => `${Math.round(value * 100) / 100}px`
    pop.style.setProperty('--login-from-left', px(from.left - host.left))
    pop.style.setProperty('--login-from-right', px(host.right - from.right))
    pop.style.setProperty('--login-from-bottom', px(host.bottom - from.bottom))
    pop.style.setProperty('--login-from-height', px(from.height))
    pop.style.setProperty('--login-from-radius', px(from.height / 2))
    const body = pop.querySelector<HTMLElement>('.login-pop-body')
    const styles = getComputedStyle(pop)
    const padX = (Number.parseFloat(styles.paddingLeft) || 0) + (Number.parseFloat(styles.paddingRight) || 0)
    const padY = (Number.parseFloat(styles.paddingTop) || 0) + (Number.parseFloat(styles.paddingBottom) || 0)
    pop.style.setProperty('--login-pop-inner', px(Math.max(0, host.width - padX)))
    const content = (body?.scrollHeight ?? 0) + padY
    pop.style.setProperty('--login-pop-full', px(Math.min(content, host.height)))
    pop.style.setProperty('--login-pop-max', px(host.height))
  }, [authMounted, authOpen, emailMode, authError])

  useEffect(() => {
    if (authOpen || !authMounted) return
    const pop = popRef.current
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const duration = reduce ? 20 : 520
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      setAuthMounted(false)
      setEmailMode(false)
      setEmail('')
      setPassword('')
      setCommitted(false)
      slideRef.current = 0
      setSlide(0)
    }
    const onEnd = (event: TransitionEvent) => {
      if (event.target !== pop || event.propertyName !== 'height') return
      finish()
    }
    pop?.addEventListener('transitionend', onEnd)
    const timer = window.setTimeout(finish, duration)
    return () => {
      pop?.removeEventListener('transitionend', onEnd)
      window.clearTimeout(timer)
    }
  }, [authOpen, authMounted])

  useEffect(() => {
    if (!committed) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      closeAuthRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [committed])

  useEffect(() => {
    if (!emailMode) return
    emailRef.current?.focus({ preventScroll: true })
  }, [emailMode])

  useEffect(() => {
    if (!emailMode || !authOpen) return
    const pop = popRef.current
    const layer = authLayer(pop)
    const viewport = window.visualViewport
    if (!pop || !layer || !viewport) return

    let frame = 0
    let dropTimer = 0
    let latchTimer = 0
    let liftTimer = 0
    let queuedLift = 0
    let held = 0
    let latched = false
    let settling = false

    const keyboardInset = () => {
      const raw = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
      return raw >= 80 ? raw : 0
    }

    const pin = () => {
      if (pop.scrollTop !== 0) pop.scrollTop = 0
      const screen = pop.closest<HTMLElement>('.login-screen')
      if (screen && screen.scrollTop !== 0) screen.scrollTop = 0
      const root = document.scrollingElement
      if (root && root.scrollTop !== 0) root.scrollTop = 0
    }

    const liftForButton = (raw: number) => {
      const button = pop.querySelector<HTMLElement>('.login-pop-fields .login-pop-email')
      const logos = pop.querySelector<HTMLElement>('.login-pop-logos')
      if (!button) return 0
      const padBottom = Number.parseFloat(getComputedStyle(pop).paddingBottom) || 0
      const logosStyle = logos ? getComputedStyle(logos) : null
      const logosBlock = logos
        ? logos.offsetHeight + (Number.parseFloat(logosStyle?.marginTop || '') || 0)
        : 0
      const needed = Math.max(0, raw - padBottom - logosBlock + 12)
      const full = Number.parseFloat(pop.style.getPropertyValue('--login-pop-full')) || pop.offsetHeight
      const room = Math.max(0, Math.round(window.innerHeight - full - 16))
      return Math.min(needed, room)
    }

    const applyInset = (value: number) => {
      held = value
      if (value > 0) {
        keyboardShownRef.current = true
        layer.classList.add('is-keyboard')
      }
      layer.style.setProperty('--login-pop-keyboard', `${value}px`)
    }

    const queueLift = (lift: number) => {
      if (lift <= queuedLift) return
      queuedLift = lift
      keyboardShownRef.current = true
      if (held === 0) {
        applyInset(queuedLift)
        window.clearTimeout(latchTimer)
        latchTimer = window.setTimeout(() => {
          latched = true
        }, 380)
        return
      }
      window.clearTimeout(liftTimer)
      liftTimer = window.setTimeout(() => {
        if (latched || settling || queuedLift <= held + 20) return
        applyInset(queuedLift)
      }, 90)
    }

    const place = () => {
      pin()
      if (retractRef.current || keyboardHoldRef.current || latched || settling) return
      const active = document.activeElement
      const form = pop.querySelector('.login-pop-fields')
      const inForm = active instanceof Node && !!form?.contains(active)
      const raw = keyboardInset()

      if (inForm) {
        if (raw === 0) return
        queueLift(liftForButton(raw))
        return
      }

      if (!keyboardShownRef.current) return
      window.clearTimeout(dropTimer)
      dropTimer = window.setTimeout(() => {
        const now = document.activeElement
        const stillIn = now instanceof Node && !!form?.contains(now)
        if (stillIn || retractRef.current || keyboardHoldRef.current) return
        collapseEmail()
      }, 120)
    }

    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }

    const fieldOf = (node: EventTarget | null) => {
      const form = pop.querySelector('.login-pop-fields')
      return node instanceof Node && !!form?.contains(node)
    }

    const onFocusIn = (event: FocusEvent) => {
      if (keyboardShownRef.current && fieldOf(event.target)) {
        latched = true
        window.clearTimeout(latchTimer)
        window.clearTimeout(dropTimer)
        return
      }
      if (fieldOf(event.target)) {
        settling = false
        window.clearTimeout(dropTimer)
      }
      if (latched) return
      pin()
      schedule()
    }

    const releaseLift = () => {
      settling = true
      latched = false
      queuedLift = 0
      held = 0
      keyboardShownRef.current = false
      window.clearTimeout(liftTimer)
      layer.classList.remove('is-keyboard')
      layer.style.setProperty('--login-pop-keyboard', '0px')
    }

    const onFocusOut = (event: FocusEvent) => {
      if (fieldOf(event.relatedTarget)) return
      if (keyboardShownRef.current && fieldOf(event.target)) {
        window.clearTimeout(dropTimer)
        dropTimer = window.setTimeout(() => {
          if (fieldOf(document.activeElement) || retractRef.current || keyboardHoldRef.current) return
          releaseLift()
        }, 0)
        return
      }
      if (latched) return
      pin()
      window.setTimeout(schedule, 0)
    }

    const onViewport = () => {
      const raw = keyboardInset()
      if (settling) {
        if (raw === 0) settling = false
        return
      }
      if ((latched || held > 0) && raw === 0) {
        window.clearTimeout(dropTimer)
        dropTimer = window.setTimeout(() => {
          if (keyboardInset() !== 0 || retractRef.current || keyboardHoldRef.current) return
          releaseLift()
          settling = false
        }, 80)
        return
      }
      if (latched) return
      pin()
      schedule()
    }

    schedule()
    viewport.addEventListener('resize', onViewport)
    viewport.addEventListener('scroll', onViewport)
    pop.addEventListener('focusin', onFocusIn)
    pop.addEventListener('focusout', onFocusOut)
    window.addEventListener('resize', onViewport)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(dropTimer)
      window.clearTimeout(latchTimer)
      window.clearTimeout(liftTimer)
      viewport.removeEventListener('resize', onViewport)
      viewport.removeEventListener('scroll', onViewport)
      pop.removeEventListener('focusin', onFocusIn)
      pop.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('resize', onViewport)
      if (!retractRef.current && !keyboardHoldRef.current) {
        layer.style.setProperty('--login-pop-keyboard', '0px')
        layer.classList.remove('is-keyboard')
      }
    }
  }, [emailMode, authOpen])

  function collapseEmail() {
    const pop = popRef.current
    const layer = authLayer(pop)
    if (!pop || !emailMode || retractRef.current || keyboardHoldRef.current) return
    keyboardShownRef.current = false
    keyboardHoldRef.current = true
    ignoreScrimRef.current = Date.now() + 700
    const active = document.activeElement
    if (active instanceof HTMLElement && pop.contains(active) && active !== closeRef.current) active.blur()
    layer?.classList.add('is-keyboard')
    layer?.style.setProperty('--login-pop-keyboard', '0px')
    setEmailMode(false)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let done = false
    const finish = () => {
      if (done) return
      done = true
      pop.removeEventListener('transitionend', onEnd)
      window.clearTimeout(timer)
      keyboardHoldRef.current = false
      if (!retractRef.current) layer?.classList.remove('is-keyboard')
    }
    const onEnd = (event: TransitionEvent) => {
      if (event.target !== pop || event.propertyName !== 'height') return
      finish()
    }
    pop.addEventListener('transitionend', onEnd)
    const timer = window.setTimeout(finish, reduce ? 20 : 640)
  }

  function submitEmail(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (waiting || emailLock.current) return
    const next = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
      setAuthError('Введи имейл')
      return
    }
    if (!password) {
      setAuthError('Введи пароль')
      return
    }
    if (signingUp) {
      if (password.length < 8) {
        setAuthError('Пароль от 8 символов')
        return
      }
      if (!confirm) {
        setAuthError('Подтвердите пароль')
        return
      }
      if (confirm !== password) {
        setAuthError('Пароли не совпадают')
        return
      }
      setAuthError('')
      try {
        localStorage.setItem('beta-climb.email', next)
      } catch {
        /* private mode */
      }
      navigate('/register', { state: { email: next, password } })
      return
    }
    setAuthError('')
    const attempt = ++attemptRef.current
    emailLock.current = true
    setEmailBusy(true)
    void loginWithEmail(next, password)
      .then(async (profileId) => {
        if (attempt !== attemptRef.current) return
        try {
          localStorage.setItem('beta-climb.email', next)
          sessionStorage.setItem('beta-climb.desktop-app', '1')
        } catch {
          /* private mode */
        }
        await openAccount(profileId)
      })
      .catch((error: unknown) => {
        if (attempt !== attemptRef.current) return
        setAuthError(error instanceof Error ? error.message : 'Неверный имейл или пароль.')
      })
      .finally(() => {
        if (attempt !== attemptRef.current) return
        emailLock.current = false
        setEmailBusy(false)
      })
  }

  function openRegister() {
    setAuthError('')
    setSigningUp(true)
  }

  async function enterWithAccount(input: {
    name?: string
    email?: string
    ageYears?: number | null
    gender?: string | null
    picture?: string
  }) {
    if (!ready || profile) return
    try {
      sessionStorage.setItem('beta-climb.desktop-app', '1')
      sessionStorage.setItem(SPLASH_ENTER_KEY, '1')
    } catch {
      /* private mode */
    }
    try {
      await saveProfile(profileFromAccount(input))
      if (input.picture) storeAvatar(input.picture)
      navigate('/climbs', { replace: true })
    } catch (error) {
      try {
        sessionStorage.removeItem(SPLASH_ENTER_KEY)
      } catch {
        /* private mode */
      }
      throw error
    }
  }

  function releaseSignIn() {
    attemptRef.current += 1
    setGoogleBusy(false)
    setYandexBusy(false)
    setEmailBusy(false)
    emailLock.current = false
    setAuthError('')
  }

  function signInGoogle() {
    if (!ready || profile || googleBusy) return
    const attempt = ++attemptRef.current
    setAuthError('')
    setGoogleBusy(true)
    void startGoogleSignIn()
      .then((account) => {
        if (attempt !== attemptRef.current) return
        if (!account) {
          closeAuthRef.current()
          return
        }
        return enterWithAccount({
          name: account.givenName || account.name,
          email: account.email,
          ageYears: account.ageYears,
          gender: account.gender,
          picture: account.picture,
        })
      })
      .catch((error: unknown) => {
        if (attempt !== attemptRef.current) return
        setAuthError(error instanceof Error ? error.message : 'Не удалось войти через Google.')
      })
      .finally(() => {
        if (attempt === attemptRef.current) setGoogleBusy(false)
      })
  }

  function signInYandex() {
    if (waiting) return
    const attempt = ++attemptRef.current
    setAuthError('')
    setYandexBusy(true)
    void startYandexSignIn().catch((error: unknown) => {
      if (attempt !== attemptRef.current) return
      setYandexBusy(false)
      setAuthError(error instanceof Error ? error.message : 'Не удалось войти через Яндекс.')
    })
  }

  function continueAccount(account: DeviceAccount) {
    if (waiting) return
    const attempt = ++attemptRef.current
    setAuthError('')
    setEmailBusy(true)
    void enterWithAccount({
      name: account.name,
      email: account.email,
      ageYears: account.ageYears,
      gender: account.gender,
      picture: account.picture,
    })
      .catch((error: unknown) => {
        if (attempt !== attemptRef.current) return
        setAuthError(error instanceof Error ? error.message : 'Не удалось открыть аккаунт.')
      })
      .finally(() => {
        if (attempt === attemptRef.current) setEmailBusy(false)
      })
  }

  const waiting = !ready || Boolean(profile) || googleBusy || yandexBusy || emailBusy

  useEffect(() => {
    if (!settling) return
    const fill = trackRef.current?.querySelector<HTMLElement>('.login-slide-fill')
    let done = false
    const finish = () => {
      if (done) return
      done = true
      setSettling(false)
    }
    const onEnd = (event: TransitionEvent) => {
      if (event.target !== fill || event.propertyName !== 'width') return
      finish()
    }
    fill?.addEventListener('transitionend', onEnd)
    const timer = window.setTimeout(finish, 640)
    return () => {
      fill?.removeEventListener('transitionend', onEnd)
      window.clearTimeout(timer)
    }
  }, [settling])

  function slideTravel() {
    const track = trackRef.current
    if (!track) return 0
    return Math.max(0, track.clientWidth - gripWidthRef.current)
  }

  function moveSlide(value: number) {
    slideRef.current = value
    setSlide(value)
  }

  function openAuth() {
    const max = slideTravel()
    if (max > 0) moveSlide(max)
    setCommitted(true)
  }

  function closeAuth() {
    releaseSignIn()
    const pop = popRef.current
    const layer = authLayer(pop)
    const active = document.activeElement
    if (active instanceof HTMLElement && active.closest('.login-screen')) active.blur()
    setCommitted(false)
    setSigningUp(false)
    setConfirm('')
    setSettling(true)
    settleFrame.current = window.requestAnimationFrame(() => moveSlide(0))
    if (!pop || !emailMode) {
      layer?.style.setProperty('--login-pop-keyboard', '0px')
      layer?.classList.remove('is-keyboard')
      setAuthOpen(false)
      return
    }
    if (retractRef.current) return
    retractRef.current = true
    layer?.classList.add('is-keyboard')
    layer?.style.setProperty('--login-pop-keyboard', '0px')
    setEmailMode(false)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let done = false
    const finish = () => {
      if (done) return
      done = true
      pop.removeEventListener('transitionend', onEnd)
      window.clearTimeout(timer)
      layer?.classList.remove('is-keyboard')
      retractRef.current = false
      setAuthOpen(false)
    }
    const onEnd = (event: TransitionEvent) => {
      if (event.target !== pop || event.propertyName !== 'height') return
      finish()
    }
    pop.addEventListener('transitionend', onEnd)
    const timer = window.setTimeout(finish, reduce ? 20 : 640)
  }

  closeAuthRef.current = closeAuth

  function onSlideDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (waiting || committed || event.button !== 0) return
    window.cancelAnimationFrame(settleFrame.current)
    const fill = event.currentTarget.querySelector('.login-slide-fill')
    if (fill instanceof HTMLElement) {
      const visual = Math.max(0, fill.getBoundingClientRect().width - gripWidthRef.current)
      if (Math.abs(visual - slideRef.current) > 1) moveSlide(visual)
    }
    setSettling(false)
    const max = slideTravel()
    dragRef.current = { pointer: event.pointerId, startX: event.clientX, start: slideRef.current, max }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* the pointer already ended */
    }
    setSliding(true)
  }

  function onSlideMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointer !== event.pointerId) return
    moveSlide(Math.min(drag.max, Math.max(0, drag.start + event.clientX - drag.startX)))
  }

  function onSlideUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointer !== event.pointerId) return
    dragRef.current = null
    setSliding(false)
    if (drag.max > 0 && slideRef.current >= drag.max * 0.82) {
      moveSlide(drag.max)
      openAuth()
      return
    }
    if (slideRef.current <= 0) {
      moveSlide(0)
      return
    }
    setSettling(true)
    settleFrame.current = window.requestAnimationFrame(() => moveSlide(0))
  }

  function onSlideKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (waiting) return
    if (committed) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        submitEmail()
      }
      return
    }
    if (event.key === 'ArrowRight' || event.key === 'End' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openAuth()
    }
  }

  useEffect(() => {
    if (!committed) return
    const viewport = window.visualViewport
    const screen = trackRef.current?.closest<HTMLElement>('.login-screen')
    if (!viewport || !screen) return
    const keyboard = (navigator as Navigator & { virtualKeyboard?: {
      overlaysContent: boolean
      boundingRect: DOMRect
      addEventListener(type: 'geometrychange', listener: () => void): void
      removeEventListener(type: 'geometrychange', listener: () => void): void
    } }).virtualKeyboard
    const previousOverlay = keyboard?.overlaysContent
    if (keyboard) keyboard.overlaysContent = true

    const fieldsLift = (inset: number) => {
      if (!signingUp || inset === 0) return 0
      const fields = screen.querySelector<HTMLElement>('.login-pop-fields')
      const button = screen.querySelector<HTMLElement>('.login-slide')
      const close = screen.querySelector<HTMLElement>('.login-close')
      if (!fields || !button) return 0
      const current = Number.parseFloat(screen.style.getPropertyValue('--login-fields-lift')) || 0
      const box = fields.getBoundingClientRect()
      const top = box.top + current
      const bottom = box.bottom + current
      const needed = Math.max(0, Math.round(bottom - (button.getBoundingClientRect().top - 16)))
      const minTop = close ? close.getBoundingClientRect().bottom + 8 : 16
      const maxLift = Math.max(0, Math.round(top - minTop))
      return Math.min(needed, maxLift)
    }

    const apply = () => {
      const fromViewport = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
      const fromKeyboard = Math.round(keyboard?.boundingRect.height ?? 0)
      const raw = Math.max(fromViewport, fromKeyboard)
      const inset = raw >= 80 ? raw : 0
      screen.style.setProperty('--login-keyboard', `${inset}px`)
      screen.style.setProperty('--login-fields-lift', `${fieldsLift(inset)}px`)
      const root = document.scrollingElement
      if (root && root.scrollTop !== 0) root.scrollTop = 0
      if (screen.scrollTop !== 0) screen.scrollTop = 0
    }
    const fields = screen.querySelector('.login-pop-fields')
    const observer = new ResizeObserver(apply)
    if (signingUp && fields) observer.observe(fields)
    apply()
    viewport.addEventListener('resize', apply)
    viewport.addEventListener('scroll', apply)
    keyboard?.addEventListener('geometrychange', apply)
    return () => {
      observer.disconnect()
      viewport.removeEventListener('resize', apply)
      viewport.removeEventListener('scroll', apply)
      keyboard?.removeEventListener('geometrychange', apply)
      if (keyboard) keyboard.overlaysContent = previousOverlay ?? false
      screen.style.setProperty('--login-keyboard', '0px')
      screen.style.setProperty('--login-fields-lift', '0px')
    }
  }, [committed, signingUp])

  const slideMax = slideTravel()
  const slideNow = slideMax > 0 ? Math.round((slide / slideMax) * 100) : 0
  const reveal = committed ? 1 : slideMax > 0 ? slide / slideMax : 0
  const screenClass = ['screen', 'login-screen', splashEnter ? 'is-splash-enter' : '', sliding ? 'is-dragging' : '', committed ? 'is-open' : ''].filter(Boolean).join(' ')
  const slideClass = [
    'login-slide',
    !sliding && !settling && !committed && !waiting ? 'is-idle' : '',
    sliding ? 'is-dragging' : '',
    committed ? 'is-committed' : '',
    waiting ? 'is-disabled' : '',
  ].filter(Boolean).join(' ')

  return (
    <div className={screenClass} style={{ '--login-open': reveal } as CSSProperties}>
      <div className="login-field">
        <div className="login-media" aria-hidden="true">
          <video
            ref={mediaRef}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            disablePictureInPicture
            src="/bg.mp4"
          />
        </div>
        <LoginWelcome />
      </div>
      <div className="login-auth" inert={!committed}>
        <button type="button" className="login-close" aria-label="Закрыть" onClick={closeAuth}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
        <LoginTitle text={signingUp ? SIGNUP_TITLE : deviceAccounts.length ? ACCOUNT_TITLE : LOGIN_TITLE} />
        {!signingUp && deviceAccounts.length > 0 ? (
          <div className="login-accounts">
            <p className="login-accounts-label">На этом устройстве</p>
            {deviceAccounts.map((account) => {
              const label = account.name || account.email || (account.provider === 'google' ? 'Google' : 'Яндекс')
              return (
                <button
                  key={`${account.provider}:${account.id}`}
                  type="button"
                  className="login-account"
                  disabled={waiting}
                  onClick={() => continueAccount(account)}
                >
                  <span className="login-account-face">
                    {account.provider === 'google' ? <GoogleMark /> : <YandexMark />}
                    {account.picture.startsWith('https://') ? (
                      <img src={account.picture} alt="" onError={(event) => event.currentTarget.remove()} />
                    ) : null}
                  </span>
                  <span className="login-account-text">
                    <b>{label}</b>
                    {account.email && account.name ? <small>{account.email}</small> : null}
                  </span>
                </button>
              )
            })}
          </div>
        ) : null}
        {authError ? <p className="login-pop-error" role="alert">{authError}</p> : null}
        <form className="login-pop-fields" onSubmit={submitEmail}>
          <input
            ref={emailRef}
            className="login-pop-input"
            type="email"
            inputMode="email"
            autoComplete="email"
            enterKeyHint="next"
            maxLength={80}
            placeholder="Имейл"
            onPointerDown={focusField}
            onKeyDown={focusNextField}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
              if (authError) setAuthError('')
            }}
          />
          <input
            className="login-pop-input"
            type="password"
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            enterKeyHint={signingUp ? 'next' : 'go'}
            maxLength={80}
            placeholder="Пароль"
            onPointerDown={focusField}
            onKeyDown={focusNextField}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
              if (authError) setAuthError('')
            }}
          />
          <div className={signingUp ? 'login-confirm is-open' : 'login-confirm'} inert={!signingUp || undefined}>
            <div className="login-confirm-clip">
              <input
                className="login-pop-input"
                type="password"
                autoComplete="new-password"
                enterKeyHint="go"
                maxLength={80}
                placeholder="Подтвердите пароль"
                tabIndex={signingUp ? 0 : -1}
                onPointerDown={focusField}
                onKeyDown={focusNextField}
                value={confirm}
                onChange={(event) => {
                  setConfirm(event.target.value)
                  if (authError) setAuthError('')
                }}
              />
            </div>
          </div>
        </form>
        <p className="login-auth-legal">Входя, ты принимаешь оферту, права и политику конфиденциальности.</p>
        <p className="login-auth-rule"><span>или</span></p>
        <div className="login-pop-logos">
          <button type="button" className="login-pop-logo" disabled={waiting} onClick={signInGoogle}>
            <GoogleMark />
            <span>Войти через Google</span>
          </button>
          <button type="button" className="login-pop-logo" disabled={waiting} onClick={signInYandex}>
            <YandexMark />
            <span>Войти через Яндекс</span>
          </button>
        </div>
        <button type="button" className="login-auth-switch" onClick={openRegister}>Создать аккаунт</button>
      </div>
      <div className="login-sheet">
        <div
          ref={trackRef}
          className={slideClass}
          role={committed ? 'button' : 'slider'}
          tabIndex={waiting ? -1 : 0}
          aria-label={committed ? (signingUp ? 'Зарегистрироваться' : 'Войти') : signingUp ? 'Зарегистрироваться' : 'Вход'}
          aria-valuemin={committed ? undefined : 0}
          aria-valuemax={committed ? undefined : 100}
          aria-valuenow={committed ? undefined : slideNow}
          aria-valuetext={committed ? undefined : signingUp ? 'Зарегистрироваться' : 'Вход'}
          aria-disabled={waiting || undefined}
          onPointerDown={onSlideDown}
          onPointerMove={onSlideMove}
          onPointerUp={onSlideUp}
          onPointerCancel={onSlideUp}
          onKeyDown={onSlideKey}
          onClick={() => {
            if (committed) submitEmail()
          }}
        >
          <div className="login-slide-fill" style={{ width: gripWidth + slide }}>
            <span ref={gripRef} className="login-slide-sizer" aria-hidden="true">
              {signingUp ? 'Зарегистрироваться' : 'Вход'}
              <svg viewBox="0 0 24 24">
                <path d="M8 6.5 13.5 12 8 17.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M13 6.5 18.5 12 13 17.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="login-slide-label">
              <span className="login-slide-word is-rest">{signingUp ? 'Зарегистрироваться' : 'Вход'}</span>
              <span className="login-slide-word is-go">{signingUp ? 'Зарегистрироваться' : 'Войти'}</span>
            </span>
            <span className="login-slide-arrows">
              <svg className="login-slide-chevron login-slide-chevron--lead" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 6.5 13.5 12 8 17.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <svg className="login-slide-chevron login-slide-chevron--follow" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M13 6.5 18.5 12 13 17.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
