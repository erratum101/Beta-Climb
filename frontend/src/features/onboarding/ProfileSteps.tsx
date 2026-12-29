import { usePreviousStep } from '../../app/SwipeBack'
import { useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Camera, Check } from 'lucide-react'
import { DISCIPLINE_OPTIONS, EXPERIENCE_OPTIONS, GRADE_OPTIONS } from '../../entities/profile'
import type { AthleteProfile } from '../../shared/api'
import { cropAvatar, storeAvatar } from '../../shared/avatar'
import { IconFemale, IconMale } from '../../shared/ui/icons'
import { ActionWithError } from '../../shared/ui/ActionWithError'
import { GenderField } from '../../shared/ui/Fields'
import { useSplashEnter } from '../../pages/SplashPage'
import './profileSteps.css'

const metrics = [
  { key: 'heightCm', label: 'Рост', unit: 'см', min: 120, max: 250, start: 170 },
  { key: 'weightKg', label: 'Вес', unit: 'кг', min: 35, max: 200, start: 65 },
  { key: 'ageYears', label: 'Возраст', unit: 'лет', min: 4, max: 101, start: 25 },
] as const
const titles = ['Какой у тебя рост?', 'Сколько ты весишь?', 'Сколько тебе лет?', 'Давно лазаешь?', 'Какие трассы любишь?', 'Твоя сложность?', 'Укажи пол']

function RollingDigits({ from, to, places, progress }: {
  from: number; to: number; places: number; progress: number
}) {
  const current = String(from).padStart(places, ' ')
  const next = String(to).padStart(places, ' ')
  const eased = progress * progress * (3 - 2 * progress)
  return Array.from(current, (digit, i) => {
    const moving = digit !== next[i] && progress > 0
    return <span key={i} className="height-digit">
      {moving ? <span className="height-digit-strip" style={{ transform: `translateY(${-eased * 100}%)` }}>
        <span>{digit}</span><span>{next[i]}</span>
      </span> : digit}
    </span>
  })
}

function InputDigits({ position, age }: { position: number; age: boolean }) {
  const [shown, setShown] = useState(position)
  const current = useRef(position)
  const target = useRef(position)
  const animation = useRef(0)
  useLayoutEffect(() => () => cancelAnimationFrame(animation.current), [])
  useLayoutEffect(() => {
    target.current = position
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = position
      setShown(position)
      return
    }
    let previous = performance.now()
    if (animation.current) return
    function tick(now: number) {
      const elapsed = Math.max(0, now - previous)
      previous = now
      current.current += (target.current - current.current) * (1 - Math.exp(-elapsed / 38))
      if (Math.abs(target.current - current.current) < 0.008) current.current = target.current
      setShown(current.current)
      animation.current = current.current === target.current ? 0 : requestAnimationFrame(tick)
    }
    if (current.current !== position) animation.current = requestAnimationFrame(tick)
  }, [position])
  const lower = Math.floor(shown)
  const progress = shown - lower
  const places = String(Math.ceil(shown)).length
  const leadingSpace = places - String(lower).length
  return <span aria-hidden="true" className="input-digits" style={age ? { fontVariationSettings: `"AGES" ${shown}` } : undefined}>
    <span style={{ transform: `translateX(calc(${-leadingSpace * (1 - progress) / 2} * (1ch + var(--digit-spacing, 0em))))` }}>
      <RollingDigits from={lower} to={lower + 1} places={places} progress={progress}/>
    </span>
  </span>
}

