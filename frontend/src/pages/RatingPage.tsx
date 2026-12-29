import { useSession } from '../app/session'
import { Avatar } from '../features/community/Feed'
import { authors } from '../features/community/model'

function Score({ value }: { value: number }) {
  return <span className="bc-rating-score">{value}<span role="img" aria-label="скальники" /></span>
}

export function RatingPage() {
  const { profile } = useSession()
  const fakePlayers = ['Алексей Воронцов', 'Мария Климова', 'Илья Смирнов', 'Ника Орлова', 'Денис Котов', 'Софья Лебедева', 'Роман Беляев', 'Елена Морозова', 'Павел Волков', 'Дарья Соколова', 'Кирилл Фомин', 'Анна Назарова', 'Михаил Егоров', 'Ольга Власова', 'Тимур Захаров', 'Лиза Крылова', 'Степан Титов', 'Вера Макарова', 'Артём Громов', 'Полина Жукова']
  const players = [profile?.nickname || 'Вы', ...authors, ...fakePlayers]
  const scores = players.map((_, index) => Math.max(180, 1180 - index * 34))
  return (
    <main
      className="screen bc bc-rating"
      onScroll={({ currentTarget }) => {
        const progress = Math.min(1, Math.max(0, currentTarget.scrollTop / 200))
        currentTarget.style.setProperty('--podium-scroll', String(progress))
      }}
    >
      <header className="bc-page-title"><h1>Рейтинг</h1></header>
      <section className="bc-rating-podium" aria-label="Топ рейтинга">
        {[0, 1, 2].map((place) => (
          <div className={`bc-rating-podium-item place-${place + 1}`} key={place}>
            <span className="bc-rating-oval"><Avatar i={place === 0 ? undefined : place - 1} /><b>{place + 1}</b></span>
            <strong title={players[place]}>{players[place]}</strong>
            <Score value={scores[place]} />
          </div>
        ))}
      </section>
      <section className="bc-rating-list">
        {players.slice(3).map((name, index) => (
          <div className="bc-rating-row" key={name + index}>
            <b>{index + 4}</b><Avatar i={(index + 2) % 4} /><strong>{name}</strong><Score value={scores[index + 3]} />
          </div>
        ))}
      </section>
      <small>Демо · Пример рейтинга</small>
    </main>
  )
}
