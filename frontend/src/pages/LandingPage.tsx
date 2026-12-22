import { useState, useEffect } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Moon,
  Sun,
  Menu,
  X,
  ScanLine,
} from 'lucide-react'
import { useSession } from '../app/session'
import { readPhonePlatform } from '../shared/clientKind'
import { isAppInstalled, promptInstall, subscribeInstallPrompt } from '../shared/installPrompt'
import { SiteQr } from '../shared/ui/SiteQr'
import { SvgIcon } from '../shared/ui/SvgIcon'
import { FaqPage } from './FaqPage'
import { HowWorks } from './HowWorks'

const INSTALL_PAGES = {
  ru: {
    android: [
      {
        title: 'Откройте эту страницу в Chrome',
        text: 'Установка идёт из браузера. Откройте Beta Climb именно в Chrome — другие браузеры этот пункт не покажут.',
      },
      {
        title: 'Нажмите меню ⋮ справа вверху',
        text: 'Три точки в углу Chrome открывают действия со страницей.',
        shot: 'androidMenu',
      },
      {
        title: 'Выберите «Добавить на главный экран» или «Установить приложение»',
        text: 'Chrome может назвать пункт по-разному. Оба варианта ставят иконку Beta Climb.',
        shot: 'androidInstall',
      },
      {
        title: 'Подтвердите — иконка появится на экране',
        text: 'Нажмите «Добавить» или «Установить». С иконки сразу откроется приложение.',
        shot: 'androidAdd',
      },
    ],
    ios: [
      {
        title: 'Откройте эту страницу в Safari',
        text: 'На iPhone сайт ставится только из Safari. В Chrome и других браузерах этого шага нет.',
      },
      {
        title: 'Нажмите «Поделиться» внизу экрана',
        text: 'Это квадрат со стрелкой вверх в центре нижней панели Safari.',
        shot: 'share',
      },
      {
        title: 'Выберите «На экран „Домой“»',
        text: 'Если пункта не видно, пролистайте меню вниз. По-английски он называется Add to Home Screen.',
        shot: 'menu',
      },
      {
        title: 'Нажмите «Добавить»',
        text: 'Иконка появится на домашнем экране и откроет Beta Climb как приложение.',
        shot: 'add',
      },
    ],
  },
  en: {
    android: [
      {
        title: 'Open this page in Chrome',
        text: 'Install starts in the browser. Open Beta Climb in Chrome — other browsers will not show this option.',
      },
      {
        title: 'Tap the ⋮ menu at the top right',
        text: 'The three dots in the corner of Chrome open actions for this page.',
        shot: 'androidMenu',
      },
      {
        title: 'Choose “Add to Home screen” or “Install app”',
        text: 'Chrome may name the item differently. Both put the Beta Climb icon on your screen.',
        shot: 'androidInstall',
      },
      {
        title: 'Confirm — the icon appears on your screen',
        text: 'Tap Add or Install. The icon opens the app right away.',
        shot: 'androidAdd',
      },
    ],
    ios: [
      {
        title: 'Open this page in Safari',
        text: 'On iPhone the site installs only from Safari. Chrome and other browsers do not have this step.',
      },
      {
        title: 'Tap Share at the bottom of the screen',
        text: 'It is the square with an upward arrow, in the center of Safari’s bottom bar.',
        shot: 'share',
      },
      {
        title: 'Choose “Add to Home Screen”',
        text: 'If you do not see it, scroll the menu down.',
        shot: 'menu',
      },
      {
        title: 'Tap Add',
        text: 'The icon appears on the Home Screen and opens Beta Climb as an app.',
        shot: 'add',
      },
    ],
  },
} as const

type GuideId = keyof (typeof INSTALL_PAGES)['ru']
type InstallPage = (typeof INSTALL_PAGES)['ru'][GuideId][number] | (typeof INSTALL_PAGES)['en'][GuideId][number]
type InstallShot = 'share' | 'menu' | 'add' | 'androidMenu' | 'androidInstall' | 'androidAdd'

function pageShot(page: InstallPage): InstallShot | null {
  return 'shot' in page ? page.shot : null
}

