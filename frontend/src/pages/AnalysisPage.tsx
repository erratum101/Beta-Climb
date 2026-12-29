import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { RouteField } from '../features/climbs/RoutePicker'
import { linkAttempt, useBook } from '../features/community/model'
import { BackLink, useOrigin } from '../features/community/Kit'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { syncDocumentChrome } from '../app/session'
import { StepBack, StepForward, Columns2, Play, Pause } from 'lucide-react'
import { AttemptStage, videoTime } from '../features/analysis/AttemptStage'
import { routeHolds } from '../features/analysis/routeOverlay'
import { climbApi, type AnalysisMoment, type Attempt } from '../shared/api'
import '../features/analysis/review.css'

const STRIP_FRAMES = 8

function FlowHint({ text, open, onToggle }: { text: string; open: boolean; onToggle: () => void }) {
  const textId = useId()
  const copyRef = useRef<HTMLParagraphElement>(null)
  const [shown, setShown] = useState(text)
  const [leaving, setLeaving] = useState<string | null>(null)
  const [bodyHeight, setBodyHeight] = useState(0)
  const [scrollable, setScrollable] = useState(false)

  if (text !== shown) {
    setLeaving(open ? shown : null)
    setShown(text)
  }

  useLayoutEffect(() => {
    const copy = copyRef.current
    if (!copy) return
    const measure = () => {
      const stage = copy.closest('.flow-stage')
      const limit = stage && stage.clientHeight > 0 ? stage.clientHeight * 0.46 : 280
      const cap = Math.max(0, Math.min(228, limit - 52))
      const next = Math.min(copy.offsetHeight, cap)
      setBodyHeight((current) => (current === next ? current : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(copy)
    const stage = copy.closest('.flow-stage')
    if (stage) observer.observe(stage)
    return () => observer.disconnect()
  }, [shown])

  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => setLeaving(null), 320)
    return () => window.clearTimeout(timer)
  }, [leaving, shown])

  useEffect(() => {
    if (!open) {
      setScrollable(false)
      return
    }
    setScrollable(false)
    const timer = window.setTimeout(() => setScrollable(true), 540)
    return () => window.clearTimeout(timer)
  }, [open, bodyHeight])

  return (
    <div className={open ? 'flow-hint is-open' : 'flow-hint'}>
      <div className="flow-hint-sheet">
        <div
          className={scrollable ? 'flow-hint-body is-scroll' : 'flow-hint-body'}
          style={{ height: open ? bodyHeight : 0 }}
        >
          {leaving ? (
            <p className="flow-advice is-leaving" key={`leave-${leaving}`}>
              {leaving}
            </p>
          ) : null}
          <p className="flow-advice" id={textId} ref={copyRef} key={shown}>
            {shown}
          </p>
        </div>
        <button
          type="button"
          className="flow-hint-toggle"
          aria-expanded={open}
          aria-controls={textId}
          onClick={onToggle}
        >
          <span>Следующая попытка</span>
          <svg
            className="flow-hint-chevron"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            aria-hidden="true"
          >
            <path d="M6 14l6-6 6 6" />
          </svg>
        </button>
      </div>
    </div>
  )
}

function waitForPaint(video: HTMLVideoElement) {
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 400)
    const finish = () => {
      window.clearTimeout(timer)
      resolve()
    }
    if (typeof video.requestVideoFrameCallback === 'function') {
      video.requestVideoFrameCallback(() => finish())
      return
    }
    requestAnimationFrame(() => requestAnimationFrame(finish))
  })
}

function seekVideo(video: HTMLVideoElement, time: number) {
  const target = Math.max(0, time)
  if (Math.abs(video.currentTime - target) < 0.02 && video.readyState >= 2) return waitForPaint(video)
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(finish, 1200)
    function finish() {
      window.clearTimeout(timer)
      video.removeEventListener('seeked', finish)
      void waitForPaint(video).then(resolve)
    }
    video.addEventListener('seeked', finish)
    try {
      video.currentTime = target
    } catch {
      finish()
    }
  })
}

