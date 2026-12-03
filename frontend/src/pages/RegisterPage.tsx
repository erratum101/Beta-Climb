import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { useSplashEnter } from './SplashPage'
import { registerWithEmail } from '../shared/emailAuth'
import { ProfileForm } from '../features/onboarding/ProfileForm'
import { ScreenHeader } from '../shared/ui/ScreenHeader'

const EMAIL_KEY = 'beta-climb.email'

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export function RegisterPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { openAccount } = useSession()
  const splashEnter = useSplashEnter()
  const draft = location.state as { email?: string; password?: string } | null
  const email = draft?.email?.trim() ?? ''
  const password = draft?.password ?? ''
  const ready = validEmail(email) && password.length >= 8

  useEffect(() => {
    if (!ready) navigate('/login', { replace: true })
  }, [navigate, ready])

  if (!ready) return null

  return (
    <div className={splashEnter ? 'screen profile-screen register-screen is-splash-enter' : 'screen profile-screen register-screen'}>
      <ScreenHeader title="Регистрация" onBack={() => navigate('/login', { replace: true })} />
      <ProfileForm
        initial={null}
        submitLabel="Создать аккаунт"
        nicknamePlaceholder="Логин"
        onSubmit={async (profile) => {
          const profileId = await registerWithEmail(email, password, profile)
          try {
            localStorage.setItem(EMAIL_KEY, email)
            sessionStorage.setItem('beta-climb.desktop-app', '1')
          } catch {
            /* private mode */
          }
          await openAccount(profileId)
          navigate('/welcome', { replace: true })
        }}
      />
    </div>
  )
}
