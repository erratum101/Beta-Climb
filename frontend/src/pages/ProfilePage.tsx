import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { useSplashEnter } from './SplashPage'
import { EXPERIENCE_OPTIONS, GRADE_OPTIONS, experienceLabel, experienceShort, gradeLabelFromBand } from '../entities/profile'
import type { Attempt, AthleteProfile, ExperienceId, GradeBandId } from '../shared/api'
import { readAvatar, storeAvatar } from '../shared/avatar'
import { ProfileForm } from '../features/onboarding/ProfileForm'
import { PROFILE_SETTINGS_FORM, useProfileSave } from '../shared/profileSave'
import { IconPlus } from '../shared/ui/icons'
import { SvgIcon } from '../shared/ui/SvgIcon'

function sendRate(attempts: Attempt[]): number | null {
  const scored = attempts.filter((item) => item.result === 'sent' || item.result === 'failed')
  if (scored.length === 0) return null
  const sent = scored.filter((item) => item.result === 'sent').length
  return Math.round((sent / scored.length) * 100)
}

function cropAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      const size = 512
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('canvas'))
        return
      }
      const scale = Math.max(size / image.width, size / image.height)
      const width = image.width * scale
      const height = image.height * scale
      ctx.drawImage(image, (size - width) / 2, (size - height) / 2, width, height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.86))
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('image'))
    }
    image.src = url
  })
}

export function OnboardingPage() {
  const navigate = useNavigate()
  const { saveProfile } = useSession()
  const splashEnter = useSplashEnter()

  return (
    <div className={splashEnter ? 'screen profile-screen is-splash-enter' : 'screen profile-screen'}>
      <h1 className="profile-title">Расскажи о себе</h1>
      <ProfileForm
        initial={null}
        submitLabel="Полезли!"
        onSubmit={async (profile) => {
          await saveProfile(profile)
          navigate('/welcome', { replace: true })
        }}
      />
    </div>
  )
}

