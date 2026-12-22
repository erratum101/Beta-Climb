const STEPS = {
  ru: [
    {
      title: 'Откройте приложение',
      text: 'Создайте профиль и выберите трассу. Сохраните Beta Climb на главном экране для быстрого доступа.',
    },
    {
      title: 'Запишите видео',
      text: 'Поставьте камеру неподвижно и снимите трассу целиком. Один человек, чёткая картинка, цвета зацепов различимы.',
    },
    {
      title: 'Получите рекомендации',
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

import { useState } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'

export function HowWorks({ russian }: { russian: boolean }) {
  const [opened, select] = useState<number>()
  return (
    <section className="site-how" id="how">
      <h2>{russian ? 'Как это работает' : 'How it works'}</h2>
      <div>
        {STEPS[russian ? 'ru' : 'en'].map(({ title, text }, i) => (
          <button key={title} aria-expanded={opened === i} onClick={() => select(opened === i ? undefined : i)}>
            <img src={'/climbing/' + ['pine', 'sun', 'wave'][i] + '.webp'} loading="lazy" alt="" />
            <span>0{i + 1}</span>
            <strong>{title}</strong>
            {opened === i ? <ArrowDownRight /> : <ArrowUpRight />}
            {opened === i && <p>{text}</p>}
          </button>
        ))}
      </div>
    </section>
  )
}