function InstallStepShot({ kind }: { kind: InstallShot }) {
  if (kind === 'share') {
    return (
      <figure className="apple-step-shot is-share">
        <img src="/shere-apple.webp" alt="" />
      </figure>
    )
  }
  if (kind === 'menu') {
    return (
      <figure className="apple-step-shot is-menu">
        <img className="is-light" src="/add%20to%20home%20screen%20light.webp" alt="" />
        <img className="is-dark" src="/add%20to%20home%20screen%20darck.webp" alt="" />
      </figure>
    )
  }
  if (kind === 'androidMenu') {
    return (
      <figure className="apple-step-shot is-android-menu">
        <img src="/three%20dots.png" alt="" />
      </figure>
    )
  }
  if (kind === 'androidInstall') {
    return (
      <figure className="apple-step-shot is-android-install">
        <img src="/install%20android%20png.png" alt="" />
      </figure>
    )
  }
  if (kind === 'androidAdd') {
    return (
      <figure className="apple-step-shot is-android-add">
        <img src="/add%20to%20home%20screen%20%20android.png" alt="" />
      </figure>
    )
  }
  return (
    <figure className="apple-step-shot is-add">
      <img className="is-light" src="/add-white-apple.webp" alt="" />
      <img className="is-dark" src="/add-black-apple.webp" alt="" />
    </figure>
  )
}

function isRussianLanguage() {
  const tag = (navigator.languages?.[0] || navigator.language || '').toLowerCase()
  return tag.startsWith('ru')
}

function AndroidMark() {
  return (
    <span className="landing-store-icon" aria-hidden="true">
      <svg viewBox="0 4.6 24 13.8">
        <path
          fill="currentColor"
          d="M17.6 9.48 19.44 6.3a.637.637 0 0 0-1.11-.59l-1.88 3.24a11.46 11.46 0 0 0-8.94 0L5.65 5.67a.643.643 0 0 0-1.11.63l1.84 3.18C2.7 11.25 1 14.44 1 18h22c0-3.56-1.7-6.75-5.4-8.52z"
        />
        <circle cx="7" cy="14" r="1.15" fill="#fd7115" />
        <circle cx="17" cy="14" r="1.15" fill="#fd7115" />
      </svg>
    </span>
  )
}

function AppleMark() {
  return (
    <span className="landing-store-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path
          fill="currentColor"
          d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
        />
      </svg>
    </span>
  )
}

