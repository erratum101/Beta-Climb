import { useState, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { registerYandex } from '../shared/yandexSignIn'
import { SvgIcon } from '../shared/ui/SvgIcon'
import { IconProfile, IconProgress } from '../shared/ui/icons'
import { Bell, Bookmark, CalendarDays, ChevronRight, Moon, Mountain, Route, Settings, Vibrate } from 'lucide-react'
import { useSession } from '../app/session'
import { ProfileSteps } from '../features/onboarding/ProfileSteps'
import { markSplashArrival } from './SplashPage'
import { DISCIPLINE_OPTIONS, GRADE_OPTIONS, experienceLabel } from '../entities/profile'
import SquishSwitch from '../shared/ui/SquishSwitch'
import { summary, trainingPeriod } from '../features/community/statistics'
import { BackLink, useOrigin } from '../features/community/Kit'
import { useBook } from '../features/community/model'
import { useNotices } from '../features/community/notices'
import { cropAvatar, readAvatar, storeAvatar } from '../shared/avatar'
import { ProfileForm } from '../features/onboarding/ProfileForm'

const toggleStyle = {
  width: 49, height: 29, trackColor: '#94948d', trackOnColor: '#fd7115', thumbColor: '#fff', thumbOnColor: '#fff',
}

export function OnboardingPage() {
  const navigate = useNavigate()
  const { saveProfile, openAccount } = useSession()
  const [params] = useSearchParams()
  const yandex = params.get('provider') === 'yandex'

  return (
      <ProfileSteps draftKey={localStorage.getItem('beta-climb.onboarding-identity') || (yandex ? 'yandex' : 'onboarding')}
        onSubmit={async (profile) => {
          if (yandex) await openAccount(await registerYandex(profile))
          else await saveProfile(profile)
          markSplashArrival('/home')
          navigate('/home', { replace: true })
        }}
      />
  )
}

export function ProfilePage() {
  const { profile, saveProfile, night, setNight } = useSession()
  const [params, change] = useSearchParams()
  const settings = params.has('settings')
  const navigate = useNavigate()
  function edit(open: boolean) {
    if (open) change({ settings: '1' }, { state: { from: '/profile', settingsEntry: true } })
    else if (window.history.state?.usr?.settingsEntry) navigate(-1)
    else navigate('/profile', { replace: true })
  }
  const [avatar, setAvatar] = useState(readAvatar)
  const [sound, setSound] = useState(() => localStorage.getItem('beta-climb.vibrate') !== 'off')
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const origin = useOrigin()
  const { sorted, walls, flags } = useBook()
  const { unread } = useNotices()
  const { labels, buckets } = trainingPeriod(sorted, 'week')
  const { days, rate } = summary(sorted)
  if (!profile) return null
  const level = GRADE_OPTIONS.find(option => option.value === profile.maxGrade)?.label
  const disciplines = DISCIPLINE_OPTIONS.filter(d => profile.disciplines.includes(d.value)).map(d => d.label)
  const resources = [
    { name: 'Мои трассы', value: walls.length, to: '/climbs?scope=mine&place=&list=1', icon: Mountain },
    { name: 'Сохранённое', value: flags.filter(f => f.startsWith('save:')).length, to: '/saved', icon: Bookmark },
    { name: 'Уведомления', value: unread.length, to: '/notifications', icon: Bell },
  ]
  return (
    <main className="screen bc">
      <header className="bc-row">
        {!settings && <BackLink />}
        <h1 className="bc-grow">{settings ? 'Настройки' : 'Профиль'}</h1>
        <button
          className="bc-round"
          aria-label={settings ? 'Отменить' : 'Настройки профиля'}
          onClick={() => edit(!settings)}
        >
          {settings ? <SvgIcon src="/X.svg" /> : <Settings />}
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
              {avatar ? <img src={avatar} alt="" /> : (
                <>
                  <IconProfile gender={profile.gender} size={62} />
                  <span className="bc-portrait-camera"><SvgIcon src="/Camera.svg" size={16} /></span>
                </>
              )}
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
            <p>{[experienceLabel(profile.experience), ...disciplines].join(' · ')}</p>
            {level && <small>{level}</small>}
            {avatar && <button className="bc-text" onClick={() => {
              storeAvatar(null)
              setAvatar(null)
            }}>Убрать фото</button>}
            {error && <p role="alert">{error}</p>}
          </div>
          <Link className="bc-profile-summary" to="/history" state={origin}>
            <div className="bc-row"><h2>Мой прогресс</h2><ChevronRight size={20} /></div>
            <div className="bc-stats">
              <div><CalendarDays />{days}<small>Дни лазания</small></div>
              <div><Route />{sorted.length}<small>Попытки</small></div>
              <div><IconProgress />{rate}<small>Успешные</small></div>
            </div>
            <small>Попытки за последние 7 дней</small>
            <div className="bc-week">
              {buckets.map((items, i) => <span key={labels[i]} data-active={!!items.length} title={labels[i] + ' · ' + items.length}>
                <b>{items.length || '·'}</b>
                {labels[i].split(' ')[0]}
              </span>)}
            </div>
          </Link>
          <div className="bc-rows bc-menu">
            {resources.map(({ name, value, to, icon: Icon }) => (
              <Link key={to} to={to} state={origin} className="bc-choice">
                <Icon size={20} /><span className="bc-grow">{name}</span>
                {!!value && <small>{value}</small>}<ChevronRight size={17} />
              </Link>
            ))}
          </div>
          <div className="bc-rows bc-menu">
            <div className="bc-choice"><Moon size={20} />
              <SquishSwitch {...toggleStyle} label="Тёмная тема" checked={night} onChange={setNight} />
            </div>
            <div className="bc-choice"><Vibrate size={20} />
              <SquishSwitch {...toggleStyle} label="Вибрация" checked={sound} onChange={on => {
                localStorage.setItem('beta-climb.vibrate', on ? 'on' : 'off')
                if (on) navigator.vibrate?.(20)
                setSound(on)
              }} />
            </div>
          </div>
          <button className="bc-muted" onClick={() => edit(true)}>Изменить профиль</button>
        </>
      )}
    </main>
  )
}
