import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Eraser, Pencil, Undo2, X } from 'lucide-react'
import { plural } from '../../entities/attempt'
import type { ConfirmedRoute, ReviewHold } from '../../shared/api/types'
import { usePreviousStep } from '../../app/SwipeBack'
import { RouteField } from '../climbs/RoutePicker'
import { useBook } from '../community/model'
import { VideoProgress } from '../../shared/ui/VideoProgress'
import type { WallPreview } from './wallPreview'
import './routeReview.css'

const colors: Record<string, string> = {
  red: 'Красные', orange: 'Оранжевые', yellow: 'Жёлтые', green: 'Зелёные', cyan: 'Бирюзовые',
  blue: 'Синие', purple: 'Фиолетовые', pink: 'Розовые', white: 'Белые', black: 'Чёрные', gray: 'Серые',
}

const maskColors: Record<string, string> = {
  red: '#ff3749', orange: '#ff851b', yellow: '#ffdf30', green: '#46eb73', cyan: '#22e6ed',
  blue: '#418aff', purple: '#bc70ff', pink: '#ff55bc', white: '#fff', black: '#15151b', gray: '#bec3cb',
}

function maskPoints({ bbox: [left, top, right, bottom], polygon }: ReviewHold) {
  return polygon.map(([x, y]) =>
    (x - left) * 100 / (right - left) + ',' + (y - top) * 100 / (bottom - top),
  ).join(' ')
}