function paintedTime(at: number, origin: number, end: number) {
  const limit = Math.max(origin, end - 0.001)
  const time = Math.min(Math.max(origin, at), limit)
  // The opening timestamp often stays blank until the decoder paints the next frame.
  if (time <= origin + 0.001) return Math.min(origin + 1 / 30, limit)
  return time
}

function knownDuration(video: HTMLVideoElement) {
  const span = video.duration
  if (Number.isFinite(span) && span > 0 && span < 1e6) return span
  return 0
}

async function kickDecode(video: HTMLVideoElement) {
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  let settle = false
  const playback = video.play()
  playback
    .then(() => {
      if (settle) video.pause()
    })
    .catch(() => undefined)
  try {
    await Promise.race([
      playback,
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 1500)
      }),
    ])
    await waitForPaint(video)
  } catch {
    /* a muted autoplay can still be blocked; seeking may decode the frame */
  }
  settle = true
  video.pause()
}

function frameBlob(video: HTMLVideoElement): Promise<string | 'blocked' | null> {
  if (video.videoWidth < 2 || video.videoHeight < 2) return Promise.resolve(null)
  const canvas = document.createElement('canvas')
  canvas.width = 240
  canvas.height = Math.max(1, Math.round((240 * video.videoHeight) / video.videoWidth))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return Promise.resolve(null)
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    context.getImageData(0, 0, 1, 1)
  } catch {
    return Promise.resolve('blocked')
  }
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), 'image/jpeg', 0.72),
  )
}

function releaseUrls(urls: string[]) {
  new Set(urls).forEach((url) => URL.revokeObjectURL(url))
}

async function shootStrip(video: HTMLVideoElement, origin: number, span: number, live: () => boolean) {
  const end = origin + span
  const frames: string[] = []
  const fail = (blocked = false) => {
    releaseUrls(frames)
    return blocked ? ('blocked' as const) : []
  }
  for (let index = 0; index < STRIP_FRAMES; index += 1) {
    if (!live()) return fail()
    const local = span * (index / Math.max(1, STRIP_FRAMES - 1))
    const at = origin + Math.min(local, Math.max(0, span - 0.05))
    await seekVideo(video, paintedTime(at, origin, end))
    if (!live()) return fail()
    let frame = await frameBlob(video)
    if (frame === null) {
      await seekVideo(video, paintedTime(at, origin, end))
      if (!live()) return fail()
      frame = await frameBlob(video)
    }
    if (frame === 'blocked') return fail(true)
    if (!frame) continue
    frames.push(frame)
  }
  if (!live() || frames.length === 0) return fail()
  return Array.from({ length: STRIP_FRAMES }, (_, index) => frames[Math.min(index, frames.length - 1)])
}

export function AnalysisPage() {
  const { id } = useParams()
  return id ? <AnalysisDetail key={id} id={id} /> : <Navigate to="/climbs" replace />
}

function AnalysisDetail({ id }: { id: string }) {
  const [attempt, setAttempt] = useState<Attempt | null>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setError('')
    void climbApi
      .getAttempt(id)
      .then((data) => {
        if (active) setAttempt(data)
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Не удалось загрузить разбор.')
      })
    return () => {
      active = false
    }
  }, [id, retry])
  if (error)
    return (
      <div className="screen screen-center">
        <BackLink fallback="/history" />
        <p role="alert">{error}</p>
        <button className="btn btn-light" onClick={() => setRetry((value) => value + 1)}>
          Попробовать снова
        </button>
      </div>
    )
  if (attempt === undefined)
    return (
      <div className="screen screen-center review-loading" role="status">
        <span className="review-loading-dot" aria-hidden="true" />
        Загружаем разбор…
      </div>
    )
  if (attempt === null) return <Navigate to="/climbs" replace />
  if (attempt.status !== 'ready' && attempt.status !== 'limited')
    return <Navigate to={`/attempt/${id}/processing`} replace />
  return <Analysis attempt={attempt} />
}