function Ruler({ metric, value, change }: {
  metric: { key: string; label: string; min: number; max: number; start: number; unit: string }; value: number; change: (n: number) => void
}) {
  const present = useIsPresent()
  const { min, max, label, unit } = metric
  const vertical = metric.key === 'heightCm'
  const drag = useRef<{ id: number; coord: number; time: number; speed: number; pos: number } | null>(null)
  const [offset, setOffset] = useState(0)
  const frame = useRef(0)
  const scaleRef = useRef<HTMLDivElement>(null)
  function pulse() {
    if (localStorage.getItem('beta-climb.vibrate') === 'off') return
    if (navigator.vibrate?.(25)) return
    // Older versions of mobile Safari give native switches tactile feedback.
    const input = document.createElement('input')
    if (!('switch' in input)) return
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    input.tabIndex = -1
    const trigger = document.createElement('label')
    trigger.hidden = true
    trigger.append(input)
    scaleRef.current?.append(trigger)
    trigger.click()
    trigger.remove()
  }
  useLayoutEffect(() => {
    if (present) setOffset(0)
    return () => {
      cancelAnimationFrame(frame.current)
      drag.current = null
    }
  }, [present])
  const limit = (n: number) => Math.min(max, Math.max(min, n))
  function advance(from: number, to: number) {
    const prev = Math.round(from)
    const next = Math.round(limit(to))
    setOffset(limit(to) - next)
    if (prev === next) return
    const crossed = next > prev ? Math.floor(next/10) !== Math.floor(prev/10) : Math.ceil(next/10) !== Math.ceil(prev/10)
    if (crossed) pulse()
    change(next)
  }
  function coast(pos: number, speed: number) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setOffset(0)
      return
    }
    const start = pos
    const target = Math.round(limit(pos + speed * 190))
    const startTime = performance.now()
    const duration = Math.min(1150, 170 + Math.log1p(Math.abs(target - start)) * 220)
    function tick(now: number) {
      const t = Math.min(1, Math.max(0, (now - startTime) / duration))
      const next = target + (start - target) * (1 - t) ** 3
      advance(pos, next)
      pos = next
      if (t < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }
  const set = (n: number) => {
    cancelAnimationFrame(frame.current)
    advance(value, limit(Math.round(n)))
  }
  const invalid = value < min || value > max
  const position = invalid ? metric.start : value
  const visual = position + offset
  const fraction = (limit(visual) - min) / (max - min)
  const weight = metric.key === 'weightKg'
  const age = metric.key === 'ageYears'
  const lower = Math.floor(visual)
  const upper = Math.min(max, lower + 1)
  const progress = visual - lower
  const years = value % 100 >= 11 && value % 100 <= 14 ? 'лет' : ['лет','год','года','года','года'][value % 10] ?? 'лет'
  const readout = <div className="metric-readout">
      {vertical ? <div className="height-value">
        <strong style={{ fontSize: (0.74 + fraction * 0.53) + 'em' }} data-reading={unit === 'дюйм' ? Math.floor(value / 12) + '′' + value % 12 + '″' : value} aria-label={value + ' ' + unit}>
          <span className="height-digits" aria-hidden="true">
            {unit === 'дюйм' ? <>
              <RollingDigits from={Math.floor(lower / 12)} to={Math.floor(upper / 12)} places={1} progress={progress}/>
              <small>′</small>
              <RollingDigits from={lower % 12} to={upper % 12} places={2} progress={progress}/>
              <small>″</small>
            </> : <RollingDigits from={lower} to={upper} places={3} progress={progress}/>}
          </span>
        </strong>
        <span>{unit === 'дюйм' ? 'футы и дюймы' : unit}</span>
      </div> : <label>
        <span className="metric-number" style={age
          ? { fontVariationSettings: `"AGES" ${visual}` }
          : { fontWeight: Math.round(100 + 800 * fraction) }}>
          {!invalid && <InputDigits position={visual} age={age}/>}
          <input aria-label={label} aria-invalid={invalid} inputMode="numeric" maxLength={3} value={value || ''}
          onFocus={e => { cancelAnimationFrame(frame.current); setOffset(0); e.currentTarget.select() }}
          onChange={e => change(Number(e.target.value.replace(/\D/g,'')))}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}/>
        </span>
        <span>{unit === 'лет' ? years : unit}</span>
      </label>}
    </div>
  return <div inert={!present} className={vertical ? 'metric height-metric' : weight ? 'metric weight-metric' : 'metric age-metric'}>
    {!age && readout}
    <div ref={scaleRef} className="metric-scale" role="slider" aria-label={label} aria-valuenow={position} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      aria-valuetext={position + ' ' + unit} aria-orientation={vertical ? 'vertical' : 'horizontal'}
      onKeyDown={e => {
        const next = new Map([['ArrowLeft',value-1],['ArrowDown',value-1],['ArrowRight',value+1],['ArrowUp',value+1],['Home',min],['End',max]]).get(e.key)
        if (next != null) { e.preventDefault(); set(next) }
      }}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return
        cancelAnimationFrame(frame.current)
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { id: e.pointerId, coord: vertical ? e.clientY : -e.clientX, time: e.timeStamp, pos: visual, speed: 0 }
      }}
      onLostPointerCapture={() => { if (drag.current) setOffset(0); drag.current = null }}
      onPointerUp={e => {
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        drag.current = null
        coast(d.pos, e.timeStamp - d.time < 80 ? d.speed : 0)
      }}
      onPointerMove={e => {
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        const coord = vertical ? e.clientY : -e.clientX
        const delta = (coord - d.coord) / 10
        const next = limit(d.pos + delta)
        advance(d.pos, next)
        const dt = Math.max(8, e.timeStamp - d.time)
        const sample = Math.max(-0.2, Math.min(0.2, delta / dt))
        d.speed += (sample - d.speed) * (1 - Math.exp(-dt / 24))
        d.coord = coord
        d.pos = next
        d.time = e.timeStamp
      }}>
      {Array.from({ length: 61 }, (_,i) => {
        const n = position + i - 30
        return n < min || n > max ? null : <i key={n} className={n%10 === 0 ? 'major' : n%5 === 0 ? 'mid' : ''}
          style={vertical ? {top: 'calc(50% + '+(visual-n)*10+'px)'} : {left: 'calc(50% + '+(n-visual)*10+'px)'}}>{n%10 === 0 && <span>{n}</span>}</i>
      })}
    </div>
    {age && readout}
    {invalid && <p>Введи число от {min} до {max}</p>}
  </div>
}

