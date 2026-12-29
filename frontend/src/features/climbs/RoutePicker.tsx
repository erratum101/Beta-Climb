import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, CirclePlus, Globe, MapPin, Mountain, Search, Star, X } from 'lucide-react'
import { plural } from '../../entities/attempt'
import { createId } from '../../shared/createId'
import { Empty, Save, Sheet, useOrigin } from '../community/Kit'
import { photoOf, routePath, status, toggle, updateBook, useBook, type Wall } from '../community/model'

export function matches(text: string, query: string) {
  const clean = (s: string) => s.toLowerCase().replaceAll('ё', 'е')
  return clean(query).trim().split(/\s+/).every(word => clean(text).includes(word))
}

export function matchWall(w: Wall, query: string) {
  return matches([w.name, w.gym, w.grade, w.color, w.terrain, w.angle, w.discipline].join(' '), query)
}

export function SearchField({ query, change, label, submit }: {
  query: string
  change: (value: string) => void
  label: string
  submit?: () => void
}) {
  return (
    <form className="bc-query" role="search" onSubmit={e => {
      e.preventDefault()
      submit?.()
      e.currentTarget.querySelector('input')?.blur()
    }}>
      <Search size={20} />
      <input type="search" aria-label={label} placeholder={label} maxLength={80}
        value={query} onChange={e => change(e.target.value)} />
      {query && <button type="button" aria-label="Очистить поиск" onClick={e => {
        change('')
        e.currentTarget.form?.querySelector('input')?.focus()
      }}><X size={18} /></button>}
    </form>
  )
}

export function PlaceButton({ value, choose }: { value: string; choose: (place: string) => void }) {
  const [open, show] = useState(false)
  return (
    <>
      <button type="button" className="bc-filter bc-gym" onClick={() => show(true)}>
        <MapPin size={16} /><span>{value || 'Все места'}</span><ChevronDown size={16} />
      </button>
      {open && <PlacePicker value={value} close={() => show(false)} choose={place => {
        choose(place)
        show(false)
      }} />}
    </>
  )
}

function PlacePicker({ value, close, choose }: { value: string; close: () => void; choose: (place: string) => void }) {
  const { catalog, flags, entries } = useBook()
  const [query, change] = useState('')
  const favorite = (name: string) => flags.includes('gym:' + name)
  const places = [...new Set(catalog.map(w => w.gym))]
    .filter(name => matches(name, query))
    .sort((a, b) => Number(favorite(b)) - Number(favorite(a)) || a.localeCompare(b, 'ru'))
  return (
    <Sheet title="Выбор места" close={close}>
      <SearchField query={query} change={change} label="Скалодром или район" />
      <div className="bc-rows">
        <button className="bc-choice" aria-pressed={!value} onClick={() => choose('')}>
          <span className="bc-thumb"><Globe size={21} /></span>
          <strong className="bc-grow">Все места</strong>
          {!value && <Check size={20} />}
        </button>
        {places.map(name => {
          const walls = catalog.filter(w => w.gym === name)
          const src = walls.map(w => photoOf(w, entries(w))).find(Boolean)
          return (
            <div className="bc-row" key={name}>
              <button className="bc-choice" aria-pressed={name === value} onClick={() => choose(name)}>
                <span className="bc-thumb">{src ? <img alt="" src={src} /> : <MapPin />}</span>
                <span className="bc-grow">
                  <strong>{name}</strong>
                  <small>{plural(walls.length, 'трасса', 'трассы', 'трасс')}</small>
                </span>
                {name === value && <Check size={20} />}
              </button>
              <button className="bc-star" aria-label={favorite(name) ? 'Открепить ' + name : 'Закрепить ' + name}
                aria-pressed={favorite(name)} onClick={() => toggle('gym:' + name)}>
                <Star size={20} fill={favorite(name) ? 'currentColor' : 'none'} />
              </button>
            </div>
          )
        })}
      </div>
      {!places.length && <Empty icon={<MapPin />} title="Место не найдено">
        <button onClick={() => change('')}>Показать все места</button>
      </Empty>}
      <small>Звёздочка закрепляет место в начале списка. Чтобы добавить своё место, укажи его в новой трассе.</small>
    </Sheet>
  )
}

