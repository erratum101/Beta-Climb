import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFrameDetector, createStillnessDetector, requestMotionAccess } from '../src/features/capture/phoneMotion.ts'

test('without sensors the preview must settle, even after several seconds of motion', () => {
  const still = createFrameDetector()
  const dark = new Uint8ClampedArray(100 * 4)
  const light = dark.map(() => 200)
  for (let t = 0; t <= 4000; t += 200) assert.equal(still(t % 400 ? light : dark, t), false)
  for (let t = 4200; t < 5200; t += 200) assert.equal(still(dark, t), false)
  const person = dark.slice()
  person.fill(255, 0, 20)
  assert.equal(still(person, 5200), true)
  assert.equal(still(light, 5400), false)
  assert.equal(still(light, 8200), false)
})

const quiet = { acceleration: { x: 0.02, y: -0.01, z: 0.04 } }

test('requires sustained stillness after opening, shaking and rotating', () => {
  const still = createStillnessDetector()
  for (let t = 0; t < 1200; t += 100) assert.equal(still(quiet, t), false)
  assert.equal(still(quiet, 1200), true)
  assert.equal(still({ acceleration: { x: 0.8, y: 0, z: 0 } }, 1300), false)
  for (let t = 1400; t < 2500; t += 100) assert.equal(still(quiet, t), false)
  assert.equal(still(quiet, 2500), true)
  assert.equal(still({ ...quiet, rotationRate: { alpha: 0, beta: 0, gamma: -6 } }, 2600), false)
})

test('gravity-only samples allow any fixed angle and detect gradual tilt', () => {
  const still = createStillnessDetector()
  const tilted = x => ({ accelerationIncludingGravity: { x, y: -9.8, z: 0 } })
  for (let t = 0; t <= 1200; t += 200) assert.equal(still(tilted(0), t), t === 1200)
  assert.equal(still(tilted(0.2), 1400), true)
  assert.equal(still(tilted(0.4), 1600), true)
  assert.equal(still(tilted(0.6), 1800), false)
})

test('missing samples and time in the background do not count as stillness', () => {
  const still = createStillnessDetector()
  assert.equal(still(quiet, 0), false)
  assert.equal(still({ acceleration: { x: null, y: null, z: null } }, 1500), undefined)
  assert.equal(still(quiet, 3000), false)
})

test('motion access handles unavailable sensors and permission prompts', async t => {
  globalThis.window = {}
  t.after(() => { delete globalThis.window })
  assert.equal(await requestMotionAccess(), false)
  window.DeviceMotionEvent = {}
  assert.equal(await requestMotionAccess(), true)
  for (const result of ['granted', 'denied']) {
    window.DeviceMotionEvent.requestPermission = async () => result
    assert.equal(await requestMotionAccess(), result === 'granted')
  }
  window.DeviceMotionEvent.requestPermission = async () => { throw new Error('blocked') }
  assert.equal(await requestMotionAccess(), false)
})
