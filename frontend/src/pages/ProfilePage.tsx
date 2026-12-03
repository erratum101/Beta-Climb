import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { EXPERIENCE_OPTIONS, GRADE_OPTIONS, experienceLabel, experienceShort, gradeLabelFromBand } from '../entities/profile'
import type { Attempt, AthleteProfile, ExperienceId, GradeBandId } from '../shared/api'
import { readAvatar, storeAvatar } from '../shared/avatar'
import { clearCaptureGuide } from '../features/capture/CaptureGuide'
import { ProfileForm } from '../features/onboarding/ProfileForm'
import { ScreenHeader } from '../shared/ui/ScreenHeader'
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

export function ProfilePage() {
  const navigate = useNavigate()
  const { profile, attempts, saveProfile, resetLocal, night, setNight } = useSession()
  const [editing, setEditing] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [soundOn, setSoundOn] = useState(true)
  const [avatar, setAvatar] = useState(readAvatar)
  const fileRef = useRef<HTMLInputElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const heightRef = useRef<HTMLInputElement>(null)
  const weightRef = useRef<HTMLInputElement>(null)
  const [nameDraft, setNameDraft] = useState(profile?.nickname ?? '')
  const [heightDraft, setHeightDraft] = useState(profile?.heightCm == null ? '' : String(profile.heightCm))
  const [weightDraft, setWeightDraft] = useState(profile?.weightKg == null ? '' : String(profile.weightKg))

  useEffect(() => {
    if (document.activeElement === nameRef.current) return
    setNameDraft(profile?.nickname ?? '')
  }, [profile?.nickname])

  useEffect(() => {
    if (document.activeElement === heightRef.current) return
    setHeightDraft(profile?.heightCm == null ? '' : String(profile.heightCm))
  }, [profile?.heightCm])

  useEffect(() => {
    if (document.activeElement === weightRef.current) return
    setWeightDraft(profile?.weightKg == null ? '' : String(profile.weightKg))
  }, [profile?.weightKg])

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

  function onAvatarPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void cropAvatar(file).then((next) => {
      setAvatar(next)
      storeAvatar(next)
    })
  }

  if (!profile || editing) {
    return (
      <div className="screen profile-screen with-nav">
        <ScreenHeader title="Профиль" onBack={profile ? () => setEditing(false) : undefined} />
        <ProfileForm
          initial={profile}
          partial
          autoFocus
          submitLabel="Сохранить"
          onSubmit={async (next) => {
            await saveProfile(next)
            setEditing(false)
          }}
        />
        <button
          type="button"
          className="btn-text reset-btn"
          onClick={() => {
            if (!confirmReset) {
              setConfirmReset(true)
              return
            }
            clearCaptureGuide()
            storeAvatar(null)
            setAvatar(null)
            void resetLocal().then(() => navigate('/login', { replace: true }))
          }}
        >
          {confirmReset ? 'Точно сбросить данные' : 'Сбросить локальные данные'}
        </button>
      </div>
    )
  }

  const grade = gradeLabelFromBand(profile.maxGrade)
  const rate = sendRate(attempts)

  return (
    <div className={night ? 'profile-view is-night' : 'profile-view'}>
      <h1>Профиль</h1>
      <div className="profile-cluster stagger">
        <div className="profile-bubble profile-rate" aria-label={rate === null ? 'Пока нет попыток с известным результатом' : `Доля удачных пролазов ${rate}%`}>
          <SvgIcon src="/male-climbing-icon.svg" size={28} />
          <span>{rate === null ? '—' : `${rate}%`}</span>
        </div>
        <button type="button" className="profile-bubble profile-info" aria-label="Изменить профиль" onClick={() => setEditing(true)}>
          <InfoMark />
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
        <label className="profile-bubble profile-height">
          <span className="profile-measure">
            <input
              ref={heightRef}
              inputMode="numeric"
              enterKeyHint="done"
              aria-label={`Рост ${profile.heightCm ?? 'не указан'} сантиметров`}
              placeholder="—"
              value={heightDraft}
              onPointerDown={focusField}
              onChange={(event) => setHeightDraft(event.target.value.replace(/\D/g, '').slice(0, 3))}
              onBlur={() => commitMeasure(heightDraft, 'heightCm', 120, 250, setHeightDraft)}
              onKeyDown={blurOnEnter}
            />
            <span aria-hidden="true">см.</span>
          </span>
        </label>
        <button
          type="button"
          className={avatar ? 'profile-avatar has-photo' : 'profile-avatar'}
          aria-label={avatar ? 'Сменить фото профиля' : 'Добавить фото профиля'}
          onClick={() => fileRef.current?.click()}
        >
          {avatar ? <img src={avatar} alt="" /> : <IconPlus />}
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
        <label className="profile-bubble profile-weight">
          <span className="profile-measure">
            <input
              ref={weightRef}
              inputMode="numeric"
              enterKeyHint="done"
              aria-label={`Вес ${profile.weightKg ?? 'не указан'} килограмм`}
              placeholder="—"
              value={weightDraft}
              onPointerDown={focusField}
              onChange={(event) => setWeightDraft(event.target.value.replace(/\D/g, '').slice(0, 3))}
              onBlur={() => commitMeasure(weightDraft, 'weightKg', 35, 200, setWeightDraft)}
              onKeyDown={blurOnEnter}
            />
            <span aria-hidden="true">кг.</span>
          </span>
        </label>
        <label className="profile-bubble profile-name">
          <span className="visually-hidden">Имя</span>
          <input
            ref={nameRef}
            enterKeyHint="done"
            maxLength={24}
            aria-label="Имя"
            placeholder="Имя"
            value={nameDraft}
            onPointerDown={focusField}
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={() => commit({ nickname: nameDraft.trim().slice(0, 24) })}
            onKeyDown={blurOnEnter}
          />
        </label>
      </div>
    </div>
  )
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

function InfoMark() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="12" cy="6.6" r="1.7" fill="currentColor" />
      <rect x="10.6" y="10" width="2.8" height="8.2" rx="1.4" fill="currentColor" />
    </svg>
  )
}