function Analysis({ attempt }: { attempt: Attempt }) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const returnToReview = useOrigin()
  const { links } = useBook()
  const leave = () => navigate(state?.from || '/climbs', { state: state?.parent })
  const moments = [...attempt.moments].slice(0, 3).sort((a, b) => a.startSec - b.startSec)
  const opening = moments.find((m) => m.primary) || moments[0]
  const [selectedId, setSelectedId] = useState(opening?.id)
  const selected = moments.find((moment) => moment.id === selectedId)
  const [time, setTime] = useState(opening?.timeSec ?? 0)
  const [frames, setFrames] = useState<string[]>([])
  const [still, setStill] = useState('')
  const [presented, setPresented] = useState(false)
  const [reviewReady, setReviewReady] = useState(false)
  const [liftCover, setLiftCover] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [showRoute, setShowRoute] = useState(false)
  const [mediaReady, setMediaReady] = useState(false)
  const [hintOpen, setHintOpen] = useState(false)
  const route = routeHolds(attempt)
  const canShowRoute = route.holds.length > 0
  const videoRef = useRef<HTMLVideoElement>(null)
  const seekTarget = useRef(opening?.timeSec ?? 0)
  const episodeEnd = useRef<number | null>(null)
  const routeTime = useRef(0)
  const frameUrls = useRef<string[]>([])
  const stillUrl = useRef('')
  const prepareGen = useRef(0)
  const preparing = useRef(false)
  const reviewReadyRef = useRef(false)
  const hintTimer = useRef(0)
  const duration =
    attempt.durationSec && attempt.durationSec > 0
      ? attempt.durationSec
      : Math.max(1, ...moments.map((moment) => moment.endSec))
  const [filmSpan, setFilmSpan] = useState(duration)

  const origin = attempt.trimStartSec ?? 0

  function seek(seconds: number) {
    const absolute = Math.max(0, origin + seconds)
    seekTarget.current = seconds
    const player = videoRef.current
    if (player && player.readyState >= 1) {
      player.currentTime = Number.isFinite(player.duration) ? Math.min(player.duration, absolute) : absolute
    }
    setTime(seconds)
  }

  function toggleHint() {
    window.clearTimeout(hintTimer.current)
    setHintOpen((value) => !value)
  }

  function openMoment(moment: AnalysisMoment) {
    setShowRoute(false)
    setSelectedId(moment.id)
    episodeEnd.current = moment.endSec
    seek(moment.timeSec)
    const player = videoRef.current
    if (player) {
      player.muted = false
      void player.play().catch(() => {
        episodeEnd.current = null
      })
    }
  }

  function playbackTime(seconds: number) {
    setTime(seconds)
    if (episodeEnd.current !== null || videoRef.current?.paused) return
    const next = moments.find((m) => seconds >= m.startSec && seconds < m.endSec)
    if (next) setSelectedId(next.id)
  }

  function scrub(seconds: number) {
    episodeEnd.current = null
    setShowRoute(false)
    seek(seconds)
    const next = moments.find((m) => seconds >= m.startSec && seconds < m.endSec)
    if (next) setSelectedId(next.id)
  }

  function toggleRoute() {
    const player = videoRef.current
    if (!player || player.readyState < 1 || !canShowRoute) return
    episodeEnd.current = null
    player.pause()
    if (showRoute) {
      seek(routeTime.current)
      setShowRoute(false)
      return
    }
    routeTime.current = time
    seek(0)
    setShowRoute(true)
  }

  function stepMoment(direction: -1 | 1) {
    if (!moments.length) return
    const index = Math.max(
      0,
      moments.findIndex((moment) => moment.id === selected?.id),
    )
    openMoment(moments[(index + direction + moments.length) % moments.length])
  }

  const advice = selected?.action || attempt.primaryAction || selected?.title
  const limitations = attempt.status === 'limited' ? (attempt.limitations ?? []) : []

  useEffect(() => {
    const root = document.documentElement
    root.dataset.clearStatusBar = '1'
    syncDocumentChrome()
    return () => {
      delete root.dataset.clearStatusBar
      syncDocumentChrome()
    }
  }, [])

  useEffect(() => {
    if (!reviewReady) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    hintTimer.current = window.setTimeout(() => setHintOpen(true), reduce ? 0 : 640)
    return () => window.clearTimeout(hintTimer.current)
  }, [reviewReady])

  function clipSpan(video: HTMLVideoElement) {
    if (attempt.trimEndSec != null && attempt.trimEndSec > origin) return attempt.trimEndSec - origin
    if (attempt.durationSec && attempt.durationSec > 0) return attempt.durationSec
    const full = knownDuration(video)
    if (full > origin + 0.05) return full - origin
    return duration > 0 ? duration : 0
  }

  function rememberStill(url: string) {
    if (stillUrl.current && stillUrl.current !== url) URL.revokeObjectURL(stillUrl.current)
    stillUrl.current = url
    setStill(url)
  }

  function rememberFrames(urls: string[]) {
    const previous = frameUrls.current
    frameUrls.current = urls
    setFrames(urls)
    previous.forEach((url) => {
      if (!urls.includes(url)) URL.revokeObjectURL(url)
    })
  }

  async function prepareReview(video: HTMLVideoElement) {
    if (reviewReadyRef.current || preparing.current) return
    preparing.current = true
    const gen = ++prepareGen.current
    const live = () => gen === prepareGen.current && video.isConnected
    setLiftCover(false)
    setLoadError('')
    try {
      await kickDecode(video)
      if (!live()) return
      let span = clipSpan(video)
      if (span <= 0) {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(finish, 1200)
          function finish() {
            window.clearTimeout(timer)
            video.removeEventListener('durationchange', finish)
            resolve()
          }
          video.addEventListener('durationchange', finish)
        })
        span = clipSpan(video)
      }
      if (!live()) return
      if (span <= 0) {
        setLoadError('Не удалось прочитать видео.')
        return
      }
      const end = origin + span
      await seekVideo(video, paintedTime(origin, origin, end))
      if (!live()) return
      const poster = await frameBlob(video)
      if (typeof poster === 'string' && live()) rememberStill(poster)
      let shot = await shootStrip(video, origin, span, live)
      if (!live()) {
        if (Array.isArray(shot)) releaseUrls(shot)
        return
      }
      if (shot === 'blocked' || shot.length === 0) {
        // iOS skips frames while an opaque loader covers the preview.
        setLiftCover(true)
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        if (!live()) return
        await kickDecode(video)
        if (!live()) return
        shot = await shootStrip(video, origin, span, live)
        if (live()) setLiftCover(false)
      }
      if (!live()) {
        if (Array.isArray(shot)) releaseUrls(shot)
        return
      }
      if (!Array.isArray(shot) || shot.length < STRIP_FRAMES) {
        if (Array.isArray(shot)) releaseUrls(shot)
        video.pause()
        setLoadError('Не удалось прочитать видео.')
        return
      }
      video.pause()
      const openLocal = opening ? Math.min(Math.max(0, opening.timeSec), Math.max(0, span - 0.05)) : 0
      await seekVideo(video, paintedTime(origin + openLocal, origin, end))
      if (!live()) {
        releaseUrls(shot)
        return
      }
      if (!video.paused) video.pause()
      if (opening) {
        setSelectedId(opening.id)
        episodeEnd.current = opening.endSec
      }
      seekTarget.current = openLocal
      setTime(openLocal)
      setFilmSpan(span)
      rememberFrames(shot)
      setPresented(video.videoWidth >= 2 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA)
      reviewReadyRef.current = true
      setReviewReady(true)
      if (opening) {
        video.muted = false
        void video.play().catch(() => undefined)
      }
    } catch {
      if (live()) setLoadError('Не удалось прочитать видео.')
    } finally {
      if (gen === prepareGen.current) preparing.current = false
    }
  }

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const fail = () => {
      if (reviewReadyRef.current) return
      prepareGen.current += 1
      preparing.current = false
      setLiftCover(false)
      setLoadError('Не удалось прочитать видео.')
    }
    if (video.error) fail()
    video.addEventListener('error', fail)
    return () => video.removeEventListener('error', fail)
  }, [])

  useEffect(
    () => () => {
      prepareGen.current += 1
      releaseUrls(frameUrls.current)
      frameUrls.current = []
      if (stillUrl.current) URL.revokeObjectURL(stillUrl.current)
    },
    [],
  )

  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const update = () => setPlaying(!video.paused)
    video.addEventListener('play', update)
    video.addEventListener('pause', update)
    return () => {
      video.removeEventListener('play', update)
      video.removeEventListener('pause', update)
    }
  }, [])
  const [speed, setSpeed] = useState(1)
  const frameStep = useRef(1 / 30)
  useEffect(() => {
    const video = videoRef.current
    if (!video || !reviewReady || !video.requestVideoFrameCallback) return
    let previous: VideoFrameCallbackMetadata | undefined
    const sample: VideoFrameRequestCallback = (_, frame) => {
      if (previous) {
        const delta = (frame.mediaTime - previous.mediaTime) / (frame.presentedFrames - previous.presentedFrames)
        if (delta > 0.005 && delta < 0.1) frameStep.current = delta
      }
      previous = frame
      handle = video.requestVideoFrameCallback(sample)
    }
    let handle = video.requestVideoFrameCallback(sample)
    return () => video.cancelVideoFrameCallback(handle)
  }, [reviewReady])
  function stepFrame(direction: number) {
    const player = videoRef.current
    if (!player) return
    player.pause()
    scrub(Math.max(0, Math.min(filmSpan, player.currentTime - origin + direction * frameStep.current)))
  }
  const markLeft = selected && filmSpan > 0 ? (selected.startSec / filmSpan) * 100 : 0
  const markWidth =
    selected && filmSpan > 0 ? Math.max(1.5, ((selected.endSec - selected.startSec) / filmSpan) * 100) : 0

  return (
    <main className="flow-analysis flow-edit">
      <div className="flow-stage">
        {canShowRoute && (
          <button
            type="button"
            className="flow-close flow-route-toggle"
            disabled={!mediaReady}
            aria-pressed={showRoute}
            aria-label={showRoute ? 'Скрыть трассу' : 'Показать трассу'}
            title={showRoute ? 'Скрыть трассу' : 'Показать трассу'}
            onClick={toggleRoute}
          >
            <span className="flow-route-mark" aria-hidden="true" />
          </button>
        )}
        {reviewReady ? (
          <button type="button" className="flow-close" aria-label="Закрыть" onClick={leave}>
            <svg
              width="34"
              height="34"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        ) : null}
        <AttemptStage
          attempt={attempt}
          videoRef={videoRef}
          episodeEnd={episodeEnd}
          time={time}
          fit="contain"
          showRoute={showRoute}
          muted
          playbackEnabled={reviewReady}
          still={presented ? '' : still}
          onTime={(seconds) => {
            if (reviewReadyRef.current) playbackTime(seconds)
          }}
          onResume={() => setShowRoute(false)}
          onScrub={scrub}
          onMediaReady={(ready) => {
            setMediaReady(ready)
            if (!ready) {
              setShowRoute(false)
              return
            }
            const video = videoRef.current
            if (video) void prepareReview(video)
          }}
        >
          {null}
        </AttemptStage>
        {(advice || limitations.length === 0) && (
          <FlowHint
            text={advice || 'На этой записи не удалось выделить совет.'}
            open={hintOpen}
            onToggle={toggleHint}
          />
        )}
      </div>
      {limitations.length > 0 && (
        <section className="flow-limitations" aria-labelledby="analysis-limitations">
          <h2 id="analysis-limitations">Ограничения разбора</h2>
          <ul>
            {limitations.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="bc-playback">
        <button aria-label="На кадр назад" onClick={() => stepFrame(-1)}>
          <StepBack />
        </button>
        <button aria-label={playing ? 'Пауза' : 'Воспроизвести'} onClick={() => videoRef.current?.click()}>
          {playing ? <Pause /> : <Play />}
        </button>
        <span>{videoTime(time)}</span>
        <button aria-label="На кадр вперёд" onClick={() => stepFrame(1)}>
          <StepForward />
        </button>
        <select
          value={speed}
          aria-label="Скорость"
          onChange={(e) => {
            const next = Number(e.target.value)
            setSpeed(next)
            if (videoRef.current) videoRef.current.playbackRate = next
          }}
        >
          {[0.25, 0.5, 1, 1.5, 2].map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </select>
        <button onClick={() => navigate('/compare/' + attempt.id, { state: returnToReview })}>
          <Columns2 size={17} /> Сравнить
        </button>
      </div>
      <div className="bc-timeline">
        <RouteField value={links[attempt.id] || ''} choose={id => linkAttempt(attempt.id, id)} />
        <div>
          {Array.from({ length: 60 }, (_, i) => (
            <i
              key={i}
              data-hot={moments.some(
                (m) => m.startSec <= ((i + 1) * filmSpan) / 60 && m.endSec >= (i * filmSpan) / 60,
              )}
            />
          ))}
        </div>
        {moments.map((m, i) => (
          <button key={m.id} aria-pressed={selectedId === m.id} onClick={() => openMoment(m)}>
            {i + 1} · {videoTime(m.timeSec)}
          </button>
        ))}
      </div>
      <div className="flow-trimbar">
        <button
          type="button"
          className="flow-round"
          aria-label="Предыдущий совет"
          disabled={!reviewReady || !moments.length}
          onClick={() => stepMoment(-1)}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            aria-hidden="true"
          >
            <path d="M14 6l-6 6 6 6" />
          </svg>
        </button>
        <div className="flow-film">
          <div className="flow-film-frames" aria-hidden="true">
            {frames.length > 0
              ? frames.map((src, index) => <img key={`${src}-${index}`} src={src} alt="" />)
              : Array.from({ length: STRIP_FRAMES }, (_, index) => <span key={index} />)}
          </div>
          {selected && filmSpan > 0 ? (
            <div className="flow-film-window" style={{ left: `${markLeft}%`, width: `${markWidth}%` }} />
          ) : null}
          {filmSpan > 0
            ? moments.map((moment, index) => {
                const at = Math.min(100, Math.max(0, (moment.timeSec / filmSpan) * 100))
                const on = moment.id === selected?.id
                return (
                  <button
                    key={moment.id}
                    type="button"
                    className={on ? 'flow-film-mark is-on' : 'flow-film-mark'}
                    style={{ left: `clamp(14px, ${at}%, calc(100% - 14px))` }}
                    aria-label={`${index + 1}. ${moment.action || moment.title}`}
                    aria-current={on ? 'true' : undefined}
                    disabled={!reviewReady}
                    onClick={() => openMoment(moment)}
                  >
                    {index + 1}
                  </button>
                )
              })
            : null}
          <div
            className="flow-film-playhead"
            style={{ left: `${filmSpan > 0 ? Math.min(100, (time / filmSpan) * 100) : 0}%` }}
          />
          <input
            type="range"
            min={0}
            max={filmSpan}
            step={0.1}
            value={Math.min(time, filmSpan)}
            disabled={!reviewReady}
            aria-label="Позиция видео"
            onChange={(event) => scrub(event.currentTarget.valueAsNumber)}
          />
        </div>
        <button
          type="button"
          className="flow-round"
          aria-label="Следующий совет"
          disabled={!reviewReady || !moments.length}
          onClick={() => stepMoment(1)}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            aria-hidden="true"
          >
            <path d="M10 6l6 6-6 6" />
          </svg>
        </button>
      </div>
      {reviewReady ? null : (
        <div
          className={liftCover ? 'flow-edit-cover is-clear' : 'flow-edit-cover'}
          role="status"
          aria-live="polite"
        >
          <button type="button" className="flow-close" aria-label="Закрыть" onClick={leave}>
            <svg
              width="34"
              height="34"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          {loadError ? (
            <p role="alert">{loadError}</p>
          ) : (
            <span className="flow-edit-spinner" aria-label="Загружаем кадры" />
          )}
          {loadError ? (
            <button
              type="button"
              className="btn btn-light"
              onClick={() => {
                const video = videoRef.current
                if (video) void prepareReview(video)
              }}
            >
              Попробовать снова
            </button>
          ) : null}
        </div>
      )}
    </main>
  )
}
