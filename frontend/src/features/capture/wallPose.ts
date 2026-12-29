import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
const loader = new URL('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js', import.meta.url).href
const binary = new URL('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', import.meta.url).href
const basicLoader = new URL('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js', import.meta.url).href
const basicBinary = new URL('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm', import.meta.url).href

export async function openPose() {
  const simd = await FilesetResolver.isSimdSupported()
  return PoseLandmarker.createFromOptions({
    wasmLoaderPath: simd ? loader : basicLoader,
    wasmBinaryPath: simd ? binary : basicBinary,
  }, {
    baseOptions: { modelAssetPath: '/models/pose-lite.task' },
    runningMode: 'IMAGE',
    numPoses: 2,
  })
}
