import { useId, useState } from 'react'
import { Info, Trophy } from 'lucide-react'
import { plural } from '../../entities/attempt'
import { levels, type climbingScore } from './statistics'
import { Sheet } from './Kit'

export type Score = ReturnType<typeof climbingScore>

export function ScoreChart({ result, active }: { result: Score; active: boolean }) {
  const { score, level, sent, known, completed, routes } = result
  const gradient = useId()
  const [open, show] = useState(false)
  const next = levels[level + 1]
  const label = score === null ? 'Пока нет оценки' : 'Уровень ' + (level + 1) + ' · ' + levels[level].name
  return (
    <>
      <div className="bc-row score-heading">
        <Trophy /><h2 className="bc-grow">Успешность</h2>
        <button aria-label="Как рассчитывается оценка" tabIndex={active ? 0 : -1}
          disabled={!active} onClick={() => show(true)}><Info size={20} /></button>
      </div>
      <div className="score-ring" role="img" aria-label={score === null ? label : score + ' из 100'}>
        <svg viewBox="0 0 160 160" aria-hidden="true">
          <defs>
            <linearGradient id={gradient} x1="0" x2="1" y1="0" y2="0.35">
              <stop stopColor="#ffda32" /><stop offset="1" stopColor="var(--bc-orange)" />
            </linearGradient>
          </defs>
          <g transform="rotate(-90 80 80)" fill="none" strokeWidth="14">
            <circle cx="80" cy="80" r="68" stroke="var(--bc-border)" />
            <circle className="score-fill" cx="80" cy="80" r="68" pathLength="100"
              stroke={'url(#' + gradient + ')'} strokeDasharray="100" strokeDashoffset={100 - (score ?? 0)} />
            <circle cx="80" cy="80" r="68" pathLength="100" stroke="var(--bc-surface)"
              strokeWidth="16" strokeDasharray="0.65 19.35" strokeDashoffset="0.325" />
          </g>
        </svg>
        <b>{score ?? '—'}</b>
        <small>из 100</small>
      </div>
      <div className="score-level">
        <b>{label}</b>
        <small>{score === null ? 'Нужна попытка с результатом' : next
          ? 'До следующего уровня · ' + plural(next.min - score, 'балл', 'балла', 'баллов')
          : 'Максимальный уровень'}</small>
      </div>
      {open && active && (
        <Sheet title="Как считается успешность" close={() => show(false)}>
          <p>Оценка показывает, как часто ты доходишь до финиша за выбранный период. Сложность трасс в расчёт не входит.</p>
          {known > 0 && <div className="score-formula">
            <div className="bc-row">Успешные попытки <b>{sent} из {known}</b></div>
            {routes > 0 && <div className="bc-row">Пройденные трассы <b>{completed} из {routes}</b></div>}
            <b>{routes ? `60 × ${sent}/${known} + 40 × ${completed}/${routes}` : `100 × ${sent}/${known}`} ≈ {score}</b>
          </div>}
          <p>Доля топов даёт до 60 баллов, доля пройденных трасс — до 40. Трасса засчитывается один раз, даже если ты прошёл её несколько раз.</p>
          <small>Записи без итога пропускаем. Если ни одна попытка с результатом не привязана к трассе, берём только процент топов. Балл округляем до целого.</small>
          <div className="bc-rows score-levels">
            {levels.map((item, i) => <div key={item.min} className="bc-row" aria-current={i === level}>
              <b>{i + 1}. {item.name}</b>
              <span>{item.min}–{(levels[i + 1]?.min ?? 101) - 1}</span>
            </div>)}
          </div>
        </Sheet>
      )}
    </>
  )
}
