import { Trophy } from 'lucide-react'
import { useSession } from '../app/session'
import { Avatar } from '../features/community/Feed'
import { authors } from '../features/community/model'

export function RatingPage() {
  const { profile, attempts } = useSession()
  const completed = attempts.filter((attempt) => attempt.result === 'sent').length
  const fakePlayers = ['Алексей Воронцов', 'Мария Климова', 'Илья Смирнов', 'Ника Орлова', 'Денис Котов', 'Софья Лебедева', 'Роман Беляев', 'Елена Морозова', 'Павел Волков', 'Дарья Соколова', 'Кирилл Фомин', 'Анна Назарова', 'Михаил Егоров', 'Ольга Власова', 'Тимур Захаров', 'Лиза Крылова', 'Степан Титов', 'Вера Макарова', 'Артём Громов', 'Полина Жукова']
  const players = [profile?.nickname || 'Вы', ...authors, ...fakePlayers]
  const scores = players.map((_, index) => Math.max(180, 1180 - index * 34))
  return (
    <main className="screen bc">
      <header className="bc-row bc-top"><h1><Trophy /> Рейтинг</h1></header>
      <section className="bc-rating-podium" aria-label="Топ рейтинга">
        {[1, 0, 2].map((place) => (
          <div className={`bc-rating-podium-item place-${place + 1}`} key={place}>
            <span className="bc-rating-oval"><Avatar i={place === 0 ? undefined : place - 1} /><b>{place + 1}</b></span>
            <strong>{players[place]}</strong>
            <small>{scores[place]} XP</small>
          </div>
        ))}
      </section>
      <section className="bc-rating-list">
        {players.slice(3).map((name, index) => (
          <div className="bc-rating-row" key={name + index}>
            <b>{index + 4}</b><Avatar i={(index + 2) % 4} /><strong>{name}</strong><span>{scores[index + 3]} XP</span>
          </div>
        ))}
      </section>
    </main>
  )
}