type Answers = Omit<AthleteProfile, 'consentAccepted'>
const emptyAnswers: Answers = {
  nickname: '',
  heightCm: null, weightKg: null, ageYears: null, experience: null, disciplines: [], maxGrade: null, gender: 'male',
}

function restoreDraft(key: string) {
  try {
    const draft = JSON.parse(localStorage.getItem(key) || 'null')
    if (Number.isInteger(draft?.step) && draft.step >= 0 && draft.step < titles.length && Array.isArray(draft.data?.disciplines)) {
      const genderChosen = draft.genderChosen ?? Boolean(draft.data.gender)
      const nickname = draft.genderChosen == null && draft.data.nickname === 'Скалолаз' ? '' : draft.data.nickname ?? ''
      return { genderChosen, avatar: typeof draft.avatar === 'string' ? draft.avatar : null, step: Number(draft.step), imperial: draft.imperial === true, data: { ...emptyAnswers, ...draft.data, nickname, gender: draft.data.gender ?? 'male' } as Answers }
    }
  } catch { /* Start with an empty form if the draft cannot be read. */ }
  return { genderChosen: false, avatar: null, step: 0, imperial: false, data: emptyAnswers }
}

export function ProfileSteps({ draftKey, onSubmit }: { draftKey: string; onSubmit: (profile: AthleteProfile) => Promise<void> }) {
  const navigate = useNavigate()
  const enter = useSplashEnter()
  const reduced = useReducedMotion()
  const key = 'beta-climb.profile-draft.v1:' + draftKey
  const [initial] = useState(() => restoreDraft(key))
  const [step, setStep] = useState(initial.step)
  const [imperial, setImperial] = useState(initial.imperial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  usePreviousStep(step > 0 && !saving, () => { setError(''); setStep(step - 1) })
  const [genderChosen, setGenderChosen] = useState(initial.genderChosen)
  const [avatar, setAvatar] = useState(initial.avatar)
  const [processingAvatar, setProcessingAvatar] = useState(false)
  const [data, setData] = useState(initial.data)
  useLayoutEffect(() => {
    try { localStorage.setItem(key, JSON.stringify({ step, imperial, data, avatar, genderChosen })) } catch { /* private mode */ }
  }, [key, step, imperial, data, avatar, genderChosen])
  const title = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    title.current?.focus({preventScroll:true})
    title.current?.closest('.profile-scroll')?.scrollTo(0,0)
  }, [step])
  const metric = metrics[step]
  const factor = imperial && step === 0 ? 2.54 : imperial && step === 1 ? 0.45359237 : 1
  const toDisplay = (n: number) => Math.round(n / factor)
  const scale = metric && { ...metric, min: toDisplay(metric.min), max: toDisplay(metric.max), start: toDisplay(metric.start),
    unit: imperial && step === 0 ? 'дюйм' : imperial && step === 1 ? 'фунт.' : metric.unit }
  const last = step === titles.length-1
  const reading = metric ? data[metric.key] ?? metric.start : 0
  const valid = metric && scale ? toDisplay(reading) >= scale.min && toDisplay(reading) <= scale.max
    : [data.experience, data.disciplines.length, data.maxGrade, data.gender && data.nickname.trim() && !processingAvatar][step-3]
  function update(patch: Partial<typeof data>) {
    setData(prev => ({ ...prev, ...patch }))
  }
  async function next() {
    if (!valid || saving) return
    if (metric) update({ [metric.key]: Math.min(metric.max, Math.max(metric.min, reading)) })
    if (!last) { setStep(step+1); return }
    setSaving(true)
    setError('')
    try {
      await onSubmit({ ...data, heightCm: Math.round(data.heightCm!), weightKg: Math.round(data.weightKg!), nickname: data.nickname.trim(), consentAccepted: true })
      storeAvatar(avatar)
      localStorage.removeItem(key)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить профиль')
    } finally { setSaving(false) }
  }
  return <div className={'screen profile-steps'+(enter ? ' is-splash-enter' : '')}>
    <div className="profile-scroll">
    <header>
      <button aria-label="Назад" disabled={saving} onClick={() => {
        setError('')
        if (step) setStep(step-1)
        else navigate('/login',{replace:true})
      }}><ArrowLeft size={20}/></button>
      <progress aria-label="Заполнение профиля" value={step+1} max={titles.length}/>
      <span>{step+1} / {titles.length}</span>
    </header>
    <section key={metric ? 'measurements' : step} className={metric ? 'measurements' : undefined}>
      <h1 key={step} ref={title} tabIndex={-1}>{last ? 'Заполните профиль' : titles[step]}</h1>
      {step < 2 && <div className="unit-switch" role="group" aria-label="Система измерения">
        <button aria-pressed={!imperial} onClick={() => setImperial(false)}>Метрическая</button>
        <button aria-pressed={imperial} onClick={() => setImperial(true)}>Имперская</button>
      </div>}
      {metric && scale && <AnimatePresence mode="popLayout">
        <motion.div key={scale.unit} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.16, ease: 'easeInOut' }}>
          <Ruler metric={scale} value={toDisplay(reading)} change={n => update({[metric.key]: n * factor})}/>
        </motion.div>
      </AnimatePresence>}
      {step === 3 && EXPERIENCE_OPTIONS.map(({value,label}) =>
        <button key={value} aria-pressed={data.experience === value} onClick={() => update({experience:value})}>{label}<Check/></button>)}
      {step === 4 && <>
        <p>Можно выбрать несколько</p>
        {DISCIPLINE_OPTIONS.map(({value,label}) => {
          const selected = data.disciplines.includes(value)
          return <button key={value} aria-pressed={selected} onClick={() => update({disciplines:selected ? data.disciplines.filter(d => d !== value) : [...data.disciplines,value]})}>{label}<Check/></button>
        })}
      </>}
      {step === 5 && GRADE_OPTIONS.map(({value,label}) =>
        <button key={value} aria-pressed={data.maxGrade === value} onClick={() => update({maxGrade:value})}>{label}<Check/></button>)}
      {last && <>
        <label className="onboarding-avatar">
          <span className="avatar-portrait">
            {avatar ? <img src={avatar} alt="Предпросмотр аватара"/> : genderChosen && (
              data.gender === 'female' ? <IconFemale size={174}/> : <IconMale size={174}/>
            )}
          </span>
          <span className="avatar-camera" aria-hidden="true"><Camera size={25.5}/></span>
          <input type="file" aria-label={avatar ? 'Изменить аватар' : 'Выбрать аватар'} accept="image/*" disabled={saving || processingAvatar}
            onChange={async event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              setProcessingAvatar(true)
              setError('')
              try { setAvatar(await cropAvatar(file)) }
              catch { setError('Не удалось открыть изображение. Выбери другое фото.') }
              finally { setProcessingAvatar(false) }
            }}/>
        </label>
        <input className="login-pop-input" aria-label="Ник" value={data.nickname}
          placeholder="Твой ник" required autoComplete="nickname" maxLength={24}
          onChange={event => update({ nickname: event.target.value })}/>
        <GenderField value={data.gender} onChange={gender => { setGenderChosen(true); update({gender}) }}/>
      </>}
    </section>
    </div>
    <footer>
      {last && <p>Нажимая «Согласиться и продолжить», я даю согласие на обработку персональных данных.</p>}
      <ActionWithError error={error}>
        <button disabled={!valid || saving} onClick={next}>
          {saving ? 'Сохраняем…' : last ? 'Согласиться и продолжить' : 'Далее'}<ArrowRight size={20}/>
        </button>
      </ActionWithError>
    </footer>
  </div>
}
