import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, CirclePlus, History, Layers, List, Mountain, Search, SlidersHorizontal, X } from 'lucide-react'
import { useBook, updateBook, photoOf, status, routePath } from '../features/community/model'
import { AttemptRow, BackLink, Empty, Inbox, Save, Sheet, useOrigin, WallPhoto } from '../features/community/Kit'
import { matches, matchWall, PlaceButton, RouteList, RoutePicker, SearchField, WallForm } from '../features/climbs/RoutePicker'
import { plural } from '../entities/attempt'

const filters = {
  discipline: 'Дисциплина', grade: 'Категория', terrain: 'Тип стены', angle: 'Угол', color: 'Цвет', status: 'Статус',
}
type Field = keyof typeof filters
const keys = Object.keys(filters) as Field[]
const count = (n: number) => plural(n, 'трасса', 'трассы', 'трасс')

function FilterPanel({ params, apply, close }: {
  params: URLSearchParams
  apply: (next: URLSearchParams) => void
  close: () => void
}) {
  const { catalog, entries } = useBook()
  const [draft, setDraft] = useState(params)
  return (
    <Sheet title="Фильтры" close={close}>
      {keys.map(key => (
        <section key={key}>
          <h3>{filters[key]}</h3>
          <div className="bc-wrap">
            {[...new Set(catalog.map(w => key === 'status' ? status(entries(w)) : w[key]))]
              .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }))
              .map(v => (
                <button className="bc-chip" key={v} aria-pressed={draft.get(key) === v} onClick={() => {
                  const next = new URLSearchParams(draft)
                  if (next.get(key) === v) next.delete(key)
                  else next.set(key, v)
                  setDraft(next)
                }}>{v}</button>
              ))}
          </div>
        </section>
      ))}
      <div className="bc-row bc-apply">
        <button onClick={() => setDraft(new URLSearchParams())}>Сбросить</button>
        <button className="bc-action" onClick={() => apply(draft)}>Применить</button>
      </div>
    </Sheet>
  )
}

