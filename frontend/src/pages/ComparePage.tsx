import { useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Crosshair } from 'lucide-react'
import { attemptMediaUrl, type Attempt } from '../shared/api'
import { RouteField } from '../features/climbs/RoutePicker'
import { BackLink, Segment } from '../features/community/Kit'
import { linkAttempt, useBook } from '../features/community/model'
import { videoTime } from '../features/analysis/AttemptStage'

function Comparison({ before, after }: { before: Attempt; after: Attempt }) {
  const players = useRef<(HTMLVideoElement | null)[]>([])
  const [mode, show] = useState(0)
  const [indexes, select] = useState([0, 0])
  const pair = [before, after]
  const moments = pair.map((a, i) => a.moments[indexes[i]])
  const change = after.previousAttemptId === before.id ? after.change : undefined
  function sync() {
    pair.forEach((a, i) => {
      const video = players.current[i]
      if (!video) return
      video.pause()
      video.currentTime = (a.trimStartSec || 0) + (moments[i]?.timeSec || 0)
    })
  }
  return (
    <>
      <Segment options={['Рядом', 'До', 'После']} index={mode} select={show} />
      <div className="bc-pair">
        {pair.map((a, i) => (
          <div key={a.id} hidden={!!mode && mode !== i + 1}>
            <strong>{i ? 'После' : 'До'}</strong>
            <video
              ref={(node) => {
                players.current[i] = node
              }}
              controls
              muted
              playsInline
              src={a.mediaUrl || attemptMediaUrl(a.id)}
              onLoadedMetadata={(e) => {
                e.currentTarget.currentTime = (a.trimStartSec || 0) + (moments[i]?.timeSec || 0)
              }}
            />
            {a.moments.length > 0 && (
              <select
                aria-label={i ? 'Момент после' : 'Момент до'}
                value={indexes[i]}
                onChange={(e) => {
                  const index = Number(e.target.value)
                  select(indexes.map((n, j) => (j === i ? index : n)))
                  const player = players.current[i]
                  if (player) {
                    player.pause()
                    player.currentTime = (a.trimStartSec || 0) + a.moments[index].timeSec
                  }
                }}
              >
                {a.moments.map((m, j) => (
                  <option key={m.id} value={j}>
                    {videoTime(m.timeSec)} · {m.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
      </div>
      <button
        className="bc-action"
        onClick={() => {
          show(0)
          sync()
        }}
      >
        <Crosshair />
        Совместить кадры
      </button>
      <section className="bc-chart">
        <h2>{change?.title || 'Сравни движение'}</h2>
        {pair.map((a, i) => (
          <p key={a.id}>
            <strong>
              {i ? 'После' : 'До'} · {videoTime(moments[i]?.timeSec || 0)}
            </strong>
            <br />
            {(i ? change?.after : change?.before) || moments[i]?.happened || 'Нет описания движения'}
          </p>
        ))}
        <p>
          {change?.note ||
            'Выбери одно движение в обоих видео и совмести кадры. Если метки нет, видео откроется с начала.'}
        </p>
      </section>
    </>
  )
}

export function ComparePage() {
  const { id } = useParams()
  const { sorted, links } = useBook()
  const [selected, set] = useState('')
  const current = sorted.find((a) => a.id === id)
  if (!current) return <Navigate to="/history" replace />
  const options = sorted.filter(
    (a) =>
      a.id !== current.id &&
      (current.previousAttemptId === a.id ||
        a.previousAttemptId === current.id ||
        (links[current.id] && links[a.id] === links[current.id])),
  )
  const other = options.find((a) => a.id === (selected || current.previousAttemptId)) || options[0]
  const [before, after] = other && other.createdAt > current.createdAt ? [current, other] : [other, current]
  return (
    <main className="screen bc">
      <header className="bc-row">
        <BackLink fallback={'/attempt/' + id} />
        <h1 className="bc-grow">Сравнение</h1>
      </header>
      {other ? (
        <>
          <label className="bc-fields">
            Сравнить «{current.fileName}» с
            <select value={other.id} onChange={(e) => set(e.target.value)}>
              {options.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fileName} · {new Date(a.createdAt).toLocaleString('ru-RU')}
                </option>
              ))}
            </select>
          </label>
          <Comparison key={other.id} before={before} after={after} />
        </>
      ) : (
        <>
          <p>Для сравнения привяжи две попытки к одной трассе в её истории.</p>
          <RouteField value={links[current.id] || ''} choose={wall => linkAttempt(current.id, wall)} />
          {links[current.id] && <Link className="bc-action" to={'/climbs/' + links[current.id]}>
            Добавить вторую попытку
          </Link>}
        </>
      )}
    </main>
  )
}
