import type { ReviewHold } from '../../shared/api/types'
import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
const wasm = new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href
const loader = new URL('../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', import.meta.url).href

// Fixed 640px ONNX export of the worker's holds.pt. Both output classes are wall features.
const SIZE = 640
type Box = ReviewHold['bbox']
type Detection = { box: Box; score: number }
let detector: Promise<InferenceSession> | undefined

function session() {
  env.wasm.numThreads = 1
  env.wasm.wasmPaths = { wasm, mjs: loader }
  detector ??= InferenceSession.create('/models/holds.onnx', { executionProviders: ['wasm'] })
    .catch(() => {
      detector = undefined
      throw new Error('Не удалось загрузить детектор зацепок. Проверь соединение и открой видео ещё раз.')
    })
  return detector
}

function overlap(a: Box, b: Box) {
  const intersection = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
    * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  const area = (box: Box) => (box[2] - box[0]) * (box[3] - box[1])
  return intersection / (area(a) + area(b) - intersection)
}

function holdColor(pixels: ImageData, [left, top, right, bottom]: Box) {
  const counts = new Map<string, number>()
  const width = right - left, height = bottom - top
  for (let y = Math.ceil(top); y < bottom; y++) {
    for (let x = Math.ceil(left); x < right; x++) {
      const radius = ((x - left) / width - .5) ** 2 + ((y - top) / height - .5) ** 2
      if (radius > .18) continue
      const i = 4 * (y * pixels.width + x)
      const [r, g, b] = [pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]]
      const high = Math.max(r, g, b), low = Math.min(r, g, b), range = high - low
      let color: string
      if (high < 52) color = 'black'
      else if (range / high < .23) color = high > 175 ? 'white' : 'gray'
      else {
        const sector = high === r ? (g - b) / range : high === g ? 2 + (b - r) / range : 4 + (r - g) / range
        const hue = (sector * 60 + 360) % 360
        color = hue < 12 || hue >= 344 ? 'red' : hue < 38 ? 'orange' : hue < 73 ? 'yellow'
          : hue < 168 ? 'green' : hue < 201 ? 'cyan' : hue < 262 ? 'blue' : hue < 310 ? 'purple' : 'pink'
      }
      counts.set(color, (counts.get(color) ?? 0) + (1 - 3 * radius))
    }
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1])
  return ranked.length && ranked[0][1] > 1.15 * (ranked[1]?.[1] ?? 0) ? ranked[0][0] : 'unknown'
}

// Trace the strongest colour transition on each ray in box-local coordinates.
function outline(image: ImageData, [left, top, right, bottom]: Box) {
  const width = right - left, height = bottom - top
  function channel(x: number, y: number, c: number) {
    const col = Math.min(image.width - 1, Math.max(0, Math.floor(left + x * width)))
    const row = Math.min(image.height - 1, Math.max(0, Math.floor(top + y * height)))
    return image.data[(row * image.width + col) * 4 + c]
  }
  const rays = Array.from({ length: 32 }, (_, i) => {
    const angle = i * Math.PI / 16
    const x = Math.cos(angle), y = Math.sin(angle)
    const limit = .5 / Math.max(Math.abs(x), Math.abs(y))
    const step = Math.min(.13, 1 / Math.hypot(x * width, y * height))
    let radius = .48, best = 30
    for (let r = .22; r <= limit; r += step / 2) {
      let contrast = 0
      for (let c = 0; c < 3; c++) {
        const inner = channel(.5 + x * (r - step), .5 + y * (r - step), c)
        const outer = channel(.5 + x * (r + step), .5 + y * (r + step), c)
        contrast += Math.abs(inner - outer)
      }
      const score = contrast - 140 * Math.abs(r - .48)
      if (score > best) { best = score; radius = r }
    }
    return { x, y, radius }
  })
  return rays.map(({ x, y, radius }, i): [number, number] => {
    const smooth = (rays[(i + 31) % 32].radius + 2 * radius + rays[(i + 1) % 32].radius) / 4
    return [Math.max(0, Math.min(1, .5 + x * smooth)), Math.max(0, Math.min(1, .5 + y * smooth))]
  })
}

type Input = { pixels: ImageData; w: number; h: number; dx: number; dy: number }

async function infer({ pixels, w, h, dx, dy }: Input) {
  const model = await session()
  const plane = SIZE * SIZE
  const rgb = new Float32Array(3 * plane)
  for (let i = 0; i < plane; i++) {
    rgb[i] = pixels.data[4 * i] / 255
    rgb[i + plane] = pixels.data[4 * i + 1] / 255
    rgb[i + 2 * plane] = pixels.data[4 * i + 2] / 255
  }
  const input = new Tensor('float32', rgb, [1, 3, SIZE, SIZE])
  const output = await model.run({ [model.inputNames[0]]: input }).finally(() => input.dispose())
  const prediction = output[model.outputNames[0]]
  try {
    const data = prediction.data as Float32Array
    const n = prediction.dims[2]
    const candidates: Detection[] = []
    for (let i = 0; i < n; i++) {
      const score = Math.max(data[4 * n + i], data[5 * n + i])
      if (score < .25) continue
      const x = data[i], y = data[n + i], rx = data[2 * n + i] / 2, ry = data[3 * n + i] / 2
      const box: Box = [Math.max(dx, x - rx), Math.max(dy, y - ry), Math.min(dx + w, x + rx), Math.min(dy + h, y + ry)]
      if (box[2] - box[0] >= 2 && box[3] - box[1] >= 2) candidates.push({ box, score })
    }
    const kept: Detection[] = []
    for (const item of candidates.sort((a, b) => b.score - a.score)) {
      if (!kept.some(other => overlap(item.box, other.box) > .35)) kept.push(item)
      if (kept.length === 600) break
    }
    const holds = kept.map(({ box }, i): ReviewHold => {
      const [left, top, right, bottom] = box
      const bbox: Box = [(left - dx) / w, (top - dy) / h, (right - dx) / w, (bottom - dy) / h]
      const polygon = outline(pixels, box).map(([x, y]): [number, number] => [
        Math.min(bbox[2], bbox[0] + x * (bbox[2] - bbox[0])),
        Math.min(bbox[3], bbox[1] + y * (bbox[3] - bbox[1])),
      ])
      return { id: 'h' + (i + 1), color: holdColor(pixels, box), bbox, polygon }
    })
    const strong = kept.filter(item => item.score >= .5)
    const spread = (axis: 0 | 1) => {
      const centers = strong.map(({ box }) => (box[axis] + box[axis + 2]) / 2)
      return Math.max(...centers) - Math.min(...centers)
    }
    return { holds, isWall: strong.length >= 3 && (spread(0) > .16 * w || spread(1) > .16 * h) }
  } finally { prediction.dispose() }
}

self.onmessage = async ({ data }: MessageEvent<Input & { id: number }>) => {
  try {
    self.postMessage({ id: data.id, result: await infer(data) })
  } catch {
    self.postMessage({ id: data.id, error: true })
  }
}
