import { NavLink } from 'react-router-dom'
import { IconClimbs, IconHome, IconProgress, IconRating } from './icons'
import { SvgIcon } from './SvgIcon'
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
          <IconHome />
        </NavLink>
        <NavLink to="/climbs" aria-label="Трассы">
          <IconClimbs />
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
          <SvgIcon src="/rec.svg" size={24} />
        </button>
        <NavLink to="/history" aria-label="Прогресс">
          <IconProgress />
        </NavLink>
        <NavLink to="/rating" aria-label="Рейтинг">
          <IconRating />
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