export function ProfilePage() {
  const { setBar } = useProfileSave()
  const { profile, attempts, saveProfile, night, setNight } = useSession()
  const [settings, setSettings] = useState(false)
  const [formStatus, setFormStatus] = useState({ ready: false, saving: false })
  const [soundOn, setSoundOn] = useState(true)
  const [avatar, setAvatar] = useState(readAvatar)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const onFormStatus = useCallback((status: { ready: boolean; saving: boolean }) => {
    setFormStatus((current) => (current.ready === status.ready && current.saving === status.saving ? current : status))
  }, [])

  useEffect(() => {
    if (!settings) {
      setBar(null)
      return
    }
    setBar(formStatus)
  }, [formStatus, setBar, settings])

  useEffect(() => () => setBar(null), [setBar])
  const fileRef = useRef<HTMLInputElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const heightRef = useRef<HTMLInputElement>(null)
  const weightRef = useRef<HTMLInputElement>(null)
  const [solo, setSolo] = useState<SoloId | null>(null)
  const [flightPhase, setFlightPhase] = useState<'idle' | 'open' | 'closing'>('idle')
  const flightRef = useRef<Flight | null>(null)
  const [nameDraft, setNameDraft] = useState(profile?.nickname ?? '')
  const [heightDraft, setHeightDraft] = useState(profile?.heightCm == null ? '' : String(profile.heightCm))
  const [weightDraft, setWeightDraft] = useState(profile?.weightKg == null ? '' : String(profile.weightKg))

  useEffect(() => {
    if (document.activeElement === nameRef.current) return
    setNameDraft(profile?.nickname ?? '')
  }, [profile?.nickname])

  useLayoutEffect(() => {
    const input = nameRef.current
    if (!input || solo === 'name' || flightPhase !== 'idle') {
      if (input && solo === 'name') input.style.fontSize = ''
      return
    }
    const fit = () => {
      input.style.fontSize = ''
      const max = Number.parseFloat(getComputedStyle(input).fontSize)
      const min = 13
      if (!Number.isFinite(max) || input.scrollWidth <= input.clientWidth + 1) return
      let lo = min
      let hi = max
      let best = min
      for (let step = 0; step < 8; step += 1) {
        const mid = (lo + hi) / 2
        input.style.fontSize = `${mid}px`
        if (input.scrollWidth <= input.clientWidth + 1) {
          best = mid
          lo = mid
        } else {
          hi = mid
        }
      }
      input.style.fontSize = best >= max - 0.5 ? '' : `${best}px`
    }
    fit()
    const box = input.parentElement
    if (!box) return
    const observer = new ResizeObserver(fit)
    observer.observe(box)
    return () => observer.disconnect()
  }, [nameDraft, settings, solo, flightPhase])

  useEffect(() => {
    if (document.activeElement === heightRef.current) return
    setHeightDraft(profile?.heightCm == null ? '' : String(profile.heightCm))
  }, [profile?.heightCm])

  useEffect(() => {
    if (document.activeElement === weightRef.current) return
    setWeightDraft(profile?.weightKg == null ? '' : String(profile.weightKg))
  }, [profile?.weightKg])

  const bubbleOf = useCallback((id: SoloId) => {
    const input = id === 'name' ? nameRef.current : id === 'height' ? heightRef.current : weightRef.current
    const node = input?.closest('.profile-bubble')
    return node instanceof HTMLElement ? node : null
  }, [])

  useLayoutEffect(() => {
    if (flightPhase === 'idle') {
      for (const id of ['name', 'height', 'weight'] as const) {
        const node = bubbleOf(id)
        if (node) clearFlight(node)
      }
      flightRef.current = null
      return
    }

    const flight = flightRef.current
    const node = flight ? bubbleOf(flight.id) : null
    if (!flight || !node) return
    const reduced = prefersReducedMotion()

    if (flightPhase === 'open') {
      if (!reduced && node.style.position !== 'fixed') {
        node.style.transition = 'none'
        node.style.fontSize = flight.fontSize
        node.style.padding = flight.padding
        paintFlight(node, flight.home)
      }
      if (reduced) {
        node.style.transition = 'none'
        node.style.fontSize = '22px'
        if (flight.id === 'name') node.style.padding = '0 22px'
        paintFlight(node, targetFlight(node))
        return
      }
      const frame = window.requestAnimationFrame(() => {
        node.style.transition = flightTransition()
        node.style.fontSize = '22px'
        if (flight.id === 'name') node.style.padding = '0 22px'
        paintFlight(node, targetFlight(node))
      })
      return () => window.cancelAnimationFrame(frame)
    }

    node.style.transition = reduced ? 'none' : flightTransition()
    node.style.fontSize = flight.fontSize
    node.style.padding = flight.padding
    paintFlight(node, flight.home)
    if (reduced) {
      setSolo(null)
      setFlightPhase('idle')
      return
    }
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      setSolo(null)
      setFlightPhase('idle')
    }
    const onEnd = (event: TransitionEvent) => {
      if (event.target !== node) return
      if (event.propertyName !== 'left' && event.propertyName !== 'top' && event.propertyName !== 'width') return
      node.removeEventListener('transitionend', onEnd)
      finish()
    }
    node.addEventListener('transitionend', onEnd)
    const timer = window.setTimeout(finish, FLIGHT_MS + 80)
    return () => {
      node.removeEventListener('transitionend', onEnd)
      window.clearTimeout(timer)
    }
  }, [bubbleOf, flightPhase])

  useEffect(() => {
    if (flightPhase !== 'open') return
    const onPointerDown = (event: PointerEvent) => {
      const flight = flightRef.current
      const node = flight ? bubbleOf(flight.id) : null
      if (!node || !(event.target instanceof Node) || node.contains(event.target)) return
      if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur()
      setFlightPhase((current) => (current === 'open' ? 'closing' : current))
    }
    const input = solo === 'name' ? nameRef.current : solo === 'height' ? heightRef.current : weightRef.current
    const onBlur = () => setFlightPhase((current) => (current === 'open' ? 'closing' : current))
    input?.addEventListener('blur', onBlur)
    const onResize = () => {
      const flight = flightRef.current
      const node = flight ? bubbleOf(flight.id) : null
      if (!node || node.style.position !== 'fixed' || !node.style.transition || node.style.transition === 'none') return
      paintFlight(node, targetFlight(node))
    }
    const lockScroll = () => {
      if (window.scrollY !== 0) window.scrollTo(0, 0)
    }
    lockScroll()
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', lockScroll, true)
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', onResize)
    viewport?.addEventListener('scroll', onResize)
    return () => {
      input?.removeEventListener('blur', onBlur)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', lockScroll, true)
      viewport?.removeEventListener('resize', onResize)
      viewport?.removeEventListener('scroll', onResize)
    }
  }, [bubbleOf, flightPhase, solo])

  function commit(patch: Partial<AthleteProfile>) {
    if (!profile) return
    const changed = (Object.keys(patch) as (keyof AthleteProfile)[]).some((key) => patch[key] !== profile[key])
    if (!changed) return
    void saveProfile({ ...profile, ...patch })
  }

  function commitMeasure(raw: string, key: 'heightCm' | 'weightKg', min: number, max: number, restore: (value: string) => void) {
    if (!raw) {
      commit({ [key]: null })
      return
    }
    const value = Number(raw)
    if (!Number.isInteger(value) || value < min || value > max) {
      const current = profile?.[key]
      restore(current == null ? '' : String(current))
      return
    }
    commit({ [key]: value })
  }

  function openField(id: SoloId) {
    const input = id === 'name' ? nameRef.current : id === 'height' ? heightRef.current : weightRef.current
    const node = input?.closest('.profile-bubble')
    if (!(node instanceof HTMLElement) || !input) return
    if (flightPhase === 'open' && solo === id) return
    if (id === 'name') input.style.fontSize = ''
    if (flightPhase !== 'closing') {
      const style = getComputedStyle(node)
      flightRef.current = {
        id,
        home: localBox(node),
        fontSize: style.fontSize,
        padding: style.padding,
      }
    } else if (flightRef.current) {
      flightRef.current = { ...flightRef.current, id }
    }
    setSolo(id)
    setFlightPhase('open')
  }

  function closeField() {
    setFlightPhase((current) => (current === 'open' ? 'closing' : current))
  }

  function onAvatarPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void cropAvatar(file).then((next) => {
      setAvatarFailed(false)
      setAvatar(next)
      storeAvatar(next)
    })
  }

  if (!profile) return null

  const grade = gradeLabelFromBand(profile.maxGrade)
  const rate = sendRate(attempts)

  function openSettings() {
    setFormStatus({ ready: true, saving: false })
    setSettings(true)
  }

  return (
    <div className={`profile-view${night ? ' is-night' : ''}${flightPhase === 'open' ? ' is-editing' : ''}`}>
      <div className="profile-head">
        <span />
        <h1>Профиль</h1>
        <span />
      </div>
      {settings ? (
        <div className="profile-settings">
          <ProfileForm
            formId={PROFILE_SETTINGS_FORM}
            hideSubmit
            hideConsent
            liftFocused
            initial={profile}
            partial
            autoFocus
            onStatus={onFormStatus}
            onSubmit={async (next) => {
              await saveProfile(next)
              setSettings(false)
            }}
          />
        </div>
      ) : (
      <div className="profile-cluster stagger">
        <div className="profile-bubble profile-rate" aria-label={rate === null ? 'Пока нет попыток с известным результатом' : `Доля удачных пролазов ${rate}%`}>
          <SvgIcon src="/male-climbing-icon.svg" size={28} />
          <span>{rate === null ? '—' : `${rate}%`}</span>
        </div>
        <button type="button" className="profile-bubble profile-gear" aria-label="Настройки профиля" onClick={openSettings}>
          <GearMark />
        </button>
        <label className="profile-bubble profile-grade">
          <span className="visually-hidden">Максимальная категория</span>
          <select
            aria-label={`Максимальная категория ${grade}`}
            value={profile.maxGrade ?? ''}
            onChange={(event) => commit({ maxGrade: (event.target.value || null) as GradeBandId | null })}
          >
            <option value="">—</option>
            {GRADE_OPTIONS.map((item) => (
              <option key={item.value} value={item.value}>{gradeLabelFromBand(item.value)}</option>
            ))}
          </select>
        </label>
        <label className={solo === 'height' ? 'profile-bubble profile-height is-solo' : 'profile-bubble profile-height'}>
          <span className="profile-measure">
            <input
              ref={heightRef}
              inputMode="numeric"
              enterKeyHint="done"
              aria-label={`Рост ${profile.heightCm ?? 'не указан'} сантиметров`}
              placeholder="—"
              value={heightDraft}
              onPointerDown={(event) => {
                focusField(event)
                openField('height')
              }}
              onFocus={() => openField('height')}
              onChange={(event) => setHeightDraft(event.target.value.replace(/\D/g, '').slice(0, 3))}
              onBlur={() => {
                commitMeasure(heightDraft, 'heightCm', 120, 250, setHeightDraft)
                closeField()
              }}
              onKeyDown={blurOnEnter}
            />
            <span aria-hidden="true">см.</span>
          </span>
        </label>
        <button
          type="button"
          className={avatar && !avatarFailed ? 'profile-avatar has-photo' : 'profile-avatar'}
          aria-label={avatar && !avatarFailed ? 'Сменить фото профиля' : 'Добавить фото профиля'}
          onClick={() => fileRef.current?.click()}
        >
          {avatar && !avatarFailed ? (
            <img src={avatar} alt="" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} />
          ) : (
            <IconPlus />
          )}
        </button>
        {createPortal(
          <input
            ref={fileRef}
            className="profile-avatar-input"
            type="file"
            accept="image/*"
            tabIndex={-1}
            aria-hidden="true"
            onChange={onAvatarPick}
          />,
          document.body,
        )}
        <button
          type="button"
          className={soundOn ? 'profile-bubble profile-sound' : 'profile-bubble profile-sound is-muted'}
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Выключить вибрацию' : 'Включить вибрацию'}
          onClick={() => setSoundOn((current) => !current)}
        >
          <span className="icon-swap">
            <span className={soundOn ? 'icon-swap-layer is-shown' : 'icon-swap-layer'}>
              <SvgIcon src="/vibro.svg" size={28} />
            </span>
            <span className={soundOn ? 'icon-swap-layer' : 'icon-swap-layer is-shown'}>
              <SvgIcon src="/vibro-off.svg" size={28} />
            </span>
          </span>
        </button>
        <button
          type="button"
          className="profile-bubble profile-theme"
          aria-pressed={night}
          aria-label={night ? 'Светлая тема' : 'Тёмная тема'}
          onClick={() => setNight((current) => !current)}
        >
          <span className="icon-swap">
            <span className={night ? 'icon-swap-layer' : 'icon-swap-layer is-shown'}>
              <SvgIcon src="/dark-mode.svg" size={28} />
            </span>
            <span className={night ? 'icon-swap-layer is-shown' : 'icon-swap-layer'}>
              <SvgIcon src="/light-mode.svg" size={28} />
            </span>
          </span>
        </button>
        <label className="profile-bubble profile-experience">
          <span className="visually-hidden">Опыт</span>
          <select
            aria-label={`Опыт ${experienceLabel(profile.experience)}`}
            value={profile.experience ?? ''}
            onChange={(event) => commit({ experience: (event.target.value || null) as ExperienceId | null })}
          >
            <option value="">—</option>
            {EXPERIENCE_OPTIONS.map((item) => (
              <option key={item.value} value={item.value}>{experienceShort(item.value)}</option>
            ))}
          </select>
        </label>
        <label className={solo === 'weight' ? 'profile-bubble profile-weight is-solo' : 'profile-bubble profile-weight'}>
          <span className="profile-measure">
            <input
              ref={weightRef}
              inputMode="numeric"
              enterKeyHint="done"
              aria-label={`Вес ${profile.weightKg ?? 'не указан'} килограмм`}
              placeholder="—"
              value={weightDraft}
              onPointerDown={(event) => {
                focusField(event)
                openField('weight')
              }}
              onFocus={() => openField('weight')}
              onChange={(event) => setWeightDraft(event.target.value.replace(/\D/g, '').slice(0, 3))}
              onBlur={() => {
                commitMeasure(weightDraft, 'weightKg', 35, 200, setWeightDraft)
                closeField()
              }}
              onKeyDown={blurOnEnter}
            />
            <span aria-hidden="true">кг.</span>
          </span>
        </label>
        <label className={solo === 'name' ? 'profile-bubble profile-name is-solo' : 'profile-bubble profile-name'}>
          <span className="visually-hidden">Имя</span>
          <input
            ref={nameRef}
            enterKeyHint="done"
            maxLength={24}
            aria-label="Имя"
            placeholder="Имя"
            value={nameDraft}
            onPointerDown={(event) => {
              focusField(event)
              openField('name')
            }}
            onFocus={() => openField('name')}
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={() => {
              commit({ nickname: nameDraft.trim().slice(0, 24) })
              closeField()
            }}
            onKeyDown={blurOnEnter}
          />
        </label>
      </div>
      )}
    </div>
  )
}

