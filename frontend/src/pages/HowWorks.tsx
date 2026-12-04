import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'

const STEPS = {
  ru: [
    {
      title: 'Установите приложение',
      text: 'Добавьте Beta Climb на главный экран из браузера. С иконки сразу откроется приложение.',
    },
    {
      title: 'Запишите видео',
      text: 'Поставьте камеру неподвижно и снимите трассу целиком. Один человек, чёткая картинка, цвета зацепов различимы.',
    },
    {
      title: 'Получи рекомендации',
      text: 'Beta Climb находит зацепки, следит за руками, ногами и корпусом и отмечает моменты, где пролаз можно сделать лучше.',
    },
  ],
  en: [
    {
      title: 'Install the app',
      text: 'Add Beta Climb to your home screen from the browser. The icon opens the app right away.',
    },
    {
      title: 'Record a video',
      text: 'Keep the camera still and frame the whole route. One climber, a clear picture, holds you can tell apart.',
    },
    {
      title: 'Get recommendations',
      text: 'Beta Climb finds the holds, follows hands, feet and body, and marks the moments you can climb better.',
    },
  ],
} as const

const PHONE_FRAME = '/iPhone%2014%20Pro%20Max.png'
const PHONE_SCREENS = ['/home.png', '/vid_record.png', '/analres.png'] as const

function stepOpen(progress: number, index: number) {
  return 1 - Math.min(1, Math.abs(progress - index))
}

function slideMotion(progress: number, index: number): CSSProperties {
  const delta = index - progress
  return {
    opacity: Math.max(0, 1 - Math.abs(delta)),
    transform: `translateY(${delta * 100}%)`,
  }
}

function HowPill({
  n,
  title,
  text,
  open,
  onJump,
}: {
  n: number
  title: string
  text: string
  open: number
  onJump: () => void
}) {
  const bodyRef = useRef<HTMLSpanElement>(null)
  const [full, setFull] = useState(0)

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const measure = () => setFull(body.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    return () => observer.disconnect()
  }, [text])

  return (
    <li>
      <button
        type="button"
        className="how-pill"
        style={{ '--open': open } as CSSProperties}
        aria-current={open > 0.65 ? 'step' : undefined}
        onClick={onJump}
      >
        <span className="how-pill-row">
          <span className="how-pill-num">{n}</span>
          <span className="how-pill-title">{title}</span>
        </span>
        <span className="how-pill-more" style={{ height: full * open }}>
          <span className="how-pill-text" ref={bodyRef}>
            {text}
          </span>
        </span>
      </button>
    </li>
  )
}

function HowSlide({
  steps,
  progress,
  onJump,
}: {
  steps: readonly { title: string; text: string }[]
  progress: number
  onJump: (index: number) => void
}) {
  const shown = Math.min(steps.length - 1, Math.max(0, Math.round(progress)))
  const next = Math.min(steps.length - 1, shown + 1)

  return (
    <div className="how-slide">
      <button
        type="button"
        className="how-pill how-slide-pill"
        aria-current="step"
        onClick={() => onJump(next === shown ? shown : next)}
      >
        <span className="how-pill-row">
          <span className="how-slide-nums">
            {steps.map((step, index) => (
              <span
                key={step.title}
                className="how-pill-num"
                style={slideMotion(progress, index)}
                aria-hidden={index !== shown}
              >
                {index + 1}
              </span>
            ))}
          </span>
          <span className="how-slide-titles">
            {steps.map((step, index) => (
              <span
                key={step.title}
                className="how-pill-title"
                style={slideMotion(progress, index)}
                aria-hidden={index !== shown}
              >
                {step.title}
              </span>
            ))}
          </span>
        </span>
      </button>
      <div className="how-slide-texts" aria-live="polite">
        {steps.map((step, index) => (
          <p key={step.title} style={slideMotion(progress, index)} aria-hidden={index !== shown}>
            {step.text}
          </p>
        ))}
      </div>
    </div>
  )
}

export function HowWorks({
  russian,
  pageScroll,
  scrollRef,
  onJump,
}: {
  russian: boolean
  pageScroll: boolean
  scrollRef: { readonly current: HTMLDivElement | null }
  onJump: (id: string) => void
}) {
  const sectionRef = useRef<HTMLElement>(null)
  const [progress, setProgress] = useState(0)
  const steps = STEPS[russian ? 'ru' : 'en']
  const title = russian
    ? { lead: 'Как это ', accent: 'работает' }
    : { lead: 'How it ', accent: 'works' }

  useEffect(() => {
    const section = sectionRef.current
    const scroll = scrollRef.current
    if (!section || !scroll) return

    let frame = 0
    const read = () => {
      const root = scroll.getBoundingClientRect().top + (pageScroll ? window.scrollY : 0)
      const sectionTop = section.getBoundingClientRect().top - root + (pageScroll ? window.scrollY : scroll.scrollTop)
      const unit = section.offsetHeight / steps.length
      const next = unit <= 0 ? 0 : (pageScroll ? window.scrollY : scroll.scrollTop) - sectionTop
      const value = Math.min(steps.length - 1, Math.max(0, next / unit))
      setProgress((prev) => (Math.abs(prev - value) < 0.004 ? prev : value))
    }
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        read()
      })
    }
    const target = pageScroll ? window : scroll
    target.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    read()
    return () => {
      if (frame) cancelAnimationFrame(frame)
      target.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [pageScroll, scrollRef, steps.length])

  return (
    <section className="how-works" id="how" ref={sectionRef} aria-labelledby="how-title" style={{ '--how-steps': steps.length } as CSSProperties}>
      {steps.map((_, index) => (
        <div
          key={index}
          className="landing-frame how-stop"
          id={index === 0 ? undefined : `how-${index}`}
          style={{ top: `${index * 100}lvh` }}
        />
      ))}
      <div className="how-sticky">
        <div className="how-copy">
          <h2 id="how-title">
            {title.lead}
            <em>{title.accent}</em>
          </h2>
          <ol className="how-pills">
            {steps.map((step, index) => (
              <HowPill
                key={step.title}
                n={index + 1}
                title={step.title}
                text={step.text}
                open={stepOpen(progress, index)}
                onJump={() => onJump(index === 0 ? 'how' : `how-${index}`)}
              />
            ))}
          </ol>
          <HowSlide
            steps={steps}
            progress={progress}
            onJump={(index) => onJump(index === 0 ? 'how' : `how-${index}`)}
          />
        </div>
        <div className="how-phone" aria-hidden="true">
          <div className="how-phone-stage">
            {PHONE_SCREENS.map((src, index) => (
              <img
                key={src}
                className="how-phone-shot"
                src={src}
                alt=""
                style={{ opacity: stepOpen(progress, index) }}
              />
            ))}
            <img className="how-phone-frame" src={PHONE_FRAME} alt="" />
          </div>
        </div>
      </div>
    </section>
  )
}
