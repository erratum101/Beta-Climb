import { createId } from '../../shared/createId'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react'
import { linkAttempt, useBook } from '../community/model'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { syncDocumentChrome, useSession } from '../../app/session'
import { attemptHref } from '../../entities/attempt'
import type { CreateAttemptInput } from '../../shared/api'
import { SCREEN_HANDOFF_MS, prefersReducedMotion } from '../../shared/ui/motion'
import { RouteTransition } from '../../shared/ui/RouteTransition'
import { SvgIcon } from '../../shared/ui/SvgIcon'

const GUIDE_KEY = 'beta-climb.capture-guide'

async function captureFrame(file: File, atSec?: number): Promise<{ frame?: Blob; durationSec?: number }> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  video.src = url
  video.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0'
  document.body.appendChild(video)
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('frame')), 2500)
      video.onloadeddata = () => {
        window.clearTimeout(timer)
        resolve()
      }
      video.onerror = () => {
        window.clearTimeout(timer)
        reject(new Error('frame'))
      }
      video.load()
    })
    const durationSec = Number.isFinite(video.duration) ? video.duration : 0
    const target = openingTime(atSec ?? 0, durationSec)
    if (target > 0.001) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1500)
        video.onseeked = () => {
          window.clearTimeout(timer)
          resolve()
        }
        video.currentTime = target
      })
    }
    const width = video.videoWidth || 640
    const height = video.videoHeight || 360
    const scale = width > 960 ? 960 / width : 1
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) return { durationSec }
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const frame = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
    return frame ? { frame, durationSec } : { durationSec }
  } catch {
    return {}
  } finally {
    video.remove()
    URL.revokeObjectURL(url)
  }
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

export function useSourceHandoff() {
  const [leaving, setLeaving] = useState(false)
  const [source, setSource] = useState(false)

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

function grabPoster(video: HTMLVideoElement): Promise<Blob | null> {
  if (video.videoWidth < 2 || video.videoHeight < 2) return Promise.resolve(null)
  const canvas = document.createElement('canvas')
  const scale = video.videoWidth > 960 ? 960 / video.videoWidth : 1
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) return Promise.resolve(null)
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
  } catch {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.82))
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
  if (video.videoWidth < 2 || video.videoHeight < 2) return Promise.resolve(null)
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