type SoloId = 'name' | 'height' | 'weight'
type FlightBox = { left: number; top: number; width: number; height: number }
type Flight = { id: SoloId; home: FlightBox; fontSize: string; padding: string }

const FLIGHT_MS = 360

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function flightTransition() {
  const ms = `${FLIGHT_MS}ms`
  return `left ${ms} var(--ease-out), top ${ms} var(--ease-out), width ${ms} var(--ease-out), height ${ms} var(--ease-out), font-size ${ms} var(--ease-out), padding ${ms} var(--ease-out)`
}

let cachedSafeTop: number | null = null

function safeTop() {
  if (cachedSafeTop != null) return cachedSafeTop
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;top:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  cachedSafeTop = Number.parseFloat(getComputedStyle(probe).paddingTop) || 0
  probe.remove()
  return cachedSafeTop
}

function fixedOrigin(anchor: HTMLElement) {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;margin:0;pointer-events:none;visibility:hidden'
  ;(anchor.parentElement ?? document.body).appendChild(probe)
  const rect = probe.getBoundingClientRect()
  probe.remove()
  return { left: rect.left, top: rect.top }
}

function localBox(el: HTMLElement): FlightBox {
  const box = el.getBoundingClientRect()
  const origin = fixedOrigin(el)
  return {
    left: box.left - origin.left,
    top: box.top - origin.top,
    width: box.width,
    height: box.height,
  }
}

