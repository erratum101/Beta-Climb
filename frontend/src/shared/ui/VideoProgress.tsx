import { useEffect, useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { prefersReducedMotion } from './motion'
import { VideoEdgeGlow } from './VideoEdgeGlow'
import './videoProgress.css'

interface VideoProgressProps {
  title: string
  description: string
  progress: number
  steps: readonly string[]
  completed: number
  note?: string
  onComplete?: () => void
  overlay?: boolean
}

/** Shared full-screen feedback for the local check, upload and server analysis. */
export function VideoProgress({ title, description, progress, steps, completed, note, onComplete, overlay }: VideoProgressProps) {
  const titleId = useId()
  const percent = Math.min(100, Math.max(0, Math.round(progress)))
  const targetCompleted = Math.min(steps.length, Math.max(0, completed))
  const [arc, setArc] = useState(0)
  const arcRef = useRef(0)
  const [sequence, setSequence] = useState({ done: 0, visible: 1 })
  const onCompleteRef = useRef(onComplete)
  const notifiedRef = useRef(false)

  // One value drives both the arc and the number. They cannot drift out of sync.
  useEffect(() => {
    const from = arcRef.current
    if (prefersReducedMotion() || from === percent) {
      arcRef.current = percent
      setArc(percent)
      return
    }
    const started = performance.now()
    let frame = 0
    const update = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - started) / 340))
      const eased = 1 - (1 - t) ** 3
      const value = t === 1 ? percent : from + (percent - from) * eased
      arcRef.current = value
      setArc(value)
      if (t < 1) frame = requestAnimationFrame(update)
    }
    frame = requestAnimationFrame(update)
    return () => cancelAnimationFrame(frame)
  }, [percent])

  // Even if processing reports multiple completed stages at once, reveal them
  // in order: first the checkmark, then the newly active stage.
  useEffect(() => {
    if (prefersReducedMotion() || targetCompleted < sequence.done) {
      const visible = Math.min(steps.length, targetCompleted + 1)
      if (sequence.done !== targetCompleted || sequence.visible !== visible) {
        setSequence({ done: targetCompleted, visible })
      }
      return
    }
    if (sequence.visible <= sequence.done && sequence.visible < steps.length) {
      const timer = window.setTimeout(() => setSequence(s => ({ ...s, visible: s.visible + 1 })), 260)
      return () => window.clearTimeout(timer)
    }
    if (sequence.done < targetCompleted) {
      const timer = window.setTimeout(() => setSequence(s => ({ ...s, done: s.done + 1 })), 300)
      return () => window.clearTimeout(timer)
    }
  }, [targetCompleted, sequence, steps.length])

  useEffect(() => { onCompleteRef.current = onComplete }, [onComplete])
  useEffect(() => {
    if (percent !== 100 || targetCompleted !== steps.length) {
      notifiedRef.current = false
      return
    }
    if (arc !== 100 || sequence.done !== steps.length || notifiedRef.current || !onCompleteRef.current) return
    const timer = window.setTimeout(() => {
      notifiedRef.current = true
      onCompleteRef.current?.()
    }, prefersReducedMotion() ? 0 : 340)
    return () => window.clearTimeout(timer)
  }, [percent, targetCompleted, steps.length, arc, sequence.done])

  return (
    <section className={`video-progress${overlay ? ' video-progress--overlay' : ''}`} aria-labelledby={titleId}>
      <VideoEdgeGlow />
      <div className="video-progress__content">
        <div className="video-progress__main">
          <div className="video-progress__ring" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <svg viewBox="0 0 124 124" aria-hidden="true" fill="none">
              <circle cx="62" cy="62" r="54" className="video-progress__track" strokeWidth="9" />
              <circle cx="62" cy="62" r="54" stroke="var(--bc-orange, #fd7115)" strokeWidth="9" strokeLinecap="round"
                transform="rotate(-90 62 62)" pathLength="100" strokeDasharray="100 100" strokeDashoffset={100 - arc} opacity={arc > 0 ? 1 : 0} />
            </svg>
            <span className="video-progress__value">{arc === 100 ? 100 : Math.floor(arc)}<small>%</small></span>
          </div>
          <div className="video-progress__heading">
            <h1 id={titleId}>{title}</h1>
            <p>{description}</p>
          </div>
          <ol className="video-progress__steps" aria-label="Этапы">
            {steps.map((step, index) => {
              const state = index >= sequence.visible ? 'pending' : index < sequence.done ? 'done' : 'active'
              return <li key={step} className={`video-progress__step is-${state}`} aria-current={state === 'active' ? 'step' : undefined} aria-hidden={state === 'pending' || undefined}>
                <span className="video-progress__mark" aria-hidden="true">
                  {state === 'done' && <Check size={14} strokeWidth={3} />}
                </span>
                <span>{step}{state === 'done' && <span className="visually-hidden"> — выполнено</span>}</span>
              </li>
            })}
          </ol>
        </div>
        {note && <p className="video-progress__note" role="status">{note}</p>}
      </div>
    </section>
  )
}