export function RouteReview({ preview, recognizing, editNow, initialWall, busy, uploadProgress, uploadComplete, onUploadPresented, error, close, confirm }: {
  preview: WallPreview
  recognizing: boolean
  editNow: () => void
  initialWall: string
  busy: boolean
  uploadProgress: number
  uploadComplete: boolean
  onUploadPresented: () => void
  error: string
  close: () => void
  confirm: (route: ConfirmedRoute, wallId: string) => void
}) {
  const { catalog } = useBook()
  const initial = catalog.find(w => w.id === initialWall)
  const [wall, setWall] = useState(initial?.id ?? '')
  const [name, setName] = useState(initial?.name ?? '')
  const [grade, setGrade] = useState(initial?.grade ?? '')
  const holds = preview.holds
  const [manualSelection, setSelected] = useState<Set<string>>()
  const selected = manualSelection ?? new Set(preview.suggested)
  const [manualMode, setEditing] = useState<boolean>()
  const editing = manualMode ?? (!recognizing && !preview.suggested.length)
  const [history, setHistory] = useState<Set<string>[]>([])
  const [url, setUrl] = useState('')
  const photo = useRef<HTMLDivElement>(null)
  const ratio = preview.width / preview.height
  useLayoutEffect(() => {
    const image = photo.current
    if (!image?.parentElement) return
    const observer = new ResizeObserver(([{ contentRect }]) => {
      image.style.width = Math.min(contentRect.width, contentRect.height * ratio) + 'px'
    })
    observer.observe(image.parentElement)
    return () => observer.disconnect()
  }, [ratio, busy])

  function changeSelection(next: Set<string>) {
    setHistory(previous => [...previous, selected])
    setSelected(next)
  }

  function undo() {
    const previous = history.at(-1)
    if (!previous) return
    setSelected(previous)
    setHistory(history.slice(0, -1))
  }

  useEffect(() => {
    const src = URL.createObjectURL(preview.image)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [preview.image])
  function choose(id: string) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    changeSelection(next)
  }
  const colorOptions = [...new Set(holds.map(h => h.color))].filter(c => colors[c])
  const title = recognizing ? 'Ищем трассу' : editing ? 'Правка трассы' : 'Проверь трассу'
  function previous() {
    if (editing && manualMode) setEditing(false)
    else close()
  }
  usePreviousStep(!busy, previous)
  useEffect(() => {
    if (busy) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) previous()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, previous])

  if (busy) return <VideoProgress
    title={uploadComplete ? 'Трасса сохранена' : 'Сохраняем трассу'}
    description={uploadComplete ? 'Переходим к разбору' : uploadProgress === 100 ? 'Ждём ответа сервера.' : 'Отправляем твою попытку на разбор'}
    progress={uploadProgress}
    steps={['Видео подготовлено', 'Сохранение трассы', 'Подтверждение сервером']}
    completed={uploadComplete ? 3 : uploadProgress === 100 ? 2 : 1}
    note={uploadComplete ? undefined : 'Не закрывай приложение, пока трасса сохраняется.'}
    onComplete={onUploadPresented}
  />

  return (
    <section className="flow-edit route-review" aria-label={title}>
      <div className="flow-stage wall-photo-wrap">
        <div ref={photo} className="wall-review-photo" style={{ aspectRatio: ratio }}>
          {url && <img src={url} alt="Первый кадр выбранного фрагмента с разметкой зацепок" />}
          {holds.map((hold, i) => {
            const [left, top, right, bottom] = hold.bbox
            return <button disabled={!editing} key={hold.id} type="button" className="wall-marker"
              style={{ color: maskColors[hold.color] ?? '#ff9c49', left: left * 100 + '%', top: top * 100 + '%',
                width: (right - left) * 100 + '%', height: (bottom - top) * 100 + '%' }}
              aria-label={'Зацепка ' + (i + 1)} aria-pressed={selected.has(hold.id)} onClick={() => choose(hold.id)}>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polygon points={maskPoints(hold)} />
              </svg>
            </button>
          })}
        </div>
        {editing && !selected.size && <span className="clip-check">Выбери зацепки трассы</span>}
        {!editing && !recognizing && <button type="button" className="clip-check review-edit" onClick={() => setEditing(true)}>
          <Pencil size={16} />Исправить трассу
        </button>}
      </div>
      {recognizing ? <div className="review-progress">
        <p role="status"><span className="flow-edit-spinner" />Ищем первое касание…</p>
        <div className="flow-trimbar">
          <button type="button" className="flow-round" aria-label="К выбору интервала" onClick={previous}><X /></button>
          <button type="button" className="review-edit" onClick={editNow}>
            <Pencil size={16} />Выбрать зацепки вручную
          </button>
        </div>
      </div> : editing ? <div className="flow-trimbar wall-edit-tools">
        <button type="button" className="flow-round" aria-label="Назад" onClick={previous}><X /></button>
        <button type="button" aria-label="Отменить последнее действие" disabled={!history.length} onClick={undo}>
          <Undo2 size={22} />
        </button>
        <button type="button" aria-label="Стереть всё" disabled={!selected.size} onClick={() => changeSelection(new Set())}>
          <Eraser size={22} />
        </button>
        <button type="button" className="flow-round" aria-label="Подтвердить зацепки" disabled={!selected.size} onClick={() => setEditing(false)}>
          <Check />
        </button>
      </div> : <>
        <div className="bc-fields review-fields">
          <div className="review-details">
            <label>Название трассы<input value={name} onChange={e => { setName(e.target.value); setWall('') }}
              maxLength={50} placeholder="Моя трасса" /></label>
            <label>Грейд<input list="route-grades" value={grade} onChange={e => setGrade(e.target.value)}
              maxLength={50} placeholder="6B+" />
              <datalist id="route-grades">
                {[...new Set(catalog.map(w => w.grade).filter(Boolean))].map(g => <option key={g} value={g} />)}
              </datalist>
            </label>
          </div>
          <details className="review-options">
            <summary>Выбрать по цвету или из моих трасс</summary>
            <select aria-label="Выделить по цвету" value="" onChange={e => {
              changeSelection(new Set(holds.filter(h => h.color === e.target.value).map(h => h.id)))
            }}>
              <option value="" disabled>Выбрать цвет</option>
              {colorOptions.map(c => <option value={c} key={c}>{colors[c]}</option>)}
            </select>
            <RouteField value={wall} choose={id => {
              const w = catalog.find(item => item.id === id)
              setWall(id)
              setName(w?.name ?? '')
              setGrade(w?.grade ?? '')
            }} />
          </details>
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="flow-trimbar">
          <button type="button" className="flow-round" aria-label="К выбору интервала" onClick={previous}><X /></button>
          <div className="flow-time-tab" aria-live="polite">
            <span>Шаг 2 из 3</span>
            {plural(selected.size, 'зацепка', 'зацепки', 'зацепок')} из {holds.length}
          </div>
          <button type="button" className="flow-round" aria-label="Подтвердить и разобрать" disabled={!selected.size} onClick={() => confirm({
            name: name.trim() || 'Моя трасса', grade: grade.trim(), frameSec: 0,
            holds: holds.filter(h => selected.has(h.id)),
          }, wall)}><Check /></button>
        </div>
      </>}
    </section>
  )
}
