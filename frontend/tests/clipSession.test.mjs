import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearClipSession, readClipSession, saveClipSession } from '../src/features/capture/clipSession.ts'

const draft = {
  draftId: 'draft-1', idempotencyKey: 'key-1', href: '/attempt/new?wall=w1',
  expiresAt: Date.now() + 60_000, start: 2, end: 8, position: 4.5, backgroundIndex: 0,
}

function setup(t) {
  const data = new Map([['beta-climb.profile-id', 'a']])
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
}

test('a saved clip belongs to the current profile and the exact screen', t => {
  setup(t)
  saveClipSession(draft)
  assert.equal(readClipSession('/attempt/new?wall=w2'), null)
  localStorage.setItem('beta-climb.profile-id', 'b')
  assert.equal(readClipSession(draft.href), null)
  localStorage.setItem('beta-climb.profile-id', 'a')
  assert.deepEqual(readClipSession(draft.href), draft)
})

test('the tab overlay restores the latest position until cancelled', t => {
  setup(t)
  const session = { ...draft, href: '/home', backgroundIndex: null }
  saveClipSession(session)
  saveClipSession({ ...session, position: 6 })
  assert.deepEqual(readClipSession('/home'), { ...session, position: 6 })
  clearClipSession()
  assert.equal(readClipSession('/home'), null)
})

test('expired or invalid drafts do not reopen the editor', t => {
  setup(t)
  for (const change of [{ expiresAt: Date.now() - 1 }, { start: 10 }, { position: NaN }, { backgroundIndex: 3 }]) {
    saveClipSession({ ...draft, ...change })
    assert.equal(readClipSession(draft.href), null)
  }
})
