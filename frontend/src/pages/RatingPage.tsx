import { Trophy } from 'lucide-react'
import { useSession } from '../app/session'

export function RatingPage() {
  const { profile, attempts } = useSession()
  const completed = attempts.filter((attempt) => attempt.result === 'sent').length
  return (
    <main className="screen bc">
      <header className="bc-row bc-top"><h1><Trophy /> Рейтинг</h1></header>
      <section className="bc-card">
        <h2>{profile?.nickname}</h2>
        <p>Ваш рейтинг в сообществе</p>
        <strong>{completed * 100 + attempts.length} XP</strong>
      </section>
    </main>
  )
}
