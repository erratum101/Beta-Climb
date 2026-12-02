import { useRef, useState, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { ProfileForm } from '../features/onboarding/ProfileForm'
import { ScreenHeader } from '../shared/ui/ScreenHeader'
import { IconPlus } from '../shared/ui/icons'

const AVATAR_KEY = 'beta-climb.avatar'
const EMAIL_KEY = 'beta-climb.email'

function readStored(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function store(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    /* private mode or quota */
  }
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

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export function RegisterPage() {
  const navigate = useNavigate()
  const { saveProfile } = useSession()
  const fileRef = useRef<HTMLInputElement>(null)
  const [email, setEmail] = useState(() => readStored(EMAIL_KEY))
  const [contactError, setContactError] = useState('')
  const [avatar, setAvatar] = useState(() => readStored(AVATAR_KEY))

  function onAvatarPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void cropAvatar(file).then((next) => {
      setAvatar(next)
      store(AVATAR_KEY, next)
    })
  }

  function checkContact() {
    if (validEmail(email)) {
      setContactError('')
      return true
    }
    setContactError('Введи имейл')
    return false
  }

  return (
    <div className="screen profile-screen register-screen">
      <ScreenHeader title="Регистрация" onBack={() => navigate('/login', { replace: true })} />
      <ProfileForm
        initial={null}
        submitLabel="Создать аккаунт"
        nicknamePlaceholder="Логин"
        armed={validEmail(email)}
        beforeSubmit={checkContact}
        leading={(
          <>
            <div className="register-avatar-wrap">
              <button
                type="button"
                className={avatar ? 'register-avatar has-photo' : 'register-avatar'}
                aria-label={avatar ? 'Сменить аватар' : 'Выбрать аватар'}
                onClick={() => fileRef.current?.click()}
              >
                {avatar ? <img src={avatar} alt="" /> : <IconPlus size={32} />}
              </button>
              <input
                ref={fileRef}
                className="profile-avatar-input"
                type="file"
                accept="image/*"
                tabIndex={-1}
                aria-hidden="true"
                onChange={onAvatarPick}
              />
            </div>
            <label className="field">
              <span className="visually-hidden">Имейл</span>
              <input
                className={contactError ? 'field-control is-invalid' : 'field-control'}
                placeholder={contactError || 'Имейл'}
                type="email"
                inputMode="email"
                autoComplete="email"
                maxLength={80}
                value={contactError ? email.trim() : email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  if (contactError) setContactError('')
                }}
              />
            </label>
          </>
        )}
        onSubmit={async (profile) => {
          store(EMAIL_KEY, email.trim())
          await saveProfile(profile)
          try {
            sessionStorage.setItem('beta-climb.desktop-app', '1')
          } catch {
            /* private mode */
          }
          navigate('/welcome', { replace: true })
        }}
      />
    </div>
  )
}
