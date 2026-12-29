import type { ReviewHold } from '../../shared/api/types'

type Result = { holds: ReviewHold[]; isWall: boolean }
const SIZE = 640
let worker: Worker | undefined
let sequence = 0

export async function detectWall(frame: HTMLCanvasElement): Promise<Result> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const scale = SIZE / Math.max(frame.width, frame.height)
  const w = Math.round(frame.width * scale), h = Math.round(frame.height * scale)
  const dx = Math.floor((SIZE - w) / 2), dy = Math.floor((SIZE - h) / 2)
  ctx.fillStyle = '#727272'
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.drawImage(frame, dx, dy, w, h)
  const pixels = ctx.getImageData(0, 0, SIZE, SIZE)
  const starting = !worker
  worker ??= new Worker(new URL('./wallInference.worker.ts', import.meta.url), { type: 'module' })
  const instance = worker
  const id = ++sequence
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      instance.removeEventListener('message', onMessage)
      instance.removeEventListener('error', fail)
    }
    const fail = () => {
      cleanup()
      instance.terminate()
      if (worker === instance) worker = undefined
      reject(new Error('Не удалось запустить поиск зацепок. Повтори попытку.'))
    }
    const onMessage = (event: MessageEvent<{ id: number; result: Result; error?: boolean }>) => {
      if (event.data.id !== id) return
      if (event.data.error) return fail()
      cleanup()
      resolve(event.data.result)
    }
    // The first request also downloads the WASM runtime and the detection model.
    const timer = window.setTimeout(fail, starting ? 90000 : 18000)
    instance.addEventListener('error', fail)
    instance.addEventListener('message', onMessage)
    instance.postMessage({ id, pixels, w, h, dx, dy }, [pixels.data.buffer])
  })
}
