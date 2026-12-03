/** Paint a muted loop onto a canvas.
 *  The video element stays 8px outside the picture, so iOS has no box
 *  on which to draw its play button. */

export function mountCanvasLoop(canvas: HTMLCanvasElement, src: string, onFrame?: () => void) {
  const host = canvas.parentElement
  if (!host) return () => {}

  const video = document.createElement('video')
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
  video.style.cssText = 'position:absolute;left:-80px;top:0;width:8px;height:8px;opacity:0;pointer-events:none'
  host.appendChild(video)

  let alive = true
  let pending = false
  let blocked = false
  let announced = false
  let raf = 0

  const draw = () => {
    const context = canvas.getContext('2d')
    if (!context || video.videoWidth < 2 || video.videoHeight < 2) return false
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
    if (!draw() || announced) return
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

  const start = (force = false) => {
    if (!alive) return
    video.muted = true
    video.defaultMuted = true
    if (!video.paused && !video.ended) {
      watch()
      return
    }
    if (pending || (blocked && !force)) return
    pending = true
    const task = video.play()
    if (!task) {
      pending = false
      return
    }
    task.then(() => {
      pending = false
      blocked = false
      watch()
    }).catch((error: unknown) => {
      pending = false
      // Ранний play() до первых кадров иногда отклоняется. Это не запрет автозапуска:
      // как только видео загрузится, kick повторит попытку без нажатия.
      const denied = error instanceof DOMException && error.name === 'NotAllowedError'
      if (denied && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) blocked = true
    })
  }

  const unlock = () => {
    blocked = false
    start(true)
  }

  const onPause = () => {
    if (!alive || document.visibilityState === 'hidden') return
    start()
  }

  const onEnded = () => {
    if (!alive) return
    if (Number.isFinite(video.duration)) video.currentTime = 0
    blocked = false
    start(true)
  }

  const onVisible = () => {
    if (document.visibilityState === 'hidden') return
    blocked = false
    start(true)
  }

  const kick = () => {
    blocked = false
    paint()
    start(true)
  }

  video.addEventListener('loadeddata', kick)
  video.addEventListener('canplay', kick)
  video.addEventListener('playing', watch)
  video.addEventListener('pause', onPause)
  video.addEventListener('ended', onEnded)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true })
  window.addEventListener('touchstart', unlock, { capture: true, passive: true })

  const observer = new ResizeObserver(() => paint())
  observer.observe(canvas)

  video.src = src
  start(true)

  return () => {
    alive = false
    window.cancelAnimationFrame(raf)
    observer.disconnect()
    video.removeEventListener('loadeddata', kick)
    video.removeEventListener('canplay', kick)
    video.removeEventListener('playing', watch)
    video.removeEventListener('pause', onPause)
    video.removeEventListener('ended', onEnded)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('pointerdown', unlock, true)
    window.removeEventListener('touchstart', unlock, true)
    video.removeAttribute('src')
    video.load()
    video.remove()
  }
}
