import { useEffect, useRef, useState } from 'react'
import { Smartphone, X } from 'lucide-react'
import { usePreviousStep } from '../../app/SwipeBack'
import { watchStillness } from './phoneMotion'
import './recordingCamera.css'

function cameraError(reason?: unknown) {
  if (!window.isSecureContext) return 'Для доступа к камере откройте приложение по HTTPS.'
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    return 'Этот браузер не поддерживает запись видео в приложении.'
  }
  if (reason instanceof DOMException && reason.name === 'NotAllowedError') {
    return 'Разрешите доступ к камере в настройках сайта и попробуйте снова.'
  }
  return 'Не удалось включить запись. Проверьте, не занята ли камера.'
}

function RecordingTime() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const timer = window.setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 250)
    return () => clearInterval(timer)
  }, [])
  return <time>{String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</time>
}

export function RecordingCamera({ motionAccess, close, useNative, onRecorded }: {
  motionAccess: Promise<boolean>
  close: () => void
  useNative: () => void
  onRecorded: (file: File) => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const [still, setStill] = useState(false)
  const [phase, setPhase] = useState<'opening' | 'ready' | 'recording' | 'finishing'>('opening')
  const [error, setError] = useState('')
  const locked = !still && (phase === 'opening' || phase === 'ready')

  useEffect(() => {
    if (error) return
    let cancelled = false
    let stream: MediaStream | undefined
    let stopWatching: (() => void) | undefined
    const preview = video.current!
    async function open() {
      const granted = await motionAccess
      if (cancelled) return
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setError(cameraError())
        return
      }
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      })
      if (cancelled) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      stream.getVideoTracks()[0].onended = () => {
        if (!recorder.current) setError(cameraError())
      }
      preview.srcObject = stream
      await preview.play()
      if (cancelled) return
      stopWatching = watchStillness(preview, granted, setStill)
      setPhase('ready')
    }
    void open().catch(reason => { if (!cancelled) setError(cameraError(reason)) })
    return () => {
      cancelled = true
      stopWatching?.()
      const active = recorder.current
      if (active) {
        active.onstop = active.onerror = active.ondataavailable = null
        if (active.state !== 'inactive') active.stop()
        recorder.current = null
      }
      preview.srcObject = null
      stream?.getTracks().forEach(track => track.stop())
    }
  }, [motionAccess, error])

  function start() {
    const stream = video.current?.srcObject
    if (!still || phase !== 'ready' || !(stream instanceof MediaStream) || recorder.current) return
    try {
      const active = new MediaRecorder(stream)
      recorder.current = active
      const chunks: Blob[] = []
      active.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      active.onerror = () => {
        active.onstop = null
        setError(cameraError())
      }
      active.onstop = () => {
        if (!chunks.length) return setError(cameraError())
        const type = (chunks[0].type || active.mimeType).split(';')[0]
        const extension = type === 'video/mp4' ? 'mp4' : 'webm'
        onRecorded(new File(chunks, 'climb.' + extension, { type }))
      }
      active.start()
      setPhase('recording')
    } catch (reason) {
      setError(cameraError(reason))
    }
  }

  function stop() {
    if (recorder.current?.state !== 'recording') return
    setPhase('finishing')
    recorder.current.stop()
  }

  usePreviousStep(true, () => {
    if (error) close()
    else if (phase === 'recording') stop()
    else if (phase !== 'finishing') close()
  })

  return (
    <section className="recording-camera" aria-label="Запись видео">
      <video ref={video} muted playsInline />
      {(error || (phase !== 'recording' && phase !== 'finishing')) && (
        <button type="button" className="camera-close" aria-label="Закрыть камеру" onClick={close}>
          <X size={26} />
        </button>
      )}
      {error ? (
        <div className="camera-error">
          <p role="alert">{error}</p>
          <button type="button" className="btn btn-orange" onClick={() => {
            setStill(false)
            setPhase('opening')
            setError('')
          }}>Попробовать снова</button>
          <button type="button" className="btn btn-orange" onClick={useNative}>Открыть системную камеру</button>
        </div>
      ) : (
        <>
          {!still && phase !== 'finishing' && (
            <div className={locked ? 'camera-lock' : 'camera-warning'} role="status">
              <div className="camera-motion-hint">
                <Smartphone size={locked ? 36 : 21} aria-hidden="true" />
                Установите телефон неподвижно
                {phase === 'opening' && <small>Открываем камеру…</small>}
              </div>
            </div>
          )}
          {phase === 'recording' && <RecordingTime />}
          <button type="button" className="camera-shutter" disabled={locked || phase === 'finishing'}
            aria-label={phase === 'recording' ? 'Остановить запись' : 'Начать запись'}
            onClick={phase === 'recording' ? stop : start} />
        </>
      )}
    </section>
  )
}
