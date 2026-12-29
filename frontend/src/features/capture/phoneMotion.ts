const STILL_MS = 1200
const MAX_SAMPLE_GAP_MS = 500
const ACCELERATION_LIMIT = 0.35 // m/s²
const ROTATION_LIMIT = 3 // degrees/s

type Sample = Pick<DeviceMotionEvent, 'acceleration' | 'accelerationIncludingGravity' | 'rotationRate'>
type Vector = [number, number, number]

function vector(x?: number | null, y?: number | null, z?: number | null): Vector | undefined {
  if (x != null && y != null && z != null && [x, y, z].every(Number.isFinite)) return [x, y, z]
}

// Keep the gravity reference fixed during quiet periods so slow tilts accumulate.
export function createStillnessDetector() {
  let reference: Vector | undefined
  let previous = -Infinity
  let quietSince = 0

  return (sample: Sample, now: number): boolean | undefined => {
    const { acceleration: a, accelerationIncludingGravity: g, rotationRate: r } = sample
    const linear = vector(a?.x, a?.y, a?.z)
    const gravity = vector(g?.x, g?.y, g?.z)
    const rotation = vector(r?.alpha, r?.beta, r?.gamma)
    if (!linear && !gravity && !rotation) return undefined

    if (now - previous > MAX_SAMPLE_GAP_MS) {
      quietSince = now
      reference = gravity
    }
    previous = now
    reference ??= gravity
    if ((linear && Math.hypot(...linear) > ACCELERATION_LIMIT)
      || (rotation && Math.hypot(...rotation) > ROTATION_LIMIT)
      || (gravity && reference && Math.hypot(
        gravity[0] - reference[0], gravity[1] - reference[1], gravity[2] - reference[2],
      ) > 0.45)) {
      quietSince = now
      reference = gravity
    }
    return now - quietSince >= STILL_MS
  }
}

// Compare the whole view against a fixed frame. Small moving subjects and
// sensor noise should not count as a camera movement.
export function createFrameDetector() {
  let reference: Uint8ClampedArray | undefined
  let previous = -Infinity
  let quietSince = 0
  return (pixels: Uint8ClampedArray, now: number) => {
    let changed = 0
    if (reference) {
      for (let i = 0; i < pixels.length; i += 4) {
        const difference = Math.abs(pixels[i] - reference[i])
          + Math.abs(pixels[i + 1] - reference[i + 1])
          + Math.abs(pixels[i + 2] - reference[i + 2])
        if (difference > 60) changed++
      }
    }
    if (!reference || now - previous > MAX_SAMPLE_GAP_MS || changed > pixels.length / 4 * 0.12) {
      reference = pixels
      quietSince = now
    }
    previous = now
    return now - quietSince >= STILL_MS
  }
}

export function watchStillness(video: HTMLVideoElement, sensors: boolean, update: (still: boolean) => void) {
  const detectMotion = createStillnessDetector()
  const detectFrame = createFrameDetector()
  let lastMotion = sensors ? performance.now() : -Infinity
  let lastFrame = -1
  let context: CanvasRenderingContext2D | null = null
  function onMotion(event: DeviceMotionEvent) {
    const now = performance.now()
    const still = detectMotion(event, now)
    if (still === undefined) return
    lastMotion = now
    update(still)
  }
  // Some devices expose DeviceMotionEvent but send no usable readings.
  const timer = window.setInterval(() => {
    const now = performance.now()
    if (now - lastMotion <= MAX_SAMPLE_GAP_MS) return
    if (!context) {
      const canvas = document.createElement('canvas')
      canvas.width = 48
      canvas.height = 36
      context = canvas.getContext('2d', { willReadFrequently: true })
    }
    if (!context || video.readyState < 2 || lastFrame === video.currentTime) {
      update(false)
      return
    }
    lastFrame = video.currentTime
    context.drawImage(video, 0, 0, 48, 36)
    update(detectFrame(context.getImageData(0, 0, 48, 36).data, now))
  }, 150)
  if (sensors) window.addEventListener('devicemotion', onMotion)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('devicemotion', onMotion)
  }
}

// Safari requires the permission request to originate in the camera button's click.
export async function requestMotionAccess() {
  const motion = window.DeviceMotionEvent as typeof DeviceMotionEvent & {
    requestPermission?: () => Promise<PermissionState>
  }
  try {
    return !!motion && (!motion.requestPermission || await motion.requestPermission() === 'granted')
  } catch {
    return false
  }
}
