import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { completeRegistration, forgetRegistration, pendingRegistration, RegistrationExpired } from '../shared/emailAuth'
import { ProfileSteps } from '../features/onboarding/ProfileSteps'
import { markSplashArrival } from './SplashPage'

const EMAIL_KEY = 'beta-climb.email'

export function RegisterPage() {
  const navigate = useNavigate()
  const { openAccount } = useSession()
  const [draft] = useState(pendingRegistration)
  const ready = !!draft

  useEffect(() => {
    if (!ready) navigate('/login', { replace: true })
  }, [navigate, ready])

  if (!draft) return null

  return (
      <ProfileSteps draftKey={'email:' + draft.email}
        onSubmit={async (profile) => {
          let profileId: string
          try {
            profileId = await completeRegistration(draft.id, profile)
          } catch (reason) {
            if (reason instanceof RegistrationExpired) {
              forgetRegistration()
              navigate('/login', { replace: true, state: { resumeEmail: draft.email } })
            }
            throw reason
          }
          try {
            localStorage.setItem(EMAIL_KEY, draft.email)
            sessionStorage.setItem('beta-climb.desktop-app', '1')
          } catch {
            /* private mode */
          }
          await openAccount(profileId)
          forgetRegistration()
          markSplashArrival('/home')
          navigate('/home', { replace: true })
        }}
      />
  )
}
