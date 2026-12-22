import { createId } from '../shared/createId'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, CirclePlus, Layers, MapPin, Mountain, Search } from 'lucide-react'
import { useBook, updateBook, photoOf, status, routePath, type Wall } from '../features/community/model'
import { AttemptRow, Inbox, Sheet, WallPhoto } from '../features/community/Kit'
import { plural } from '../entities/attempt'

const filters = {
  discipline: 'Дисциплина',
  grade: 'Категория',
  gym: 'Скалодром',
  terrain: 'Тип стены',
  angle: 'Угол',
  color: 'Цвет',
  status: 'Статус',
}
type Field = keyof typeof filters
const keys = Object.keys(filters) as Field[]

function NewWall({ close }: { close: (id?: string) => void }) {
  return (
    <Sheet title="Новая трасса" close={() => close()}>
      <form
        className="bc-fields"
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const id = createId()
          const value = (key: string) => String(data.get(key)).trim()
          const wall = {
            id,
            name: value('name'),
            gym: value('gym'),
            grade: value('grade'),
            discipline: value('discipline'),
            terrain: value('terrain'),
            angle: value('angle') + '°',
            color: value('color'),
          }
          updateBook((b) => ({ ...b, walls: [wall, ...b.walls] }))
          close(id)
        }}
      >
        {['name', 'gym', 'grade', 'color'].map((key, i) => (
          <label key={key}>
            {['Название', 'Скалодром', 'Категория', 'Цвет зацепов'][i]}
            <input name={key} maxLength={50} required pattern=".*\S.*" />
          </label>
        ))}
        <label>
          Дисциплина
          <select name="discipline">
            <option>Боулдеринг</option>
            <option>Трудность</option>
            <option>Скорость</option>
          </select>
        </label>
        <label>
          Тип стены
          <select name="terrain">
            <option>Вертикаль</option>
            <option>Нависание</option>
            <option>Плита</option>
          </select>
        </label>
        <label>
          Угол в градусах
          <input type="number" required name="angle" min="-90" max="90" defaultValue="0" />
        </label>
        <button className="bc-action">Сохранить на устройстве</button>
      </form>
    </Sheet>
  )
}

export function ClimbsPage() {
  const { catalog, sorted, entries } = useBook()
  const [query, search] = useState('')
  const [selected, select] = useState('')
  const [choices, filter] = useState<Partial<Record<Field, string>>>({})
  const [adding, add] = useState(false)
  const [picker, pick] = useState(false)
  const [grade, setGrade] = useState('')
  const value = (w: Wall, k: Field) => (k === 'status' ? status(entries(w)) : w[k])
  const walls = catalog.filter(
    (w) =>
      keys.every((k) => !choices[k] || choices[k] === value(w, k)) &&
      [w.name, w.gym, w.grade, w.color].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const active = walls.find((w) => w.id === selected) || walls[0]
  const options = (k: Field) => Array.from(new Set(catalog.map((w) => value(w, k))))
  const reset = () => {
    filter({})
    search('')
  }
  const choose = (k: Field, v: string) => filter({ ...choices, [k]: v })
  const cover = (w: Wall) => photoOf(w, entries(w))
  return (
    <main className="screen bc">
      <header className="bc-row bc-top">
        <div className="bc-grow">
          <h1>Найти трассу</h1>
          <label className="bc-filter bc-gym">
            <MapPin size={16} />
            {choices.gym || 'Все скалодромы'}
            <ChevronDown size={14} />
            <select
              aria-label="Скалодром"
              value={choices.gym || ''}
              onChange={(e) => choose('gym', e.target.value)}
            >
              <option value="">Все скалодромы</option>
              {options('gym').map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </div>
        <Inbox />
      </header>
      <div className="bc-search">
        <Search size={20} />
        <input
          aria-label="Поиск трасс"
          type="search"
          placeholder="Трасса или зал"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button onClick={() => add(true)}>
          <CirclePlus size={18} />
          Добавить
        </button>
      </div>
      <div className="bc-rail bc-filters">
        <button aria-pressed={!query && keys.every((k) => !choices[k])} onClick={reset}>
          Все
        </button>
        {keys
          .filter((k) => k !== 'gym')
          .map((k) => (
            <label className="bc-filter" key={k} data-active={!!choices[k]}>
              {choices[k] || filters[k]}
              <ChevronDown size={15} />
              <select aria-label={filters[k]} value={choices[k] || ''} onChange={(e) => choose(k, e.target.value)}>
                <option value="">{filters[k]} · Все</option>
                {options(k).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
      </div>
      {active ? (
        <>
          <div className="bc-wall">
            <WallPhoto key={active.id} wall={active} record={entries(active)[0]} />
            <span className="bc-count">
              <Mountain size={16} />
              {plural(walls.length, 'трасса', 'трассы', 'трасс')}
            </span>
            <button className="bc-round" aria-label="Выбрать трассу" onClick={() => pick(true)}>
              <Layers size={19} />
            </button>
            <Link className="bc-wall-label" to={routePath(active.id)}>
              <span className="bc-grow">
                <strong>{active.name}</strong>
                <small>
                  {active.grade} · {active.gym} · {active.photo ? 'Демо' : status(entries(active))}
                </small>
              </span>
              <ArrowUpRight />
            </Link>
          </div>
          <h2>{query || keys.some((k) => choices[k]) ? 'Подходящие трассы' : 'Трассы для тебя'}</h2>
          <div className="bc-rail bc-tiles">
            {[...walls.filter((w) => w.id !== active.id), active].map((w) => (
              <Link className="bc-tile" key={w.id} to={routePath(w.id)}>
                {cover(w) && <img src={cover(w)} alt="" />}
                <span>{w.grade}</span>
                <span>{status(entries(w))}</span>
                <div>
                  <strong>{w.name}</strong>
                  <small>
                    {w.gym} · {w.terrain}
                  </small>
                </div>
                <ArrowUpRight />
              </Link>
            ))}
          </div>
        </>
      ) : (
        <button className="bc-muted" onClick={reset}>
          Трасс не найдено · Сбросить фильтры
        </button>
      )}
      {sorted.length > 0 && (
        <section>
          <div className="bc-row bc-section">
            <h2>Все пролазы</h2>
            <select aria-label="Категория пролаза" value={grade} onChange={(e) => setGrade(e.target.value)}>
              <option value="">Все категории</option>
              {[...new Set(sorted.map((a) => a.gradeLabel?.match(/\d/)?.[0]).filter(Boolean))].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
          {sorted
            .filter((a) => !grade || a.gradeLabel?.includes(grade))
            .map((a) => (
              <AttemptRow a={a} key={a.id} />
            ))}
        </section>
      )}
      <small>Примеры трасс сообщества отмечены как демо. Свои трассы можно добавить на этом устройстве.</small>
      {adding && (
        <NewWall
          close={(id) => {
            add(false)
            if (id) {
              reset()
              select(id)
            }
          }}
        />
      )}
      {picker && (
        <Sheet title="Выбери трассу" close={() => pick(false)}>
          {walls.map((w) => (
            <button
              key={w.id}
              className="bc-muted"
              onClick={() => {
                select(w.id)
                pick(false)
              }}
            >
              {w.name} · {w.grade}
            </button>
          ))}
        </Sheet>
      )}
    </main>
  )
}
