import { useState, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Camera, ChevronRight, Settings, X } from 'lucide-react'
import { useSession } from '../app/session'
import { useSplashEnter } from './SplashPage'
import { experienceLabel, gradeLabelFromBand } from '../entities/profile'
import type { Attempt } from '../shared/api'
import { readAvatar, storeAvatar } from '../shared/avatar'
import { ProfileForm } from '../features/onboarding/ProfileForm'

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
  const { profile, attempts, saveProfile, night, setNight } = useSession()
  const [settings, edit] = useState(false)
  const [avatar, setAvatar] = useState(readAvatar)
  const [sound, setSound] = useState(() => localStorage.getItem('beta-climb.vibrate') !== 'off')
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  if (!profile) return null
  const rate = sendRate(attempts)
  return (
    <main className="screen bc">
      <header className="bc-row">
        <h1>{settings ? 'Настройки' : 'Профиль'}</h1>
        <button
          className="bc-round"
          aria-label={settings ? 'Отменить' : 'Настройки профиля'}
          onClick={() => edit(!settings)}
        >
          {settings ? <X /> : <Settings />}
        </button>
      </header>
      {settings ? (
        <ProfileForm
          initial={profile}
          hideConsent
          partial
          submitLabel="Сохранить"
          onSubmit={async (value) => {
            await saveProfile(value)
            edit(false)
          }}
        />
      ) : (
        <>
          <div className="bc-profile">
            <button className="bc-portrait" aria-label="Сменить фото" onClick={() => fileRef.current?.click()}>
              {avatar ? <img src={avatar} alt="" /> : <Camera />}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                try {
                  const photo = await cropAvatar(file)
                  storeAvatar(photo)
                  setAvatar(photo)
                  setError('')
                } catch {
                  setError('Не удалось открыть фото')
                }
              }}
            />
            <h2>{profile.nickname}</h2>
            <p>{experienceLabel(profile.experience)}</p>
            {error && <p role="alert">{error}</p>}
          </div>
          <div className="bc-stats">
            <div>
              {attempts.length}
              <small>Попытки</small>
            </div>
            <div>
              {rate === null ? '—' : rate + '%'}
              <small>Успешные</small>
            </div>
            <div>
              {gradeLabelFromBand(profile.maxGrade)}
              <small>Категория</small>
            </div>
          </div>
          <button className="bc-row bc-muted" onClick={() => edit(true)}>
            Изменить профиль <ChevronRight />
          </button>
          <button className="bc-row bc-muted" aria-pressed={night} onClick={() => setNight(!night)}>
            Тёмная тема <span>{night ? 'Вкл' : 'Выкл'}</span>
          </button>
          <button
            className="bc-row bc-muted"
            aria-pressed={sound}
            onClick={() => {
              localStorage.setItem('beta-climb.vibrate', sound ? 'off' : 'on')
              if (!sound) navigator.vibrate?.(20)
              setSound(!sound)
            }}
          >
            Вибрация <span>{sound ? 'Вкл' : 'Выкл'}</span>
          </button>
          <Link to="/home?feed=saved" className="bc-row bc-muted">
            Сохранённые публикации
            <ChevronRight />
          </Link>
        </>
      )}
    </main>
  )
}
