import { authors, community, portrait, type Wall } from './model'

export type DemoStory = {
  id: string
  photo: string
  caption: string
  wall?: Wall
}

// Each series has its own persistent IDs, independent of the order of the feed.
function series(id: string, frames: [number | 'hero' | 'app', string][]): DemoStory[] {
  return frames.map(([source, caption]) => {
    const wall = typeof source === 'number' ? community[source] : undefined
    const photo = wall?.photo ?? (source === 'hero' ? '/climbing/hero.webp' : '/male-onboarding.webp')
    return { id: `demo-${id}-${wall?.id ?? source}`, photo, caption, wall }
  })
}

const sets = [
  series('max', [
    [0, 'Наконец-то дотянулся до финиша без прыжка!'],
    [2, 'А вот и следующий проект. Кто уже пробовал?'],
  ]),
  series('anna', [
    [1, 'Первый выезд в Карелию в этом сезоне'],
    [3, 'Вспомнили прошлогоднюю поездку к морю'],
    ['hero', 'Завтра снова в зал. Кто со мной?'],
  ]),
  series('liza', [
    [2, 'Сегодня вся тренировка на рельефах'],
    [0, 'Макс прошёл свой проект!'],
    ['hero', 'Ещё одна попытка перед закрытием'],
    [1, 'На выходных хочется на скалы'],
  ]),
  series('ilya', [
    [3, 'Первый маршрут над морем'],
    [1, 'А месяц назад были среди сосен'],
    [2, 'После скал снова привыкаем к залу'],
    ['hero', 'Смотрим, как друзья проходят нависание'],
    [0, 'Последний пролаз дня'],
  ]),
  series('club', [
    ['hero', 'Куда поедем лазать на этой неделе?'],
    [0, 'Начнём с боулдеринга в «Севере»'],
    [2, 'Синие рельефы для тех, кто любит плиты'],
    [1, 'За гранитом отправляемся в Карелию'],
    [3, 'За длинными маршрутами — к морю'],
    ['app', 'Снимите свой пролаз и поделитесь им с друзьями'],
  ]),
]

export const demoStories = sets.map((items, i) => ({
  name: authors[i] ?? 'Beta Climb',
  avatar: authors[i] ? portrait(i) : '/icon-192.png',
  items,
}))
