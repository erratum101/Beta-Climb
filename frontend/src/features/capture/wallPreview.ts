import type { ReviewHold } from '../../shared/api/types'
import { detectWall } from './wallDetector'
import { seekFrame } from './videoFrame'

export type WallPreview = {
  image: Blob
  width: number
  height: number
  holds: ReviewHold[]
  suggested: string[]
}

type Landmark = { x: number; y: number; z: number; visibility: number }
type Live = () => boolean

async function frameAt(video: HTMLVideoElement, time: number, live: Live, canvas = document.createElement('canvas')) {
  await seekFrame(video, time, live)
  if (!live()) throw new DOMException('Cancelled', 'AbortError')
  const scale = Math.min(1, 1100 / Math.max(video.videoWidth, video.videoHeight))
  const width = Math.max(1, Math.round(video.videoWidth * scale))
  const height = Math.max(1, Math.round(video.videoHeight * scale))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(video, 0, 0, width, height)
  return canvas
}

type CheckedFrame = {
  frame: HTMLCanvasElement
  holds?: ReviewHold[]
}

export type VideoCheck = {
  first: CheckedFrame
  background?: CheckedFrame
  backgroundIndex: number | null
  rejection: string
}

function thumbnail(frame: HTMLCanvasElement) {
  const canvas = document.createElement('canvas')
  canvas.width = 180
  canvas.height = Math.round(frame.height * canvas.width / frame.width)
  canvas.getContext('2d')!.drawImage(frame, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', .75)
}

// Draft JPEGs stack three full-resolution frames in chronological order.
async function draftFrames(sheet: Blob, videoWidth: number, videoHeight: number) {
  const url = URL.createObjectURL(sheet)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const width = image.naturalWidth
    const height = image.naturalHeight / 3
    // On mobile the video dimensions may still be zero at loadedmetadata.
    if (!Number.isInteger(height) || (videoWidth && videoHeight && (width !== videoWidth || height !== videoHeight))) {
      throw new Error('Не удалось получить три контрольных кадра. Выбери видео заново.')
    }
    const scale = Math.min(1, 1100 / Math.max(width, height))
    return [0, 1, 2].map(index => {
      const frame = document.createElement('canvas')
      frame.width = Math.max(1, Math.round(width * scale))
      frame.height = Math.max(1, Math.round(height * scale))
      frame.getContext('2d', { willReadFrequently: true })!.drawImage(
        image, 0, index * height, width, height, 0, 0, frame.width, frame.height,
      )
      return frame
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function checkClimbingVideo(
  sheet: Blob, width: number, height: number, live: Live, update: (images: string[]) => void,
  onChecked?: (count: number) => void,
  restoredBackground?: number | null,
): Promise<VideoCheck> {
  const frames = await draftFrames(sheet, width, height)
  if (!live()) throw new DOMException('Cancelled', 'AbortError')
  update(frames.map(thumbnail))

  // A previously accepted draft only needs its frames rehydrated. Detect
  // holds on demand when the user confirms the selected interval.
  if (restoredBackground !== undefined) {
    return {
      first: { frame: frames[0] },
      background: restoredBackground === null ? undefined : { frame: frames[restoredBackground] },
      backgroundIndex: restoredBackground,
      rejection: '',
    }
  }

  const { openPose } = await import('./wallPose')
  const pose = await openPose()
  try {
    const checks = []
    for (const frame of frames) {
      if (!live()) throw new DOMException('Cancelled', 'AbortError')
      const wall = await detectWall(frame)
      const person = pose.detect(frame).landmarks.some(points => personArea(points) > .001)
      checks.push({ frame, ...wall, person })
      onChecked?.(checks.length)
    }
    const first = checks[0]
    if (checks.some(check => check.isWall && check.person)) {
      // Only use the unobstructed view for contact evidence, never as the review image.
      const background = checks.filter(check => check.isWall && !check.person)
        .sort((a, b) => b.holds.length - a.holds.length)[0]
      return { first, background, backgroundIndex: background ? checks.indexOf(background) : null, rejection: '' }
    }

    const missing = []
    if (!checks.some(check => check.isWall)) missing.push('стены скалодрома с зацепками')
    if (!checks.some(check => check.person)) missing.push('скалолаза')
    const rejection = missing.length
      ? 'На проверенных кадрах не видно ' + missing.join(' и ') + '.'
      : 'Скалолаз и стена с зацепками должны быть видны в одном кадре.'
    return { first, rejection, backgroundIndex: null }
  } finally {
    pose.close()
  }
}

function signature(frame: HTMLCanvasElement) {
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 24
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(frame, 0, 0, 32, 24)
  const pixels = ctx.getImageData(0, 0, 32, 24).data
  return Uint8Array.from({ length: 32 * 24 }, (_, i) =>
    (.299 * pixels[4 * i] + .587 * pixels[4 * i + 1] + .114 * pixels[4 * i + 2]))
}

function difference(a: Uint8Array, b: Uint8Array) {
  let changed = 0
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 25) changed++
  return changed / a.length
}

function personArea(points: Landmark[]) {
  const visible = points.filter(p => p.visibility >= .45)
  if (!visible.length) return 0
  const span = (values: number[]) => Math.max(0, Math.min(1, Math.max(...values)) - Math.max(0, Math.min(...values)))
  return span(visible.map(p => p.x)) * span(visible.map(p => p.y))
}

function pixels(frame: HTMLCanvasElement) {
  return frame.getContext('2d')!.getImageData(0, 0, frame.width, frame.height)
}

function covered(box: ReviewHold['bbox'], current: ImageData, background: ImageData) {
  let different = 0
  for (const u of [.25, .375, .5, .625, .75]) {
    for (const v of [.25, .375, .5, .625, .75]) {
      const x = Math.floor((box[0] + u * (box[2] - box[0])) * current.width)
      const y = Math.floor((box[1] + v * (box[3] - box[1])) * current.height)
      const i = 4 * (y * current.width + x)
      if ([0, 1, 2].some(c => Math.abs(current.data[i + c] - background.data[i + c]) > 40)) different++
    }
  }
  return different / 25
}

function touches(points: Landmark[], holds: ReviewHold[], current: ImageData, background: ImageData) {
  const { width, height } = current
  const torso = Math.hypot((points[11].x - points[23].x) * width, (points[11].y - points[23].y) * height)
  // The main contact analysis allows 0.28 torso lengths for landmark error.
  const reach = Math.min(40, Math.max(4, .28 * torso))
  return [19, 20, 31, 32].map(index => {
    const point = points[index]
    const root = points[index - 8]
    // A limb pointing towards the camera can pass over a hold in 2D while the climber is on the mat.
    if (point.visibility < .08 || (point.z - root.z) * width < -.1 * torso) return undefined
    const near = holds.map(hold => {
      const [x1, y1, x2, y2] = hold.bbox
      const edge = Math.hypot(Math.max(0, x1 - point.x, point.x - x2) * width,
        Math.max(0, y1 - point.y, point.y - y2) * height)
      const center = Math.hypot((point.x - (x1 + x2) / 2) * width, (point.y - (y1 + y2) / 2) * height)
      return { hold, edge, center }
    }).filter(h => h.edge <= reach)
      .map(h => ({ ...h, cover: covered(h.hold.bbox, current, background) }))
      .filter(h => h.cover >= .36)
      .sort((a, b) => (a.edge + .35 * a.center - .05 * torso * a.cover) - (b.edge + .35 * b.center - .05 * torso * b.cover))
    return near[0]?.hold
  })
}

function colorOnFirstFrame(contact: ReviewHold, firstHolds: ReviewHold[]) {
  // A small camera shift or a change in lighting can change a detection's ID and colour.
  const [left, top, right, bottom] = contact.bbox
  const area = (right - left) * (bottom - top)
  let best = .4
  let color = contact.color
  for (const hold of firstHolds) {
    const [x1, y1, x2, y2] = hold.bbox
    const intersection = Math.max(0, Math.min(right, x2) - Math.max(left, x1))
      * Math.max(0, Math.min(bottom, y2) - Math.max(top, y1))
    const overlap = intersection / (area + (x2 - x1) * (y2 - y1) - intersection)
    if (overlap > best && hold.color !== 'unknown') {
      best = overlap
      color = hold.color
    }
  }
  return color
}

async function firstContact(
  video: HTMLVideoElement, start: number, end: number, live: Live,
  frame: HTMLCanvasElement, holds: ReviewHold[], clear?: CheckedFrame,
) {
  const { openPose } = await import('./wallPose')
  const pose = await openPose()
  try {
    const reference = signature(frame)
    const useClear = clear && difference(signature(clear.frame), reference) < .25
    const background = pixels(useClear ? clear.frame : frame)
    const candidates = useClear ? clear.holds ?? (await detectWall(clear.frame)).holds : holds
    const history: (ReviewHold | undefined)[][] = []
    const scratch = document.createElement('canvas')
    await pose.setOptions({ runningMode: 'VIDEO' })

    // Require sustained contact so a hand moving past a hold does not pick the route.
    for (let t = start; t < end; t += .22) {
      if (!live()) throw new DOMException('Cancelled', 'AbortError')
      const sample = t === start ? frame : await frameAt(video, t, live, scratch)
      const people = pose.detectForVideo(sample, Math.round(1000 * (t - start)) + 1).landmarks
      const aligned = people.length === 1 && difference(signature(sample), reference) < .42
      const current = aligned ? touches(people[0], candidates, pixels(sample), background) : []
      history.push(current)
      if (history.length > 4) history.shift()
      const stable = current.map((hold, i) => {
        if (!hold) return
        const sameLimb = history.filter(row => row[i]?.id === hold.id).length
        const onHold = (h?: ReviewHold) => h?.id === hold.id
        if (sameLimb >= 3 || (sameLimb >= 2 && history.some(row => row.filter(onHold).length >= 2)
          && history.filter(row => row.some(onHold)).length >= 3)) {
          const color = useClear ? colorOnFirstFrame(hold, holds) : hold.color
          if (color !== 'unknown') return color
        }
      })
      const hands = stable.slice(0, 2).filter(Boolean)
      const colors = new Set(hands.length ? hands : stable.filter(Boolean))
      if (colors.size === 1) return colors.values().next().value
    }
  } finally {
    pose.close()
  }
}

export async function recognizeClip(
  video: HTMLVideoElement, start: number, end: number, live: Live, check: VideoCheck,
  onMapped?: (preview: WallPreview) => void,
): Promise<WallPreview> {
  const frame = start === 0 ? check.first.frame : await frameAt(video, start, live)
  const holds = start === 0 && check.first.holds ? check.first.holds : (await detectWall(frame)).holds
  if (!holds.length) {
    throw new Error('В начале фрагмента не видно зацепок. Передвинь левую границу к кадру со стеной.')
  }
  const image = await new Promise<Blob | null>(resolve => frame.toBlob(resolve, 'image/jpeg', .93))
  if (!image) throw new Error('Не удалось сохранить первый кадр.')
  const mapped: WallPreview = { image, width: frame.width, height: frame.height, holds, suggested: [] }
  if (!live()) throw new DOMException('Cancelled', 'AbortError')
  onMapped?.(mapped)
  let color: string | undefined
  try {
    color = await firstContact(video, start, end, live, frame, holds, check.background)
  } catch (reason) {
    // Movement tracking is optional once the first frame and its contours are available.
    if (!live()) throw reason
  }
  return { ...mapped, suggested: holds.filter(hold => hold.color === color).map(hold => hold.id) }
}
