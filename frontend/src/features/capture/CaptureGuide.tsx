import { usePreviousStep } from '../../app/SwipeBack'
import { createId } from '../../shared/createId'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react'
import { updateBook } from '../community/model'
import { RouteReview } from './RouteReview'
import { RecordingCamera } from './RecordingCamera'
import { requestMotionAccess } from './phoneMotion'
import { VideoProgress } from '../../shared/ui/VideoProgress'
import { ActionWithError } from '../../shared/ui/ActionWithError'
import type { ConfirmedRoute } from '../../shared/api/types'
import type { VideoCheck, WallPreview } from './wallPreview'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { syncDocumentChrome, useSession } from '../../app/session'
import { attemptHref } from '../../entities/attempt'
import type { CreateAttemptInput } from '../../shared/api'
import { DraftUnavailable, prepareDraft, uploadSizeLimit } from '../../shared/api/climbApi'
import { clearClipSession, saveClipSession, type ClipSession } from './clipSession'
import { SCREEN_HANDOFF_MS, prefersReducedMotion } from '../../shared/ui/motion'
import { RouteTransition } from '../../shared/ui/RouteTransition'
import { SvgIcon } from '../../shared/ui/SvgIcon'

const GUIDE_KEY = 'beta-climb.capture-guide'

function fileError(file: File) {
  if (!file.size) return 'Файл пуст. Выбери другое видео.'
  if (file.type && !file.type.startsWith('video/') && file.type !== 'application/octet-stream') return 'Выбери видео попытки.'
  return ''
}

export const CAPTURE_GUIDE_STEPS = [
  'Камера стоит неподвижно',
  'Один спортсмен в кадре',
  'Цвета трасс хорошо различимы',
  'Вся трасса в кадре',
  'Картинка четкая',
]

export type HomeGuideControls = {
  open: boolean
  step: number
  start: () => void
  back: () => void
  next: () => void
}


const STEPS = CAPTURE_GUIDE_STEPS

const GUIDE_MARKS = [
  { n: 1, x: 52.29, y: 89.68 },
  { n: 2, x: 55.13, y: 37.66 },
  { n: 3, x: 36.06, y: 56.19 },
  { n: 4, x: 68.07, y: 17.09 },
  { n: 5, x: 47.31, y: 18.07 },
]

export function captureGuideSeen(): boolean {
  try {
    return localStorage.getItem(GUIDE_KEY) === '1'
  } catch {
    return false
  }
}

export function markCaptureGuideSeen() {
  try {
    localStorage.setItem(GUIDE_KEY, '1')
  } catch {
    /* private mode */
  }
}

export function clearCaptureGuide() {
  try {
    localStorage.removeItem(GUIDE_KEY)
  } catch {
    /* private mode */
  }
}

export const VIDEO_FILE_ACCEPT = 'video/*,.mp4,.mov,.m4v,.qt,.webm,.mkv,.3gp,.3gpp,.3g2,.avi,.ts,.m2ts,.mts,.mpg,.mpeg,.ogv'

let stagedVideo: File | null = null

export function stageVideoForEdit(file: File): boolean {
  if (file.type && !file.type.startsWith('video/') && file.type !== 'application/octet-stream') return false
  stagedVideo = file
  return true
}

export function peekStagedVideo(): File | null {
  return stagedVideo
}

export function clearStagedVideo() {
  stagedVideo = null
}

export function useSourceHandoff(resume = false) {
  const [leaving, setLeaving] = useState(resume)
  const [source, setSource] = useState(resume)

  useEffect(() => {
    if (!leaving || source) return
    const wait = prefersReducedMotion() ? 0 : SCREEN_HANDOFF_MS
    const id = window.setTimeout(() => setSource(true), wait)
    return () => window.clearTimeout(id)
  }, [leaving, source])

  const openSource = useCallback(() => setLeaving(true), [])
  const reset = useCallback(() => {
    setLeaving(false)
    setSource(false)
  }, [])

  return { leaving, source, openSource, reset }
}

function openingTime(start: number, duration: number) {
  const span = Number.isFinite(duration) && duration > 0 ? duration : 0
  if (span <= 0) return Math.max(0, start)
  const end = Math.max(0, span - 0.001)
  const at = Math.min(Math.max(0, start), end)
  // Time 0 often stays blank until the decoder paints the next frame.
  if (at <= 0.001) return Math.min(1 / 30, end)
  return at
}

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const secs = whole % 60
  return [hours, minutes, secs].map((part) => String(part).padStart(2, '0')).join(':')
}

function knownDuration(video: HTMLVideoElement) {
  const duration = video.duration
  if (Number.isFinite(duration) && duration > 0 && duration < 1e6) return duration
  return 0
}

