/** One muted loop for the loading screen and the landing.
 *  It starts as soon as the page asks for it and is not thrown away when the
 *  loading screen leaves, so the next screen shows a film that is already playing.
 *  The element stays 8px outside the picture, so iOS has no box for a play button. */

const LOOP_ID = 'bg-loop'

type Loop = {
  video: HTMLVideoElement
  playing: boolean
  released: boolean
  pending: boolean
  blocked: boolean
}

let loop: Loop | null = null
let kickBound = false

function adoptVideo(): HTMLVideoElement {
  const existing = document.getElementById(LOOP_ID)
  const video = existing instanceof HTMLVideoElement ? existing : document.createElement('video')
  video.id = LOOP_ID
  video.muted = true
  video.defaultMuted = true
  video.volume = 0
  video.playsInline = true
  video.autoplay = true
  video.loop = true
  video.controls = false
  video.preload = 'auto'
  video.disableRemotePlayback = true
  video.setAttribute('muted', '')
  video.setAttribute('autoplay', '')
  video.setAttribute('loop', '')
  video.setAttribute('playsinline', '')
  video.setAttribute('webkit-playsinline', 'true')
  video.setAttribute('disablepictureinpicture', '')
  video.removeAttribute('controls')
  video.className = 'loop-source'
  video.setAttribute('aria-hidden', 'true')
  if (video.parentElement?.closest('.landing-hero-video')) {
    video.style.cssText = ''
  } else {
    video.style.cssText = 'position:fixed;left:-80px;top:0;width:8px;height:8px;opacity:0;pointer-events:none'
    if (video.parentElement !== document.body) document.body.appendChild(video)
  }
  return video
}

function bindKick(state: Loop) {
  if (kickBound) return
  kickBound = true
  const { video } = state

  const start = (force = false) => {
    if (state.released) return
    video.muted = true
    video.defaultMuted = true
    if (!video.paused && !video.ended) {
      state.playing = video.videoWidth >= 2 || video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      return
    }
    if (state.pending || (state.blocked && !force)) return
    state.pending = true
    const task = video.play()
    if (!task) {
      state.pending = false
      return
    }
    task.then(() => {
      state.pending = false
      state.blocked = false
      state.playing = true
    }).catch((error: unknown) => {
      state.pending = false
      const denied = error instanceof DOMException && error.name === 'NotAllowedError'
      if (denied && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) state.blocked = true
    })
  }

  const unlock = () => {
    state.blocked = false
    start(true)
  }
  const kick = () => {
    state.blocked = false
    start(true)
  }
  const onPause = () => {
    if (state.released || document.visibilityState === 'hidden') return
    start()
  }
  const onEnded = () => {
    if (state.released) return
    if (Number.isFinite(video.duration)) video.currentTime = 0
    state.blocked = false
    start(true)
  }
  const onVisible = () => {
    if (document.visibilityState === 'hidden') return
    state.blocked = false
    start(true)
  }

  video.addEventListener('loadeddata', kick)
  video.addEventListener('canplay', kick)
  video.addEventListener('playing', () => {
    state.playing = true
  })
  video.addEventListener('pause', onPause)
  video.addEventListener('ended', onEnded)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true })
  window.addEventListener('touchstart', unlock, { capture: true, passive: true })
  window.setInterval(() => {
    if (state.released || document.visibilityState === 'hidden') return
    if (video.paused || video.ended) start(false)
  }, 300)

  state.video = video
  start(true)
}

export function primeBackgroundLoop(src = '/bg.mp4') {
  if (!loop) {
    const video = adoptVideo()
    loop = { video, playing: !video.paused && !video.ended && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA, released: false, pending: false, blocked: false }
    const current = video.currentSrc || video.getAttribute('src') || ''
    if (!current.includes('bg.mp4')) video.src = src
    bindKick(loop)
  } else if (loop.released) {
    loop.released = false
    const current = loop.video.currentSrc || loop.video.getAttribute('src') || ''
    if (!current.includes('bg.mp4')) loop.video.src = src
    loop.video.play?.().catch(() => undefined)
  }
  return loop
}

export function releaseBackgroundLoop() {
  if (!loop) return
  loop.released = true
  loop.playing = false
  loop.video.pause()
}

export function mountCanvasLoop(canvas: HTMLCanvasElement, src: string, onFrame?: () => void) {
  const state = primeBackgroundLoop(src)
  const video = state.video
  let alive = true
  let announced = false
  let raf = 0
  let pumpId = 0

  const draw = () => {
    const context = canvas.getContext('2d')
    if (!context || video.readyState < video.HAVE_CURRENT_DATA || video.videoWidth < 2 || video.videoHeight < 2) return false
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width < 2 || height < 2) return false
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const bitmapWidth = Math.max(1, Math.round(width * dpr))
    const bitmapHeight = Math.max(1, Math.round(height * dpr))
    if (canvas.width !== bitmapWidth || canvas.height !== bitmapHeight) {
      canvas.width = bitmapWidth
      canvas.height = bitmapHeight
    }
    const scale = Math.max(bitmapWidth / video.videoWidth, bitmapHeight / video.videoHeight)
    const drawWidth = video.videoWidth * scale
    const drawHeight = video.videoHeight * scale
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(video, (bitmapWidth - drawWidth) / 2, (bitmapHeight - drawHeight) / 2, drawWidth, drawHeight)
    return true
  }

  const paint = () => {
    if (!alive || !draw() || announced) return
    announced = true
    onFrame?.()
  }

  const tick = () => {
    raf = 0
    if (!alive) return
    paint()
    if (video.paused || video.ended) return
    raf = window.requestAnimationFrame(tick)
  }

  const watch = () => {
    if (!alive || raf) return
    raf = window.requestAnimationFrame(tick)
  }

  const pump = () => {
    pumpId = 0
    if (!alive || announced) return
    paint()
    if (announced) return
    if (typeof video.requestVideoFrameCallback === 'function') {
      pumpId = video.requestVideoFrameCallback(() => pump())
    }
  }

  const host = canvas.parentElement
  if (host && video.parentElement !== host) host.appendChild(video)
  video.className = 'loop-source'
  video.style.cssText = 'position:absolute;left:-80px;top:0;width:8px;height:8px;opacity:0;pointer-events:none'

  const onPlaying = () => watch()
  video.addEventListener('playing', onPlaying)
  const observer = new ResizeObserver(() => paint())
  observer.observe(canvas)
  paint()
  watch()
  pump()
  const timer = window.setInterval(() => {
    if (!alive || announced) {
      window.clearInterval(timer)
      return
    }
    paint()
  }, 200)

  return () => {
    alive = false
    window.cancelAnimationFrame(raf)
    window.clearInterval(timer)
    if (pumpId && typeof video.cancelVideoFrameCallback === 'function') video.cancelVideoFrameCallback(pumpId)
    observer.disconnect()
    video.removeEventListener('playing', onPlaying)
    if (video.isConnected) document.body.appendChild(video)
    video.style.cssText = 'position:fixed;left:-80px;top:0;width:8px;height:8px;opacity:0;pointer-events:none'
  }
}
