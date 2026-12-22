import { useState } from 'react'

const FAQ = {
  ru: [
    { q:'Где хранится видео?', a:'После подтверждения видео отправляется на сервер для разбора. Добавление в личную ленту остаётся в этом браузере.' },
    {
      q: 'Это бесплатно?',
      a: 'Beta Climb ставится из браузера и открывается как приложение. Подписку оформлять не нужно.',
    },
    {
      q: 'Какой телефон подойдёт?',
      a: 'Любой, на котором открывается сайт. На Android установка идёт из Chrome, на iPhone — из Safari.',
    },
    {
      q: 'Как снять попытку?',
      a: 'Поставь камеру неподвижно. В кадре один человек, вся трасса и различимые цвета зацепов.',
    },
    {
      q: 'Что если разбор не собрался?',
      a: 'Так бывает, когда трасса не целиком или картинка смазана. Сними попытку ещё раз по тем же правилам.',
    },
    {
      q: 'Можно сравнить две попытки?',
      a: 'Выбери две попытки в истории одной трассы и совмести кадры, чтобы увидеть разницу в движении.',
    },
  ],
  en: [
    { q:'Where is my video stored?', a:'When you confirm, the video is sent to the server for review. Your feed entries stay in this browser.' },
    {
      q: 'Is it free?',
      a: 'Beta Climb installs from the browser and opens like an app. There is no subscription to start.',
    },
    {
      q: 'Which phone do I need?',
      a: 'Any phone that can open the site. On Android, install from Chrome. On iPhone, install from Safari.',
    },
    {
      q: 'How do I film an attempt?',
      a: 'Keep the camera still. One climber, the whole route in frame, and holds you can tell apart.',
    },
    {
      q: 'What if the breakdown fails?',
      a: 'That happens when the route is cut off or the picture is blurry. Film the attempt again the same way.',
    },
    {
      q: 'Can I compare two attempts?',
      a: 'Yes. Once you have two, put them side by side and see what changed: pace, position, and where you came off.',
    },
  ],
} as const

function FaqItem({
  id,
  question,
  answer,
  open,
  onToggle,
}: {
  id: string
  question: string
  answer: string
  open: boolean
  onToggle: () => void
}) {
  return (
    <div className={open ? 'faq-item is-open' : 'faq-item'}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="faq-item-fill" aria-hidden="true" />
        <span className="faq-item-q">{question}</span>
        <span className="faq-chevron" aria-hidden="true">
          <svg viewBox="0 0 16 16">
            <path d="M3.2 5.6 8 10.4l4.8-4.8" />
          </svg>
        </span>
      </button>
      <div id={id} className="faq-answer" role="region">
        <div>
          <p>{answer}</p>
        </div>
      </div>
    </div>
  )
}

export function FaqPage({ russian }: { russian: boolean }) {
  const items = FAQ[russian ? 'ru' : 'en']
  const [open, setOpen] = useState(0)

  return (
    <section className="landing-frame faq-page" id="faq" aria-labelledby="faq-title">
      <div className="faq-wrap">
        <h2 id="faq-title">FAQ</h2>
        <div className="faq-list">
          {items.map((item, index) => (
            <FaqItem
              key={item.q}
              id={`faq-answer-${index}`}
              question={item.q}
              answer={item.a}
              open={open === index}
              onToggle={() => setOpen(open === index ? -1 : index)}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
