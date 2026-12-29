import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seekFrame } from '../src/features/capture/videoFrame.ts'

function player() {
  return Object.assign(new EventTarget(), {
    currentTime: 0, duration: 10, readyState: 1, seeking: false,
    videoWidth: 720, videoHeight: 1280, pause() {},
  })
}

test('decoder can become ready after seeked without another loadeddata', async () => {
  const video = player()
  const result = seekFrame(video, 5, () => true)
  video.dispatchEvent(new Event('seeked'))
  await Promise.resolve()
  video.readyState = 2
  await result
  assert.equal(video.currentTime, 5)
})

test('a stalled final seek retries earlier in the video', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const video = player()
  const result = seekFrame(video, 9.75, () => true)
  t.mock.timers.tick(5000)
  await Promise.resolve()
  assert.ok(video.currentTime < 9.75 && video.currentTime > 9)
  video.readyState = 2
  video.dispatchEvent(new Event('seeked'))
  await result
})

test('cancelling the check stops further seeks', async () => {
  const video = player()
  let live = true
  const result = seekFrame(video, 5, () => live)
  live = false
  video.dispatchEvent(new Event('seeked'))
  await assert.rejects(result, { name: 'AbortError' })
  assert.equal(video.currentTime, 5)
})

test('a muted metadata-only preview can require playback before decoding', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const video = player()
  video.muted = true
  video.play = async () => { video.paused = false; video.readyState = 2 }
  video.pause = () => { video.paused = true }
  const result = seekFrame(video, .03, () => true)
  t.mock.timers.tick(5000)
  await new Promise(resolve => setImmediate(resolve))
  video.dispatchEvent(new Event('seeked'))
  await result
  assert.equal(video.paused, true)
  assert.ok(video.currentTime > .03)
})