export function CaptureSource({ onBack, initialFile = null, animateExit = true }: { onBack: () => void; initialFile?: File | null; animateExit?: boolean }) {
  const navigate = useNavigate()
  const { startAttempt } = useSession()
  const [params] = useSearchParams()
  const {catalog} = useBook()
  const [wall,chooseWall] = useState(params.get('wall') || '')
  const cameraRef = useRef<HTMLInputElement>(null)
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
    initialFile ? { file: initialFile, idempotencyKey: createId() } : null,
  )
  const [previewUrl, setPreviewUrl] = useState('')
  const [strip, setStrip] = useState<string[]>([])
  const stripUrls = useRef<string[]>([])
  // iOS decodes frames only in the visible preview, so the film is shot from it while the user is idle.
  const stripRun = useRef<{ aborted: boolean } | null>(null)
  const [frameBlob, setFrameBlob] = useState<Blob | null>(null)
  const openingBlob = useRef<Blob | null>(null)
  const [playhead, setPlayhead] = useState(0)
  const [clip, setClip] = useState({ start: 0, end: 0, duration: 0 })
  const [still, setStill] = useState('')
  const stillRef = useRef('')
  const frameSeenRef = useRef(false)
  const captureGen = useRef(0)
  const clipRef = useRef(clip)
  clipRef.current = clip
  const dragRef = useRef<'start' | 'end' | 'play' | null>(null)
  const playheadRef = useRef(0)
  const seekTarget = useRef<number | null>(null)
  const seekFrame = useRef(0)
  const prepareGen = useRef(0)
  const editorReadyRef = useRef(false)
  const [editorReady, setEditorReady] = useState(false)
  const [liftCover, setLiftCover] = useState(false)
  const [presented, setPresented] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const mounted = useRef(true)
  const sourceRef = useRef<HTMLDivElement>(null)
  const backSwipe = useRef<{ x: number; y: number; tracking: boolean } | null>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true))
    mounted.current = true
    return () => {
      mounted.current = false
      cancelAnimationFrame(id)
      if (closingTimer.current) window.clearTimeout(closingTimer.current)
    }
  }, [])

  function leaveSource() {
    if (closingTimer.current) return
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

  const previewHeld = useRef('')

  useEffect(() => {
    if (!selected) return
    const url = URL.createObjectURL(selected.file)
    if (previewHeld.current) URL.revokeObjectURL(previewHeld.current)
    previewHeld.current = url
    setPreviewUrl(url)
  }, [selected])

  useEffect(() => () => {
    if (previewHeld.current) URL.revokeObjectURL(previewHeld.current)
  }, [])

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
    stripRun.current = null
    if (frames.length === 0) return
    const filled = Array.from({ length: STRIP_FRAMES }, (_, index) => frames[Math.min(index, frames.length - 1)])
    new Set(stripUrls.current).forEach((url) => URL.revokeObjectURL(url))
    stripUrls.current = filled
    setStrip(filled)
    video.pause()
    await seekVideo(video, openingTime(clipRef.current.start, span))
    if (stripRun.current || !video.isConnected) return
    const time = Number.isFinite(video.currentTime) ? video.currentTime : clipRef.current.start
    placePlayhead(time)
  }

  function rememberStill(url: string) {
    if (stillRef.current && stillRef.current !== url) URL.revokeObjectURL(stillRef.current)
    stillRef.current = url
    setStill(url)
  }

  function captureStill(video: HTMLVideoElement) {
    if (stripRun.current || frameSeenRef.current || video.videoWidth < 2 || video.videoHeight < 2) return
    const gen = ++captureGen.current
    requestAnimationFrame(() => {
      if (gen !== captureGen.current || stripRun.current || frameSeenRef.current || !video.isConnected) return
      if (video.videoWidth < 2 || video.videoHeight < 2) return
      const canvas = document.createElement('canvas')
      const width = 960
      canvas.width = width
      canvas.height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth))
      const context = canvas.getContext('2d')
      if (!context) return
      try {
        context.drawImage(video, 0, 0, canvas.width, canvas.height)
      } catch {
        return
      }
      canvas.toBlob((blob) => {
        if (!blob || !mounted.current || gen !== captureGen.current || frameSeenRef.current) return
        rememberStill(URL.createObjectURL(blob))
      }, 'image/jpeg', 0.74)
    })
  }

  function selectVideo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.type && !file.type.startsWith('video/') && file.type !== 'application/octet-stream') {
      setError('Выбери видео попытки.')
      return
    }
    setError('')
    prepareGen.current += 1
    clearStrip()
    openingBlob.current = null
    setFrameBlob(null)
    placePlayhead(0)
    const reset = { start: 0, end: 0, duration: 0 }
    clipRef.current = reset
    setClip(reset)
    frameSeenRef.current = false
    markReady(false)
    setLiftCover(false)
    setPresented(false)
    rememberStill('')
    setSelected({ file, idempotencyKey: createId() })
  }

  function dismissEditor() {
    prepareGen.current += 1
    clearStrip()
    openingBlob.current = null
    setFrameBlob(null)
    placePlayhead(0)
    const reset = { start: 0, end: 0, duration: 0 }
    clipRef.current = reset
    setClip(reset)
    frameSeenRef.current = false
    markReady(false)
    setLiftCover(false)
    setPresented(false)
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
    if (!editorReadyRef.current || clipRef.current.duration <= 0) return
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

  function onBackSwipeDown(event: PointerEvent<HTMLDivElement>) {
    if (selected || event.clientX > 48) return
    backSwipe.current = { x: event.clientX, y: event.clientY, tracking: true }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* pointer is already gone */
    }
    event.preventDefault()
  }

  function onBackSwipeMove(event: PointerEvent<HTMLDivElement>) {
    const swipe = backSwipe.current
    const node = sourceRef.current
    if (!swipe?.tracking || !node) return
    const dx = event.clientX - swipe.x
    const dy = event.clientY - swipe.y
    if (Math.abs(dy) > 64 && Math.abs(dy) > Math.abs(dx)) {
      swipe.tracking = false
      node.style.transform = ''
      return
    }
    if (dx > 0) node.style.transform = `translateX(${Math.min(dx, 140)}px)`
  }

  function onBackSwipeEnd(event: PointerEvent<HTMLDivElement>) {
    const swipe = backSwipe.current
    backSwipe.current = null
    const node = sourceRef.current
    if (node) node.style.transform = ''
    if (!swipe?.tracking || selected) return
    const dx = event.clientX - swipe.x
    const dy = event.clientY - swipe.y
    if (dx >= 72 && dx > Math.abs(dy)) leaveSource()
  }

  function rememberOpening(blob: Blob) {
    openingBlob.current = blob
    setFrameBlob(blob)
  }

  async function acceptClip() {
    const video = previewRef.current
    if (!video || inFlight.current) return
    setUploading(true)
    setError('')
    stopStrip()
    video.pause()
    try {
      let blob = openingBlob.current
      if (!blob) {
        const at = openingTime(0, clipRef.current.duration || video.duration || 0)
        await seekVideo(video, at)
        blob = await grabPoster(video)
        if (blob) rememberOpening(blob)
      }
      await upload()
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Не удалось загрузить видео.')
    } finally {
      if (mounted.current && !inFlight.current) setUploading(false)
    }
  }

  function syncPlayhead(video: HTMLVideoElement) {
    if (dragRef.current || stripRun.current || !editorReadyRef.current) return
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
    setLiftCover(false)
    try {
      video.muted = true
      video.playsInline = true
      try {
        await video.play()
        await waitForPaint(video)
      } catch {
        /* a muted autoplay can still be blocked; seeking may decode the frame */
      }
      if (!live()) return
      let duration = await resolveDuration(video)
      if (!video.paused) video.pause()
      if (!live()) return
      if (duration <= 0) duration = knownDuration(video)
      if (duration <= 0) {
        if (live()) setError('Не удалось прочитать видео.')
        return
      }
      const nextClip = { start: 0, end: duration, duration }
      clipRef.current = nextClip
      setClip(nextClip)
      await seekVideo(video, openingTime(0, duration))
      if (!live()) return
      const blob = await grabPoster(video)
      if (!live()) return
      if (blob) {
        rememberOpening(blob)
        rememberStill(URL.createObjectURL(blob))
      }
      if (!video.paused) video.pause()
      await shootStrip(video, duration)
      if (!live()) return
      if (stripUrls.current.length === 0) {
        // iOS skips frames while the loader covers the preview. Capture again with it visible.
        setLiftCover(true)
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        if (!live()) return
        try {
          await video.play()
          await waitForPaint(video)
        } catch {
          /* the gesture already expired */
        }
        if (!video.paused) video.pause()
        if (!live()) return
        await shootStrip(video, duration)
        if (live()) setLiftCover(false)
      }
      if (!live()) return
      if (stripUrls.current.length === 0) {
        setError('Не удалось прочитать видео.')
        return
      }
      if (!stillRef.current) {
        const again = await grabPoster(video)
        if (again && live()) {
          rememberOpening(again)
          rememberStill(URL.createObjectURL(again))
        }
      }
      video.pause()
      const time = Number.isFinite(video.currentTime) ? video.currentTime : nextClip.start
      seekTarget.current = null
      placePlayhead(time)
      setPresented(video.videoWidth >= 2 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA)
      markReady(true)
    } catch (reason) {
      if (live()) setError(reason instanceof Error ? reason.message : 'Не удалось открыть видео.')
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
      void video.play().catch(() => undefined)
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
      frameSeenRef.current = true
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

  async function upload() {
    if (!selected || inFlight.current) return
    inFlight.current = true
    setUploading(true)
    setError('')
    try {
    const bounds = clipRef.current
    const span = bounds.end > bounds.start ? bounds.end - bounds.start : bounds.duration
    if (Number.isFinite(span) && span > 60) throw new Error('Одна попытка — не длиннее 60 секунд. Сдвинь края ролика.')
    const cover = openingBlob.current ?? frameBlob
    const captured = cover
      ? { frame: cover, durationSec: span || undefined }
      : await captureFrame(selected.file, bounds.start)
    const attempt = await startAttempt({
      ...selected,
      ...captured,
      durationSec: span || captured.durationSec,
      trim: bounds.end > bounds.start ? { start: bounds.start, end: bounds.end } : undefined,
    })
      if (wall) linkAttempt(attempt.id,wall)
      if (mounted.current) navigate(attemptHref(attempt), { replace: true })
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Не удалось загрузить видео.')
    } finally {
      inFlight.current = false
      if (mounted.current) setUploading(false)
    }
  }

  return (
    <div
      ref={sourceRef}
      className={['capture-source', entered ? 'is-in' : '', closing ? 'is-closing' : ''].filter(Boolean).join(' ')}
      onPointerDown={onBackSwipeDown}
      onPointerMove={onBackSwipeMove}
      onPointerUp={onBackSwipeEnd}
      onPointerCancel={onBackSwipeEnd}
    >
      <RouteTransition transitionKey={selected ? 'edit' : 'pick'} name="pane">
      {selected ? (
        <div className="flow-edit">
          <div className="flow-stage">
            {previewUrl ? (
              <>
                {still && !presented ? <img className="flow-stage-still" src={still} alt="" /> : null}
                <video
                  ref={bindPreview}
                  muted
                  playsInline
                  autoPlay
                  preload="auto"
                  onClick={() => {
                    const video = previewRef.current
                    if (!video || !editorReadyRef.current) return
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
                  onLoadedMetadata={onPreviewMetadata}
                  onDurationChange={onPreviewMetadata}
                  onTimeUpdate={(event) => syncPlayhead(event.currentTarget)}
                  onSeeked={(event) => {
                    captureStill(event.currentTarget)
                    if (!event.currentTarget.paused) syncPlayhead(event.currentTarget)
                  }}
                />
              </>
            ) : null}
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
              {error ? <p role="alert" className="capture-file-error">{error}</p> : null}
              <div className="bc-upload">
                <select aria-label="Трасса" value={wall} onChange={e=>chooseWall(e.target.value)}>
                  <option value="">Без трассы</option>{catalog.map(w=><option key={w.id} value={w.id}>{w.name} · {w.grade}</option>)}
                </select>
                <span>Нажми ✓, чтобы отправить видео на сервер для разбора.</span>
              </div>
              <div className="flow-trimbar">
                <button type="button" className="flow-round" aria-label="Отменить" disabled={uploading} onClick={dismissEditor}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
                <div className="flow-time-tab" aria-live="polite">{clock(playhead)}</div>
                <button type="button" className="flow-round" aria-label={uploading ? 'Отправляем' : 'Отправить на разбор'} disabled={clip.duration <= 0 || uploading} onClick={() => void acceptClip()}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7" />
                  </svg>
                </button>
              </div>
            </>
          ) : (
            <div className={liftCover ? 'flow-edit-cover is-clear' : 'flow-edit-cover'} role="status" aria-live="polite">
              <button type="button" className="flow-close" aria-label="Отменить" onClick={dismissEditor}>
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              {error ? <p role="alert">{error}</p> : <span className="flow-edit-spinner" aria-label="Загружаем кадры" />}
            </div>
          )}
        </div>
      ) : (
        <>
        {error ? <p role="alert" className="capture-file-error">{error}</p> : null}
        <button className="bc-source-back" onClick={leaveSource}>Назад</button>
        <button type="button" className="capture-source-gallery" onClick={() => galleryRef.current?.click()}>
          <SvgIcon src="/gallery.svg" size={100} />
          <span>Из галереи</span>
        </button>
        <button type="button" className="capture-source-camera" onClick={() => cameraRef.current?.click()}>
          <SvgIcon src="/Camera.svg" size={100} />
          <span>Снять видео</span>
        </button>
        </>
      )}
      </RouteTransition>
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
            if (last) handoff.openSource()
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