export function WallForm({ initial, place = '', close }: { initial?: Wall; place?: string; close: (id?: string, grade?: string) => void }) {
  const { catalog } = useBook()
  return (
    <Sheet title={initial ? 'Редактировать трассу' : 'Новая трасса'} close={() => close()}>
      <form className="bc-fields" onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const id = initial?.id ?? createId()
        const value = (key: string) => String(data.get(key)).trim()
        const gym = value('gym')
        const wall: Wall = {
          ...initial, id, name: value('name'),
          gym: catalog.find(w => w.gym.toLowerCase() === gym.toLowerCase())?.gym || gym,
          grade: value('grade'), discipline: value('discipline'), terrain: value('terrain'),
          angle: value('angle') + '°', color: value('color'),
        }
        if (updateBook(b => ({
          ...b, walls: initial ? b.walls.map(w => w.id === id ? wall : w) : [wall, ...b.walls],
        }))) close(id, wall.grade)
      }}>
        <label>Название
          <input name="name" defaultValue={initial?.name} placeholder="Как называется трасса?" required maxLength={50} pattern=".*\S.*" />
        </label>
        <label>Место
          <input name="gym" list="bc-places" defaultValue={initial?.gym ?? place} placeholder="Выбери или впиши новое место" required maxLength={50} pattern=".*\S.*" />
          <datalist id="bc-places">
            {[...new Set(catalog.map(w => w.gym))].map(name => <option value={name} key={name} />)}
          </datalist>
        </label>
        <div className="bc-field-pair">
          <label>Категория
            <input name="grade" placeholder="6B+" defaultValue={initial?.grade} required maxLength={50} pattern=".*\S.*" />
          </label>
          <label>Цвет зацепов
            <input name="color" placeholder="Синий" defaultValue={initial?.color} required maxLength={50} pattern=".*\S.*" />
          </label>
        </div>
        <label>Дисциплина
          <select name="discipline" defaultValue={initial?.discipline}>
            <option>Боулдеринг</option><option>Трудность</option><option>Скорость</option>
          </select>
        </label>
        <div className="bc-field-pair">
          <label>Тип стены
            <select name="terrain" defaultValue={initial?.terrain}>
              <option>Вертикаль</option><option>Нависание</option><option>Плита</option>
            </select>
          </label>
          <label>Угол в градусах
            <input type="number" required name="angle" min="-90" max="90" defaultValue={initial?.angle.replace('°', '') ?? '0'} />
          </label>
        </div>
        <button className="bc-action">Сохранить на устройстве</button>
      </form>
    </Sheet>
  )
}

export function RouteList({ walls, selected, pick, onOpen }: {
  walls: Wall[]
  selected?: string
  pick?: (id: string) => void
  onOpen?: () => void
}) {
  const { entries } = useBook()
  const origin = useOrigin()
  return (
    <div className="bc-rows">
      {walls.map(w => {
        const records = entries(w)
        const src = photoOf(w, records)
        const content = (
          <>
            <span className="bc-thumb">{src ? <img src={src} alt="" /> : <Mountain />}</span>
            <span className="bc-grow">
              <strong>{w.name}</strong>
              <small>{w.gym} · {records.length ? status(records) : w.terrain}{w.photo ? ' · Демо' : ''}</small>
            </span>
            <b className="bc-grade">{w.grade}</b>
          </>
        )
        return pick ? (
          <button key={w.id} className="bc-choice" onClick={() => pick(w.id)} aria-pressed={selected === w.id}>
            {content}
            {selected === w.id && <Check size={19} />}
          </button>
        ) : (
          <div className="bc-row" key={w.id}>
            <Link className="bc-choice" to={routePath(w.id)} state={origin} onClick={onOpen}>{content}</Link>
            <Save id={'wall:' + w.id} />
          </div>
        )
      })}
    </div>
  )
}

export function RoutePicker({ value, choose, close, optional, walls }: {
  value: string
  choose: (id: string, grade?: string) => void
  close: () => void
  optional?: boolean
  walls?: Wall[]
}) {
  const { catalog, flags } = useBook()
  const [query, change] = useState('')
  const [place, setPlace] = useState('')
  const [adding, add] = useState(false)
  const [saved, onlySaved] = useState(false)
  const results = (walls ?? catalog).filter(w => (!place || w.gym === place) && matchWall(w, query)
    && (!saved || flags.includes('save:wall:' + w.id)))
  return (
    <Sheet title="Выбор трассы" close={close}>
      <SearchField label="Название, место или категория" query={query} change={change} />
      <div className="bc-row">
        {!walls && <PlaceButton value={place} choose={setPlace} />}
        <button className="bc-chip" aria-pressed={saved} onClick={() => onlySaved(!saved)}>Сохранённые</button>
      </div>
      {!!results.length ? <RouteList walls={results} selected={value} pick={choose} /> :
        <Empty icon={<Search />} title="Трасс не найдено">
          <button onClick={() => { onlySaved(false); setPlace(''); change('') }}>Сбросить фильтры</button>
        </Empty>}
      {optional && <button className="bc-muted" onClick={() => choose('')}>Без трассы</button>}
      <button className="bc-action" onClick={() => add(true)}><CirclePlus size={19} />Новая трасса</button>
      {adding && <WallForm place={place} close={(id, grade) => {
        add(false)
        if (id) choose(id, grade)
      }} />}
    </Sheet>
  )
}

export function RouteField({ value, choose }: { value: string; choose: (id: string, grade?: string) => void }) {
  const { catalog } = useBook()
  const [open, show] = useState(false)
  const current = catalog.find(w => w.id === value)
  return (
    <>
      <button type="button" className="bc-route-field" onClick={() => show(true)}>
        <Mountain size={19} />
        <span>{current ? current.name + ' · ' + current.grade : 'Выбрать трассу'}</span>
        <ChevronDown size={17} />
      </button>
      {open && <RoutePicker optional value={value} close={() => show(false)}
        choose={(id, grade) => { choose(id, grade ?? catalog.find(w => w.id === id)?.grade); show(false) }} />}
    </>
  )
}
