import { NavLink } from 'react-router-dom'
import { CircleDot, House, Route, Sparkles, UserRound } from 'lucide-react'
import type { HomeGuideControls } from '../../features/capture/CaptureGuide'

export function BottomNav({ guide }: { guide: HomeGuideControls }) {
  const swapped = guide.open
  return (
    <nav
      className={swapped ? 'bottom-nav can-guide is-guide' : 'bottom-nav can-guide'}
      aria-label={swapped ? 'Инструкция' : 'Разделы'}
    >
      <div className="nav-face" aria-hidden={swapped} inert={swapped}>
        <NavLink to="/home" aria-label="Главная">
          <House />
        </NavLink>
        <NavLink to="/climbs" aria-label="Трассы">
          <Route />
        </NavLink>
        <button
          type="button"
          className="bc-record"
          aria-label="Записать или загрузить видео"
          onClick={() => {
            if (localStorage.getItem('beta-climb.vibrate') !== 'off') navigator.vibrate?.(15)
            guide.start()
          }}
        >
          <CircleDot />
        </button>
        <NavLink to="/history" aria-label="Прогресс">
          <Sparkles />
        </NavLink>
        <NavLink to="/profile" aria-label="Профиль">
          <UserRound />
        </NavLink>
      </div>
      <div className="nav-actions" aria-hidden={!swapped} inert={!swapped}>
        <button type="button" className="btn capture-guide-back" onClick={guide.back}>
          Назад
        </button>
        <button type="button" className="btn capture-guide-next" onClick={guide.next}>
          Далее
        </button>
      </div>
    </nav>
  )
}