function waitForDuration(video: HTMLVideoElement, ms: number) {
  return new Promise<void>((resolve) => {
    if (knownDuration(video) > 0) {
      resolve()
      return
    }
    const timer = window.setTimeout(finish, ms)
    function finish() {
      window.clearTimeout(timer)
      video.removeEventListener('durationchange', finish)
      video.removeEventListener('loadeddata', finish)
      resolve()
    }
    video.addEventListener('durationchange', finish)
    video.addEventListener('loadeddata', finish)
  })
}

async function resolveDuration(video: HTMLVideoElement) {
  const ready = knownDuration(video)
  if (ready > 0) return ready
  await waitForDuration(video, 1200)
  const after = knownDuration(video)
  if (after > 0) return after
  // Mobile browsers report Infinity until the playhead is forced to the end.
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(finish, 1800)
    function finish() {
      window.clearTimeout(timer)
      video.removeEventListener('durationchange', finish)
      video.removeEventListener('timeupdate', finish)
      resolve()
    }
    video.addEventListener('durationchange', finish)
    video.addEventListener('timeupdate', finish)
    try {
      video.currentTime = 1e101
    } catch {
      finish()
    }
  })
  const forced = knownDuration(video)
  if (forced > 0) {
    try { video.currentTime = 0 } catch { /* position is restored by the caller */ }
    return forced
  }
  try {
    const seekable = video.seekable
    if (seekable.length > 0) {
      const end = seekable.end(seekable.length - 1)
      if (Number.isFinite(end) && end > 0.2 && end < 1e6) return end
    }
  } catch {
    /* seekable is unavailable before metadata */
  }
  return 0
}

const STRIP_FRAMES = 8

function stillUrl(video: HTMLVideoElement, width: number): Promise<string | null> {
  if (video.readyState < 2 || video.seeking || video.videoWidth < 2 || video.videoHeight < 2) return Promise.resolve(null)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth))
  const context = canvas.getContext('2d')
  if (!context) return Promise.resolve(null)
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
  } catch {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), 'image/jpeg', 0.72))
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

function seekVideo(video: HTMLVideoElement, time: number, fast = false) {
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
      if (fast && typeof video.fastSeek === 'function') video.fastSeek(target)
      else video.currentTime = target
    } catch {
      finish()
    }
  })
}


