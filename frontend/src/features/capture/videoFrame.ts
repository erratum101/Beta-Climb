export async function seekFrame(video: HTMLVideoElement, time: number, live: () => boolean) {
  const check = () => {
    if (!live()) throw new DOMException('Cancelled', 'AbortError')
    if (video.error) throw new Error('Не удалось декодировать видео.')
  }
  check()
  video.pause()
  const ready = () => !video.seeking && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0
  if (ready() && Math.abs(video.currentTime - time) < .0001) return

  const offset = Math.min(.15, video.duration / 8)
  const nearby = time < video.duration / 2 ? time + offset : time - offset
  for (const target of [time, nearby]) {
    check()
    // Mobile browsers can defer decoding paused videos despite preload="auto".
    // Only prime the muted preview, never start audible playback in the editor.
    if (target === nearby && video.muted && video.readyState < 2) {
      try {
        await Promise.race([video.play(), new Promise(resolve => setTimeout(resolve, 750))])
      } catch {
        // Autoplay may be blocked. The nearby seek can still succeed.
      } finally {
        if (live()) video.pause()
      }
      check()
    }
    // At durationchange the player may not have metadata yet. A seek then
    // only sets the default start position and may never fire seeked.
    const deadline = Date.now() + 5000
    let requested = false
    while (true) {
      check()
      if (requested && ready() && Math.abs(video.currentTime - target) < .1) return
      if (Date.now() >= deadline) break
      if (!requested && video.readyState >= 1) {
        video.currentTime = target
        requested = true
      }
      // Some browsers finish seeking before data is ready and never emit
      // another loadeddata. Always recheck the decoder even without events.
      await new Promise<void>(resolve => {
        const timer = setTimeout(finish, 100)
        function finish() {
          clearTimeout(timer)
          video.removeEventListener('seeked', finish)
          video.removeEventListener('loadeddata', finish)
          resolve()
        }
        video.addEventListener('seeked', finish)
        video.addEventListener('loadeddata', finish)
      })
    }
  }
  throw new Error(`Не удалось прочитать кадр видео на отметке ${time.toFixed(1)} с. Попробуй запись в MP4 (H.264).`)
}