const spots = [
  { x: 15, y: 9, ru: 'Хват левой рукой', en: 'Left hand grip' },
  { x: 9, y: 82, ru: 'Опора на левую ногу', en: 'Left foothold' },
  { x: 94, y: 79, ru: 'Опора правой рукой', en: 'Right hand support' },
]
const appUrl = '/app?source=home'
export function LandingPage({ mode }: { mode: 'desktop' | 'mobile' }) {
  const [russian, setRussian] = useState(isRussianLanguage)
  const lang = russian ? 'ru' : 'en'
  const { night, setNight } = useSession()
  const [menu, open] = useState(false)
  const [spot, pick] = useState(0)
  const [platform, choose] = useState<GuideId>(readPhonePlatform)
  const [done, installed] = useState(isAppInstalled)
  useEffect(() => subscribeInstallPrompt(() => installed(isAppInstalled())), [])
  const links = [
    ['how', russian ? 'Как работает' : 'How it works'],
    ['install', russian ? 'Установка' : 'Install'],
    ['faq', russian ? 'Вопросы' : 'FAQ'],
  ]
  const jump = (id: string) => {
    open(false)
    document.getElementById(id)?.scrollIntoView()
  }
  const install = async () => {
    if (mode === 'mobile' && readPhonePlatform() === 'android' && platform === 'android' && !done) {
      if ((await promptInstall()) === 'accepted') {
        installed(true)
        return
      }
    }
    jump('install')
  }
  return (
    <main className="bc-landing" lang={lang}>
      <header className="site-bar">
        <button className="site-brand" onClick={() => jump('start')}>
          <SvgIcon src="/logo.svg" size={38} />
          Beta Climb
        </button>
        <nav className={menu ? 'open' : ''}>
          {links.map(([id, text]) => (
            <button key={id} onClick={() => jump(id)}>
              {text}
            </button>
          ))}
        </nav>
        <div className="site-tools">
          <button className="bc-round" aria-label="Русский / English" onClick={() => setRussian(!russian)}>
            {russian ? 'EN' : 'RU'}
          </button>
          <button
            className="bc-round"
            aria-label={russian ? 'Сменить тему' : 'Change theme'}
            onClick={() => setNight(!night)}
          >
            {night ? <Sun /> : <Moon />}
          </button>
          <a href={appUrl}>
            {russian ? 'В приложение' : 'Open app'}
            <ArrowUpRight size={18} />
          </a>
          <button
            className="site-menu bc-round"
            aria-expanded={menu}
            aria-label={russian ? 'Меню' : 'Menu'}
            onClick={() => open(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      <section className="site-hero" id="start">
        <div className="site-copy">
          <h1>
            {russian ? 'Разбери свой' : 'Review your'} <em>{russian ? 'пролаз' : 'climb'}</em>
          </h1>
          <p>
            {russian
              ? 'Сними попытку на видео. Beta Climb отметит ключевые движения и подскажет, что попробовать на следующем заходе.'
              : 'Film an attempt. Beta Climb highlights key moves and shows you what to try on your next go.'}
          </p>
          <div className="site-actions">
            <a href={appUrl} className="bc-action">
              {russian ? 'Начать разбор' : 'Start a review'}
              <ArrowRight size={20} />
            </a>
            <button onClick={() => void install()}>
              <ArrowDownToLine size={19} />
              {done ? (russian ? 'Установлено' : 'Installed') : russian ? 'Установить' : 'Install'}
            </button>
          </div>
        </div>
        <div className="site-photo">
          <img
            src="/climbing/hero.webp"
            alt={russian ? 'Скалолазка на нависающей стене' : 'Climber on an overhang'}
          />
          <span className="site-example">
            <ScanLine size={18} />
            {russian ? 'Пример разбора' : 'Sample review'}
          </span>
          {spots.map((s, i) => (
            <button
              className="site-spot"
              key={i}
              style={{ top: s.y + '%', left: s.x + '%' }}
              aria-label={s[lang]}
              aria-pressed={i === spot}
              onClick={() => pick(i)}
            />
          ))}
          <button className="site-move" onClick={() => pick((spot + 1) % spots.length)}>
            <span>0{spot + 1} / 03</span>
            <strong aria-live="polite">{spots[spot][lang]}</strong>
            <ChevronRight />
          </button>
        </div>
      </section>
      <HowWorks russian={russian} />
      <section className="site-install" id="install">
        <div>
          <h2>{russian ? 'Всегда под рукой' : 'Always within reach'}</h2>
          <p>
            {russian
              ? 'Добавь Beta Climb на главный экран телефона.'
              : 'Add Beta Climb to your phone’s home screen.'}
          </p>
          <div className="site-actions">
            {(['android', 'ios'] as const).map((v) => (
              <button key={v} aria-pressed={v === platform} onClick={() => choose(v)}>
                {v === 'ios' ? <AppleMark /> : <AndroidMark />}
                {v === 'ios' ? 'iOS' : 'Android'}
              </button>
            ))}
          </div>
          {mode === 'desktop' ? (
            <SiteQr />
          ) : (
            platform === 'android' &&
            readPhonePlatform() === 'android' && (
              <button className="bc-action" disabled={done} onClick={() => void install()}>
                {done ? (russian ? 'Установлено' : 'Installed') : russian ? 'Установить' : 'Install'}
              </button>
            )
          )}
        </div>
        <ol key={platform}>
          {INSTALL_PAGES[lang][platform].map((page, i) => {
            const kind = pageShot(page)
            return (
              <li key={page.title}>
                <b>{i + 1}</b>
                <div>
                  <strong>{page.title}</strong>
                  <p>{page.text}</p>
                  {kind && <InstallStepShot kind={kind} />}
                </div>
              </li>
            )
          })}
        </ol>
      </section>
      <FaqPage russian={russian} />
      <footer>
        <strong>Beta Climb</strong>
        <a href={appUrl}>
          {russian ? 'Открыть приложение' : 'Open app'} <ArrowUpRight />
        </a>
      </footer>
    </main>
  )
}