export function CaptureSource({ onBack, initialFile = null, animateExit = true, resume }: {
  onBack: () => void
  initialFile?: File | null
  animateExit?: boolean
  resume?: ClipSession | null
}) {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const { startAttempt } = useSession()
  const [params] = useSearchParams()
  const [review, setReview] = useState<WallPreview>()
  const [recognizing, setRecognizing] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const [camera, setCamera] = useState<Promise<boolean> | null>(null)
  const [entered, setEntered] = useState(false)
  const [closing, setClosing] = useState(false)
  const closingTimer = useRef(0)
  const galleryRef = useRef<HTMLInputElement>(null)
  const previewRef = useRef<HTMLVideoElement>(null)
  const [previewNode, setPreviewNode] = useState<HTMLVideoElement | null>(null)
  const bindPreview = useCallback((node: HTMLVideoElement | null) => {
    previewRef.current = node
    setPreviewNode(node)
  }, [])
  const filmRef = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<CreateAttemptInput | null>(() =>
    initialFile && !fileError(initialFile) ? { file: initialFile, idempotencyKey: createId() } :
      resume ? { draftId: resume.draftId, idempotencyKey: resume.idempotencyKey } : null,
  )
  const restoring = resume && selected?.draftId === resume.draftId ? resume : null
  const sampleSheet = useRef<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [strip, setStrip] = useState<string[]>([])
  const stripUrls = useRef<string[]>([])
  // iOS decodes frames only in the visible preview, so the film is shot from it while the user is idle.
  const stripRun = useRef<{ aborted: boolean } | null>(null)
  const [playhead, setPlayhead] = useState(0)
  const [clip, setClip] = useState({ start: 0, end: 0, duration: 0 })
  const [still, setStill] = useState('')
  const stillRef = useRef('')
  const [showOpeningFrame, setShowOpeningFrame] = useState(false)
  const clipRef = useRef(clip)
  clipRef.current = clip
  const dragRef = useRef<'start' | 'end' | 'play' | null>(null)
  const playheadRef = useRef(0)
  const seekTarget = useRef<number | null>(null)
  const seekFrame = useRef(0)
  const prepareGen = useRef(0)
  const editorReadyRef = useRef(false)
  const [editorReady, setEditorReady] = useState(false)
  const checkedVideo = useRef<VideoCheck | null>(null)
  const [samples, setSamples] = useState<string[]>([])
  const [checkedFrames, setCheckedFrames] = useState(0)
  const [checkComplete, setCheckComplete] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadComplete, setUploadComplete] = useState(false)
  const [error, setError] = useState(() => initialFile ? fileError(initialFile) : '')
  const inFlight = useRef(false)
  const draft = useRef<{ key: string; id: string } | null>(null)
  const draftExpiry = useRef(0)
  const [preparing, setPreparing] = useState(false)
  const [retry, setRetry] = useState(0)
  const progressPresentation = useRef<(() => void) | null>(null)
  const mounted = useRef(true)
  const [pickingAgain, setPickingAgain] = useState(false)
  usePreviousStep(!camera && (!selected || pickingAgain) && animateExit, onBack)
  usePreviousStep(!!selected && !review && !uploading && !pickingAgain, () => {
    previewRef.current?.pause()
    clearClipSession()
    setPickingAgain(true)
  })

  const persistClip = useCallback(() => {
    if (!selected || !editorReady || pickingAgain || uploading) return
    const prepared = draft.current
    const check = checkedVideo.current
    if (!prepared || !check || prepared.key !== selected.idempotencyKey) return
    const { start, end } = clipRef.current
    saveClipSession({
      draftId: prepared.id, idempotencyKey: prepared.key, expiresAt: draftExpiry.current,
      href: pathname + search, start, end, position: playheadRef.current, backgroundIndex: check.backgroundIndex,
    })
  }, [selected, editorReady, pickingAgain, uploading, pathname, search])

  useLayoutEffect(() => {
    persistClip()
    window.addEventListener('pagehide', persistClip)
    document.addEventListener('visibilitychange', persistClip)
    return () => {
      window.removeEventListener('pagehide', persistClip)
      document.removeEventListener('visibilitychange', persistClip)
    }
  }, [persistClip])

  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true))
    mounted.current = true
    return () => {
      mounted.current = false
      progressPresentation.current?.()
      cancelAnimationFrame(id)
      if (closingTimer.current) window.clearTimeout(closingTimer.current)
    }
  }, [])

  const finishProgressPresentation = useCallback(() => progressPresentation.current?.(), [])

  function waitForProgressPresentation() {
    if (prefersReducedMotion()) return Promise.resolve()
    progressPresentation.current?.()
    return new Promise<void>(resolve => {
      // Safety fallback if the progress view is no longer mounted.
      const timer = window.setTimeout(finish, 3000)
      function finish() {
        window.clearTimeout(timer)
        if (progressPresentation.current === finish) progressPresentation.current = null
        resolve()
      }
      progressPresentation.current = finish
    })
  }

  useEffect(() => {
    if (camera || (selected && !pickingAgain)) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) leaveSource()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [camera, selected, pickingAgain, onBack, animateExit])

  function leaveSource() {
    if (closingTimer.current) return
    if (selected) clearClipSession()
    if (!animateExit || prefersReducedMotion()) {
      onBack()
      return
    }
    setClosing(true)
    closingTimer.current = window.setTimeout(() => {
      closingTimer.current = 0
      onBack()
    }, SCREEN_HANDOFF_MS)
  }

  useEffect(() => {
    if (!selected) return
    const root = document.documentElement
    root.dataset.clearStatusBar = '1'
    syncDocumentChrome()
    return () => {
      delete root.dataset.clearStatusBar
      syncDocumentChrome()
    }
  }, [selected])

  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    let active = true
    const limitController = new AbortController()
    const timer = window.setTimeout(() => limitController.abort(), 6000)
    let url = ''
    setPreviewUrl('')
    setPreparing(false)
    // Older servers only enforce the default limit on the multipart request.
    const sizeLimit = selected.draftId ? Promise.resolve(-1) : uploadSizeLimit(limitController.signal).catch(() => 250 * 1024 ** 2)
    void sizeLimit.then(async limit => {
      clearTimeout(timer)
      if (!active) return
      if (limit >= 0 && selected.file && selected.file.size > limit) {
        setError('Файл больше ' + Number((limit / 1024 ** 2).toFixed(2)) + ' МБ. Выбери видео меньшего размера.')
        setSelected(null)
        return
      }
      const draftId = draft.current?.key === selected.idempotencyKey ? draft.current.id : selected.draftId
      const input = draftId ? { idempotencyKey: selected.idempotencyKey, draftId } : selected
      const { video, sheet, expiresAt } = await prepareDraft(input, controller.signal, id => {
        draft.current = { key: selected.idempotencyKey, id }
        setPreparing(true)
      })
      if (!active) return
      draftExpiry.current = expiresAt
      sampleSheet.current = sheet
      url = URL.createObjectURL(video)
      setPreviewUrl(url)
    }).catch(reason => {
      if (active && reason instanceof DraftUnavailable && selected.draftId) dismissEditor()
      if (active) setError(reason instanceof Error ? reason.message : 'Не удалось подготовить видео.')
    })
    return () => {
      active = false
      clearTimeout(timer)
      sampleSheet.current = null
      limitController.abort()
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [selected, retry])

  useEffect(() => () => {
    if (stillRef.current) URL.revokeObjectURL(stillRef.current)
    if (stripRun.current) stripRun.current.aborted = true
    new Set(stripUrls.current).forEach((url) => URL.revokeObjectURL(url))
  }, [])

  function markReady(next: boolean) {
    editorReadyRef.current = next
    setEditorReady(next)
  }

  function placePlayhead(time: number) {
    playheadRef.current = time
    setPlayhead(time)
  }

  function stopStrip() {
    const run = stripRun.current
    if (!run) return false
    run.aborted = true
    stripRun.current = null
    return true
  }

  function clearStrip() {
    stopStrip()
    new Set(stripUrls.current).forEach((url) => URL.revokeObjectURL(url))
    stripUrls.current = []
    setStrip([])
  }

  async function shootStrip(video: HTMLVideoElement, span: number) {
    stopStrip()
    const run = { aborted: false }
    stripRun.current = run
    const live = () => !run.aborted && mounted.current && video.isConnected && span > 0
    const frames: string[] = []
    for (let index = 0; index < STRIP_FRAMES && live(); index += 1) {
      const at = Math.min(span * (index / Math.max(1, STRIP_FRAMES - 1)), Math.max(0, span - 0.05))
      await seekVideo(video, openingTime(at, span))
      if (!live()) break
      const url = await stillUrl(video, 240)
      if (!url) continue
      if (!live()) {
        URL.revokeObjectURL(url)
        break
      }
      frames.push(url)
    }
    if (stripRun.current !== run || !live()) {
      frames.forEach((url) => URL.revokeObjectURL(url))
      if (stripRun.current === run) stripRun.current = null
      return
    }
    if (frames.length) {
      const filled = Array.from({ length: STRIP_FRAMES }, (_, index) => frames[Math.min(index, frames.length - 1)])
      new Set(stripUrls.current).forEach((url) => URL.revokeObjectURL(url))
      stripUrls.current = filled
      setStrip(filled)
    }
    // Restoring the preview is still a background seek, even if no thumbnails decoded.
    video.pause()
    await seekVideo(video, openingTime(playheadRef.current, span))
    if (stripRun.current === run) stripRun.current = null
  }

  function rememberStill(url: string) {
    if (stillRef.current && stillRef.current !== url) URL.revokeObjectURL(stillRef.current)
    stillRef.current = url
    setStill(url)
  }

  function selectVideo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) acceptVideo(file)
  }

  function acceptVideo(file: File) {
    setCamera(null)
    const problem = fileError(file)
    if (problem) {
      if (selected) dismissEditor()
      setError(problem)
      return
    }
    clearClipSession()
    setError('')
    prepareGen.current += 1
    finishProgressPresentation()
    inFlight.current = false
    clearStrip()
    setReview(undefined)
    placePlayhead(0)
    const reset = { start: 0, end: 0, duration: 0 }
    clipRef.current = reset
    setClip(reset)
    markReady(false)
    checkedVideo.current = null
    setSamples([])
    setCheckedFrames(0)
    setCheckComplete(false)
    setShowOpeningFrame(false)
    rememberStill('')
    setRecognizing(false)
    setPickingAgain(false)
    setSelected({ file, idempotencyKey: createId() })
  }

  function dismissEditor() {
    clearClipSession()
    prepareGen.current += 1
    finishProgressPresentation()
    inFlight.current = false
    clearStrip()
    setReview(undefined)
    setRecognizing(false)
    placePlayhead(0)
    const reset = { start: 0, end: 0, duration: 0 }
    clipRef.current = reset
    setClip(reset)
    markReady(false)
    checkedVideo.current = null
    setSamples([])
    setCheckedFrames(0)
    setCheckComplete(false)
    setShowOpeningFrame(false)
    rememberStill('')
    setSelected(null)
    setError('')
  }

  function seekPreview(seconds: number, bounds = clipRef.current) {
    const min = bounds.duration > 0 ? bounds.start : 0
    const max = bounds.duration > 0 ? bounds.end : seconds
    const next = Math.min(Math.max(min, seconds), max > 0 ? max : seconds)
    seekTarget.current = next
    placePlayhead(next)
    const video = previewRef.current
    if (!video) return
    if (dragRef.current) {
      if (seekFrame.current) return
      seekFrame.current = requestAnimationFrame(() => {
        seekFrame.current = 0
        const at = seekTarget.current
        const node = previewRef.current
        if (node && at != null) {
          try { node.currentTime = at } catch { /* seek lands on pointer up */ }
        }
      })
      return
    }
    try { video.currentTime = next } catch { /* metadata is still settling */ }
  }

  function timeFromX(clientX: number) {
    const film = filmRef.current
    const duration = clipRef.current.duration
    if (!film || duration <= 0 || film.getBoundingClientRect().width <= 0) return 0
    const rect = film.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return ratio * duration
  }

  function applyDrag(clientX: number, mode: 'start' | 'end' | 'play') {
    const current = clipRef.current
    const time = timeFromX(clientX)
    const minGap = Math.min(0.5, current.duration / 10)
    if (mode === 'start') {
      setError('')
      const start = Math.max(0, Math.min(time, current.end - minGap))
      const next = { ...current, start }
      clipRef.current = next
      setClip(next)
      seekPreview(next.start, next)
    } else if (mode === 'end') {
      const end = Math.min(current.duration, Math.max(time, current.start + minGap))
      const next = { ...current, end }
      clipRef.current = next
      setClip(next)
      seekPreview(next.end, next)
    } else {
      seekPreview(Math.min(Math.max(time, current.start), current.end), current)
    }
  }

  function onFilmPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (inFlight.current || !editorReadyRef.current || clipRef.current.duration <= 0) return
    stopStrip()
    previewRef.current?.pause()
    const handle = (event.target as HTMLElement).dataset.handle
    const mode = handle === 'start' || handle === 'end' ? handle : 'play'
    dragRef.current = mode
    event.preventDefault()
    event.stopPropagation()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* the move events still land on the film */
    }
    applyDrag(event.clientX, mode)
  }

  function onFilmPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    event.preventDefault()
    applyDrag(event.clientX, dragRef.current)
  }

  function endDrag() {
    if (!dragRef.current) return
    dragRef.current = null
    persistClip()
    if (seekFrame.current) {
      cancelAnimationFrame(seekFrame.current)
      seekFrame.current = 0
    }
    const video = previewRef.current
    const at = seekTarget.current
    if (video && at != null) {
      try { video.currentTime = at } catch { /* the playhead already shows the chosen time */ }
    }
  }

  async function acceptClip() {
    const video = previewRef.current
    const { start, end } = clipRef.current
    const check = checkedVideo.current
    if (!video || !check || check.rejection || inFlight.current || end - start > 60 || end - start <= .05) return
    const gen = ++prepareGen.current
    const live = () => mounted.current && gen === prepareGen.current && video.isConnected
    inFlight.current = true
    setRecognizing(true)
    setError('')
    stopStrip()
    video.pause()
    try {
      const { recognizeClip } = await import('./wallPreview')
      const result = await recognizeClip(video, start, end, live, check, setReview)
      if (live()) setReview(result)
    } catch (reason) {
      if (live()) setError(reason instanceof Error ? reason.message : 'Не удалось разметить первый кадр.')
    } finally {
      if (live()) {
        seekPreview(start)
        setRecognizing(false)
      }
      if (gen === prepareGen.current) inFlight.current = false
    }
  }

  function finishMapping() {
    if (!recognizing) return
    prepareGen.current++
    inFlight.current = false
    setRecognizing(false)
    seekPreview(clipRef.current.start)
  }

  function syncPlayhead(video: HTMLVideoElement) {
    if (inFlight.current || dragRef.current || stripRun.current || !editorReadyRef.current) return
    const target = seekTarget.current
    let time = video.currentTime
    if (!Number.isFinite(time)) time = 0
    if (target != null && Math.abs(time - target) > 0.35) return
    seekTarget.current = null
    const bounds = clipRef.current
    if (bounds.duration > 0 && time >= bounds.end) {
      time = Math.max(bounds.start, bounds.end - 0.001)
      if (!video.paused) video.pause()
      if (Math.abs(video.currentTime - time) > 0.02) video.currentTime = time
    } else if (bounds.duration > 0 && time < bounds.start - 0.001) {
      time = bounds.start
      video.currentTime = time
    }
    placePlayhead(time)
  }

  async function prepareEditor(video: HTMLVideoElement) {
    const gen = ++prepareGen.current
    const live = () => gen === prepareGen.current && mounted.current && video.isConnected
    markReady(false)
    setError('')
    checkedVideo.current = null
    setSamples([])
    setCheckedFrames(0)
    setCheckComplete(false)
    try {
      video.muted = true
      video.playsInline = true
      video.pause()
      let duration = await resolveDuration(video)
      if (!video.paused) video.pause()
      if (!live()) return
      if (duration <= 0) duration = knownDuration(video)
      if (duration <= 0) {
        if (live()) setError('Не удалось прочитать видео.')
        return
      }
      const start = restoring && restoring.start < duration ? restoring.start : 0
      const end = restoring ? Math.min(duration, restoring.end) : duration
      const position = restoring ? Math.min(end, Math.max(start, restoring.position)) : start
      const nextClip = { start, end, duration }
      clipRef.current = nextClip
      setClip(nextClip)
      const { checkClimbingVideo } = await import('./wallPreview')
      const sheet = sampleSheet.current
      if (!sheet) throw new Error('Не удалось загрузить контрольные кадры. Выбери видео заново.')
      const check = await checkClimbingVideo(sheet, video.videoWidth, video.videoHeight, live, images => {
        if (!live()) return
        setSamples(images)
        setStrip(Array.from({ length: STRIP_FRAMES }, (_, i) => images[Math.round(i * 2 / (STRIP_FRAMES - 1))]))
      }, count => {
        if (live()) setCheckedFrames(count)
      }, restoring?.backgroundIndex)
      if (!live()) return
      checkedVideo.current = check
      if (check.rejection) {
        setError(check.rejection)
        return
      }
      let poster = null
      if (position > 0) {
        await seekVideo(video, openingTime(position, duration))
        if (!live()) return
        poster = await stillUrl(video, 960)
      }
      if (!poster && live()) {
        const blob = await new Promise<Blob | null>(resolve => check.first.frame.toBlob(resolve, 'image/jpeg', .88))
        if (blob) poster = URL.createObjectURL(blob)
      }
      if (!live()) {
        if (poster) URL.revokeObjectURL(poster)
        return
      }
      if (poster) rememberStill(poster)
      if (!video.paused) video.pause()
      seekTarget.current = null
      placePlayhead(position)
      setShowOpeningFrame(true)
      setCheckComplete(true)
      if (!restoring) await waitForProgressPresentation()
      if (!live()) return
      void shootStrip(video, duration)
      markReady(true)
    } catch (reason) {
      if (!live()) return
      console.error('Video check failed', reason)
      setError(reason instanceof Error && reason.message.startsWith('Не удалось')
        ? reason.message
        : 'Не удалось запустить распознавание видео. Обнови страницу и повтори попытку.')
    }
  }

  function onPreviewMetadata() {
    const video = previewRef.current
    if (!video || video.dataset.painted === '1') return
    video.dataset.painted = '1'
    void prepareEditor(video)
  }

  useEffect(() => {
    const video = previewNode
    if (!video || !previewUrl) return
    const assigned = previewUrl
    if (video.dataset.src !== assigned) {
      video.dataset.src = assigned
      delete video.dataset.painted
      video.muted = true
      video.playsInline = true
      video.src = assigned
    }
    let handle = 0
    let last = 0
    const tick = (now: number) => {
      if (video.paused || video.ended) return
      if (now - last >= 50) {
        last = now
        syncPlayhead(video)
      }
      handle = requestAnimationFrame(tick)
    }
    const onPlay = () => {
      if (!editorReadyRef.current) return
      cancelAnimationFrame(handle)
      last = 0
      handle = requestAnimationFrame(tick)
    }
    video.addEventListener('play', onPlay)
    return () => {
      cancelAnimationFrame(handle)
      video.removeEventListener('play', onPlay)
    }
  }, [previewNode, previewUrl])

  async function upload(confirmedRoute: ConfirmedRoute, wallId: string) {
    if (!selected || !review || inFlight.current) return
    inFlight.current = true
    setUploadProgress(0)
    setUploadComplete(false)
    setUploading(true)
    setError('')
    let handedOff = false
    try {
      const { start, end } = clipRef.current
      if (draft.current?.key !== selected.idempotencyKey) throw new Error('Выбери видео заново.')
      const attempt = await startAttempt({
        idempotencyKey: selected.idempotencyKey, draftId: draft.current.id, confirmedRoute,
        frame: review.image, durationSec: end - start, trim: { start, end },
        onUploadProgress: percent => { if (mounted.current) setUploadProgress(percent) },
      })
      clearClipSession()
      updateBook(book => ({
        ...book,
        links: { ...book.links, [attempt.id]: wallId || attempt.id },
        walls: wallId || book.walls.some(w => w.id === attempt.id) ? book.walls : [{
          id: attempt.id, name: confirmedRoute.name, grade: confirmedRoute.grade,
          gym: 'Без места', color: '', terrain: '', angle: '',
          discipline: { bouldering: 'Боулдеринг', lead: 'Трудность', speed: 'Скорость' }[attempt.discipline],
        }, ...book.walls],
      }))
      if (mounted.current) {
        setUploadProgress(100)
        setUploadComplete(true)
        // Let the final checkmark settle before the route transition.
        await waitForProgressPresentation()
        if (mounted.current) {
          navigate(attemptHref(attempt), { replace: true })
          handedOff = true
        }
      }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Не удалось загрузить видео.')
    } finally {
      inFlight.current = false
      if (mounted.current && !handedOff) setUploading(false)
    }
  }

  return (
    <div
      className={['capture-source', entered ? 'is-in' : '', closing ? 'is-closing' : ''].filter(Boolean).join(' ')}
    >
      <RouteTransition transitionKey={selected ? 'edit' : 'pick'} name="pane">
      {selected && (
        // Keep the video connected while first-contact detection reads frames on the next step.
        <div className="flow-edit" inert={!!review} style={pickingAgain || (review && !recognizing) ? { display: 'none' } : undefined}>
          <div className="flow-stage">
            {previewUrl ? (
              <>
                {showOpeningFrame && <img className="flow-stage-still" src={still || samples[0]} alt="" />}
                <video
                  ref={bindPreview}
                  poster={still || undefined}
                  muted
                  playsInline
                  preload="auto"
                  onClick={() => {
                    const video = previewRef.current
                    if (inFlight.current || !video || !editorReadyRef.current) return
                    if (stopStrip()) video.currentTime = playheadRef.current
                    if (video.paused) {
                      const bounds = clipRef.current
                      if (bounds.duration > 0 && video.currentTime >= bounds.end - 0.05) video.currentTime = bounds.start
                      video.muted = false
                      void video.play().catch(() => {
                        video.muted = true
                        return video.play()
                      }).catch(() => undefined)
                    } else video.pause()
                  }}
                  onError={() => setError('Не удалось прочитать видео. Попробуй запись в MP4 или MOV.')}
                  onLoadedMetadata={onPreviewMetadata}
                  onPlaying={() => setShowOpeningFrame(false)}
                  onTimeUpdate={(event) => {
                    syncPlayhead(event.currentTarget)
                    if (!stripRun.current && !dragRef.current && !inFlight.current) persistClip()
                  }}
                  onSeeked={(event) => {
                    const video = event.currentTarget
                    if (!video.paused) syncPlayhead(video)
                    else if (editorReadyRef.current && !stripRun.current && !inFlight.current && video.readyState >= 2) {
                      setShowOpeningFrame(false)
                    }
                  }}
                />
              </>
            ) : null}
            {editorReady && <p className="clip-check" role={error ? 'alert' : 'status'}>
                {error || (recognizing ? 'Размечаем первый кадр и ищем первое касание…'
                  : clip.end - clip.start > 60 ? 'Сократи фрагмент до 60 секунд.'
                  : 'Выбери участок видео и подтверди его.')}
              </p>}
          </div>
          {editorReady ? (
            <>
              <div
                className="flow-film"
                ref={filmRef}
                onPointerDown={onFilmPointerDown}
                onPointerMove={onFilmPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onLostPointerCapture={endDrag}
              >
                <div className="flow-film-frames" aria-hidden="true">
                  {Array.from({ length: STRIP_FRAMES }, (_, index) => strip[index]
                    ? <img key={`${strip[index]}-${index}`} src={strip[index]} alt="" />
                    : <span key={index} />)}
                </div>
                <div className="flow-film-shade flow-film-shade-left" style={{ width: `${clip.duration > 0 ? (clip.start / clip.duration) * 100 : 0}%` }} />
                <div className="flow-film-shade flow-film-shade-right" style={{ width: `${clip.duration > 0 ? 100 - (clip.end / clip.duration) * 100 : 0}%` }} />
                <div className="flow-film-window" style={{ left: `${clip.duration > 0 ? (clip.start / clip.duration) * 100 : 0}%`, right: `${clip.duration > 0 ? 100 - (clip.end / clip.duration) * 100 : 0}%` }} />
                <div className="flow-film-playhead" style={{ left: `${clip.duration > 0 ? (playhead / clip.duration) * 100 : 0}%` }} />
                <div className="flow-film-handle" data-handle="start" role="slider" aria-label="Начало обрезки" aria-valuemin={0} aria-valuemax={clip.duration} aria-valuenow={clip.start} style={{ left: `${clip.duration > 0 ? (clip.start / clip.duration) * 100 : 0}%` }} />
                <div className="flow-film-handle" data-handle="end" role="slider" aria-label="Конец обрезки" aria-valuemin={0} aria-valuemax={clip.duration} aria-valuenow={clip.end} style={{ left: `${clip.duration > 0 ? (clip.end / clip.duration) * 100 : 100}%` }} />
              </div>
              <div className="flow-trimbar">
                <button type="button" className="flow-round" aria-label="Отменить" disabled={uploading} onClick={dismissEditor}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
                <div className="flow-time-tab" aria-live="polite">{clock(playhead)}</div>
                <button type="button" className="flow-round" aria-label="Подтвердить видео" disabled={clip.end - clip.start <= .05 || clip.end - clip.start > 60 || uploading || recognizing} onClick={() => void acceptClip()}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7" />
                  </svg>
                </button>
              </div>
            </>
          ) : !error ? (
              <VideoProgress overlay title={restoring ? 'Открываем видео' : checkComplete ? 'Видео проверено' : previewUrl ? 'Проверяем видео'
              : preparing ? 'Готовим видео' : 'Загружаем видео'}
              description={restoring ? 'Восстанавливаем выбранный фрагмент' : checkComplete ? 'Можно выбрать нужный фрагмент' : previewUrl ? 'Ищем стену, зацепки и скалолаза'
                : preparing ? 'Преобразуем запись в MP4' : 'Отправляем запись на сервер'}
              progress={checkComplete ? 100 : previewUrl ? 35 + samples.length * 10 + checkedFrames * 10 : preparing ? 20 : 0}
              steps={restoring ? ['Получаем запись', 'Открываем фрагмент'] : ['Загружаем видео', 'Преобразуем в MP4', 'Извлекаем кадры', 'Проверяем кадры']}
              completed={checkComplete ? 4 : samples.length === 3 ? 3 : previewUrl ? 2 : preparing ? 1 : 0}
              note="Не закрывайте приложение"
              onComplete={finishProgressPresentation} />
          ) : (
            <div className="flow-edit-cover" role="status" aria-live="polite">
              <button type="button" className="flow-close" aria-label="Отменить" onClick={dismissEditor}>
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              <div className="video-check">
                <span className="video-check-step">Шаг 1 из 3</span>
                <h2>{checkedVideo.current?.rejection ? 'Видео не подходит' : 'Проверка прервалась'}</h2>
                <div className="video-samples">
                  {['Начало', 'Середина', 'Конец'].map((label, index) => (
                    <figure key={label}>
                      {samples[index] && <img src={samples[index]} alt="" />}
                      <figcaption>{label}</figcaption>
                    </figure>
                  ))}
                </div>
                <div className="video-check-actions">
                  <ActionWithError error={error}>
                    <button type="button" className="btn btn-orange" onClick={() => galleryRef.current?.click()}>
                      Выбрать другое видео
                    </button>
                  </ActionWithError>
                  {!checkedVideo.current && <button type="button" className="check-retry"
                    onClick={() => {
                      if (previewRef.current && !previewRef.current.error) void prepareEditor(previewRef.current)
                      else { setError(''); setRetry(value => value + 1) }
                    }}>
                    Повторить проверку
                  </button>}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {!camera && (!selected || pickingAgain) && (
        <>
        {error ? <p role="alert" className="capture-file-error">{error}</p> : null}
        {selected && <button className="bc-source-back resume-clip" onClick={() => setPickingAgain(false)}>К видео</button>}
        <button type="button" className="capture-source-gallery" onClick={() => galleryRef.current?.click()}>
          <SvgIcon src="/gallery.svg" size={100} />
          <span>Из галереи</span>
        </button>
        <button type="button" className="capture-source-camera" onClick={() => setCamera(requestMotionAccess())}>
          <SvgIcon src="/Camera.svg" size={100} />
          <span>Снять видео</span>
        </button>
        </>
      )}
      {review && <RouteReview preview={review}
        recognizing={recognizing} editNow={finishMapping}
        initialWall={params.get('wall') ?? ''} busy={uploading} uploadProgress={uploadProgress} uploadComplete={uploadComplete} onUploadPresented={finishProgressPresentation} error={error}
        close={() => { finishMapping(); setReview(undefined); setError('') }}
        confirm={(route, id) => void upload(route, id)} />}
      </RouteTransition>
      {camera && <RecordingCamera motionAccess={camera} close={() => setCamera(null)}
        onRecorded={acceptVideo} useNative={() => {
          setCamera(null)
          cameraRef.current?.click()
        }} />}
      <input ref={cameraRef} type="file" accept="video/*" capture="environment" onChange={selectVideo} hidden />
      <input
        ref={galleryRef}
        type="file"
        accept={VIDEO_FILE_ACCEPT}
        onChange={selectVideo}
        hidden
      />
    </div>
  )
}

export function CaptureGuideBody({ step }: { step: number }) {
  return (
    <div className="screen capture-guide">
      <div className="capture-guide-dots" aria-hidden="true">
        {STEPS.map((label, index) => (
          <span key={label} className={index === step ? 'is-on' : undefined} />
        ))}
      </div>
      <p className="capture-guide-lead">Перед началом записи убедись, что:</p>
      <h1 key={step} className="capture-guide-title">
        {step + 1}. {STEPS[step]}
      </h1>
      <div className="capture-guide-art">
        <div className="capture-guide-frame">
          <img src="/instructions.webp" alt="" />
          {GUIDE_MARKS.map((mark) =>
            mark.n <= step + 1 ? (
              <span
                key={mark.n}
                className={mark.n === step + 1 ? 'capture-guide-badge is-on' : 'capture-guide-badge'}
                style={{ left: `${mark.x}%`, top: `${mark.y}%` }}
                aria-hidden="true"
              >
                {mark.n}
              </span>
            ) : null,
          )}
        </div>
      </div>
    </div>
  )
}

export function CaptureGuide({ onLeave }: { onDone: () => void; onLeave: () => void }) {
  const [step, setStep] = useState(0)
  const last = step === STEPS.length - 1
  const handoff = useSourceHandoff()
  usePreviousStep(step > 0 && !handoff.source, () => setStep(step - 1))
  const shellClass = ['app-shell', handoff.leaving ? 'is-leaving' : ''].filter(Boolean).join(' ')

  return (
    <div className={shellClass}>
      <div className="app-field" inert={handoff.leaving}>
        <CaptureGuideBody step={step} />
      </div>
      <nav className="bottom-nav capture-guide-nav" aria-label="Инструкция" inert={handoff.leaving}>
        <button type="button" className="btn capture-guide-back" onClick={() => (step === 0 ? onLeave() : setStep(step - 1))}>
          Назад
        </button>
        <button
          type="button"
          className="btn capture-guide-next"
          onClick={() => {
            if (last) { markCaptureGuideSeen(); handoff.openSource() }
            else setStep(step + 1)
          }}
        >
          Далее
        </button>
      </nav>
      {handoff.source ? <CaptureSource onBack={handoff.reset} /> : null}
    </div>
  )
}