function targetFlight(anchor: HTMLElement): FlightBox {
  const origin = fixedOrigin(anchor)
  const viewport = window.visualViewport
  const inset = 25
  const width = viewport?.width ?? window.innerWidth
  const left = (viewport?.offsetLeft ?? 0) + inset
  const top = (viewport?.offsetTop ?? 0) + safeTop() + 12
  return {
    left: left - origin.left,
    top: top - origin.top,
    width: Math.max(160, width - inset * 2),
    height: 54,
  }
}

function paintFlight(el: HTMLElement, box: FlightBox) {
  el.style.position = 'fixed'
  el.style.left = `${box.left}px`
  el.style.top = `${box.top}px`
  el.style.width = `${box.width}px`
  el.style.height = `${box.height}px`
  el.style.right = 'auto'
  el.style.bottom = 'auto'
  el.style.margin = '0'
  el.style.zIndex = '60'
}

function clearFlight(el: HTMLElement) {
  el.style.position = ''
  el.style.left = ''
  el.style.top = ''
  el.style.width = ''
  el.style.height = ''
  el.style.right = ''
  el.style.bottom = ''
  el.style.margin = ''
  el.style.zIndex = ''
  el.style.transition = ''
  el.style.fontSize = ''
  el.style.padding = ''
}

function focusField(event: ReactPointerEvent<HTMLInputElement>) {
  const input = event.currentTarget
  if (document.activeElement === input) return
  event.preventDefault()
  input.focus({ preventScroll: true })
}

function blurOnEnter(event: ReactKeyboardEvent<HTMLInputElement>) {
  if (event.key !== 'Enter') return
  event.preventDefault()
  event.currentTarget.blur()
}

function GearMark() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.1 7.1 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.49-.42h-3.84a.5.5 0 0 0-.49.42l-.36 2.54c-.58.23-1.12.54-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.13.22.39.31.6.22l2.39-.96c.5.4 1.05.72 1.63.94l.36 2.54c.05.24.26.42.49.42h3.84c.24 0 .44-.18.49-.42l.36-2.54c.58-.23 1.12-.54 1.63-.94l2.39.96c.22.09.47 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"
      />
    </svg>
  )
}

