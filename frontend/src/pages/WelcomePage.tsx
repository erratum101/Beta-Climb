import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../app/session'
import { useSplashEnter } from './SplashPage'
import './welcome.css'

const PERKS = ['Моменты пролаза', 'Зацепки на видео', 'Советы по технике'] as const

export function WelcomePage() {
  const navigate = useNavigate()
  const { profile, ready } = useSession()
  const splashEnter = useSplashEnter()

  useEffect(() => {
    if (ready && !profile) navigate('/onboarding', { replace: true })
  }, [navigate, profile, ready])

  const name = profile?.nickname.trim()

  return (
    <div className={splashEnter ? 'screen welcome is-splash-enter' : 'screen welcome'}>
      <header className="welcome-head">
        {name ? <p className="welcome-hello">Привет, {name}</p> : null}
        <h1 className="welcome-title">
          Хочешь улучшить свою <mark>технику</mark> и стать <mark>сильнее</mark>?
        </h1>
      </header>
      <div className="welcome-panel">
        <img className="welcome-photo" src="/male-onboarding.webp" alt="" />
      </div>
      <ol className="welcome-perks">
        {PERKS.map((perk, index) => (
          <li key={perk}>
            <b aria-hidden="true">{index + 1}</b>
            {perk}
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn-light" onClick={() => navigate('/climbs', { replace: true })}>
        Да, хочу!
      </button>
    </div>
  )
}