export function ClimbsPage({ search = false }: { search?: boolean }) {
  const { catalog, sorted, entries, links, recent = [], place: preferred, flags } = useBook()
  const { state } = useLocation()
  const origin = useOrigin()
  const [params, change] = useSearchParams()
  const [panel, show] = useState('')
  const query = params.get('q') ?? ''
  const place = params.get('place') ?? (catalog.some(w => w.gym === preferred) ? preferred : '') ?? ''
  const applied = keys.filter(k => params.has(k))
  const scope = params.get('scope')
  const filtered = !!(query || applied.length || scope || place)
  const walls = catalog.filter(w =>
    (!place || w.gym === place) && matchWall(w, query) &&
    applied.every(k => params.get(k) === (k === 'status' ? status(entries(w)) : w[k])) &&
    (scope !== 'mine' || !w.photo) && (scope !== 'saved' || flags.includes('save:wall:' + w.id)))
  const active = walls.find(w => w.id === params.get('selected')) ?? walls[0]
  const list = search || params.has('list')
  const others = walls.filter(w => w !== active)
  const [grade, setGrade] = useState('')
  const attempts = sorted.filter(a => !filtered || walls.some(w => w.id === links[a.id]) ||
    (query && !place && !scope && !applied.length && matches([a.routeName, a.fileName, a.gradeLabel].join(' '), query)))
  const activeGrade = attempts.some(a => a.gradeLabel === grade) ? grade : ''
  function set(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value || key === 'place') next.set(key, value)
    else next.delete(key)
    change(next, { replace: true, state })
  }
  function reset() {
    change({ place: '' }, { replace: true, state })
    if (!search) updateBook(b => ({ ...b, place: '' }))
  }
  function remember() {
    const term = query.trim()
    if (!term) return
    updateBook(b => ({ ...b, recent: [term, ...(b.recent ?? []).filter(v => v !== term)].slice(0, 6) }))
  }
  return (
    <main className="screen bc bc-catalog">
      <header className="bc-row bc-top">
        {search && <BackLink fallback="/climbs" />}
        <div className="bc-grow">
          <h1>{search ? 'Поиск' : 'Трассы'}</h1>
          <PlaceButton value={place} choose={v => {
            if (!search) updateBook(b => ({ ...b, place: v }))
            set('place', v)
          }} />
        </div>
        {search ? <button className="bc-round" aria-label="Добавить трассу" onClick={() => show('add')}><CirclePlus /></button> : <Inbox />}
      </header>
      {search ? (
        <SearchField query={query} change={v => set('q', v)} label="Трасса, место или цвет" submit={remember} />
      ) : (
        <div className="bc-search">
          <Link to={'/search?' + params} state={origin}><Search size={20} />Найти трассу</Link>
          <button aria-label="Добавить трассу" onClick={() => show('add')}>
            <CirclePlus size={18} />Добавить
          </button>
        </div>
      )}
      <div className="bc-rail bc-filters">
        <button className="bc-filter" aria-label="Фильтры" onClick={() => show('filters')}>
          <SlidersHorizontal size={18} />{!!applied.length && <span className="bc-unread" />}
        </button>
        <button aria-pressed={!scope && !applied.length} onClick={() => {
          const next = new URLSearchParams(params)
          for (const k of [...applied, 'scope']) next.delete(k)
          change(next, { replace: true, state })
        }}>Все</button>
        {applied.filter(k => k !== 'status' || params.get(k) !== 'В работе').map(k =>
          <button key={k} aria-pressed onClick={() => set(k, '')}>{params.get(k)} <X size={14} /></button>)}
        <button aria-pressed={scope === 'mine'} onClick={() => set('scope', scope === 'mine' ? '' : 'mine')}>Мои трассы</button>
        <button aria-pressed={scope === 'saved'} onClick={() => set('scope', scope === 'saved' ? '' : 'saved')}>Сохранённые</button>
        <button aria-pressed={params.get('status') === 'В работе'} onClick={() => set('status', params.get('status') === 'В работе' ? '' : 'В работе')}>В работе</button>
      </div>
      {search && !query && !!recent.length && <section>
        <div className="bc-row"><h2>Недавние запросы</h2><button onClick={() => updateBook(b => ({ ...b, recent: [] }))}>Очистить</button></div>
        <div className="bc-wrap">{recent.map(q => <button className="bc-chip" key={q} onClick={() => set('q', q)}><History size={15} />{q}</button>)}</div>
      </section>}
      {!active ? (
        <Empty icon={<Search />} title="Трасс не найдено">
          <p>Попробуй другое название или измени фильтры.</p>
          <button onClick={reset}>Сбросить поиск и фильтры</button>
          <button onClick={() => show('add')}>Добавить трассу</button>
        </Empty>
      ) : list ? (
        <section>
          <div className="bc-row bc-section">
            <h2 aria-live="polite">{count(walls.length)}</h2>
            {!search && <button className="bc-chip" onClick={() => set('list', '')}><Layers size={17} />Карточки</button>}
          </div>
          <RouteList walls={walls} onOpen={remember} />
        </section>
      ) : (
        <>
          <div className="bc-wall">
            <WallPhoto key={active.id} wall={active} record={entries(active)[0]} />
            <span className="bc-count"><Mountain size={16} />{count(walls.length)}</span>
            <button className="bc-round" aria-label="Выбрать трассу" onClick={() => show('pick')}><Layers size={19} /></button>
            <div className="bc-wall-label">
              <Link className="bc-grow" state={origin} to={routePath(active.id)}>
                <strong>{active.name}</strong>
                <small>{active.grade} · {active.gym} · {active.photo ? 'Демо' : status(entries(active))}</small>
              </Link>
              <Save id={'wall:' + active.id} />
              <Link className="bc-open" to={routePath(active.id)} state={origin} aria-label="Открыть трассу"><ArrowUpRight /></Link>
            </div>
          </div>
          <div className="bc-row">
            <h2>{others.length ? 'Другие трассы' : 'В каталоге'}</h2>
            <button className="bc-chip" onClick={() => set('list', '1')}><List size={17} />Списком</button>
          </div>
          {!!others.length && <div className="bc-rail bc-tiles">
            {others.map(w => {
              const cover = photoOf(w, entries(w))
              return (
                <Link className="bc-tile" key={w.id} to={routePath(w.id)} state={origin}>
                  {cover && <img src={cover} alt="" />}
                  <span>{w.grade}</span><span>{status(entries(w))}</span>
                  <div><strong>{w.name}</strong><small>{w.gym} · {w.terrain}{w.photo ? ' · Демо' : ''}</small></div>
                  <ArrowUpRight />
                </Link>
              )
            })}
          </div>}
        </>
      )}
      {!!attempts.length && <section>
        <div className="bc-row bc-section">
          <h2>Попытки</h2>
          <select aria-label="Категория пролаза" value={activeGrade} onChange={e => setGrade(e.target.value)}>
            <option value="">Все категории</option>
            {[...new Set(attempts.map(a => a.gradeLabel).filter(Boolean))].map(g => <option key={g}>{g}</option>)}
          </select>
        </div>
        {attempts.filter(a => !activeGrade || a.gradeLabel === activeGrade).map(a => <AttemptRow a={a} key={a.id} />)}
      </section>}
      {panel === 'filters' && <FilterPanel params={params} close={() => show('')} apply={draft => {
        const next = new URLSearchParams(params)
        for (const k of keys) {
          const v = draft.get(k)
          if (v) next.set(k, v)
          else next.delete(k)
        }
        change(next, { replace: true, state })
        show('')
      }} />}
      {panel === 'add' && <WallForm place={place} close={id => {
        show('')
        if (id) change({ selected: id, place: '' }, { replace: true, state })
      }} />}
      {panel === 'pick' && <RoutePicker value={active?.id} walls={walls} close={() => show('')} choose={id => {
        show('')
        if (walls.some(w => w.id === id)) set('selected', id)
        else change({ selected: id, place: '' }, { replace: true, state })
      }} />}
    </main>
  )
}
