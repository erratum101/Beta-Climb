import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarMonth, climbingScore, duration, summary, trainingPeriod } from '../src/features/community/statistics.ts'

const attempt = (at, result = 'unknown') => ({
  createdAt: at.toISOString(),
  durationSec: 15,
  result,
})

test('Calendar starts on Monday and handles leap days and year boundaries', () => {
  const feb = calendarMonth(new Date(2024, 2, 31), -1)
  assert.equal(feb.firstColumn, 4)
  assert.equal(feb.dates.length, 29)
  assert.equal(feb.dates.at(-1).getDate(), 29)
  const dec = calendarMonth(new Date(2025, 0, 1), -1)
  assert.equal(dec.first.getFullYear(), 2024)
  assert.equal(dec.firstColumn, 7)
  assert.equal(calendarMonth(new Date(2024, 0, 1), 0).firstColumn, 1)
})

test('Day view separates yesterday and groups today by local hour', () => {
  const now = new Date(2026, 0, 1, 13, 30)
  const { buckets, previous, labels } = trainingPeriod([
    attempt(now), attempt(new Date(2026, 0, 1, 0, 15)), attempt(new Date(2025, 11, 31, 23, 58)),
  ], 'day', now)
  assert.equal(previous.length, 1)
  assert.equal(labels[13], '13:00')
  assert.equal(buckets[0].length, 1)
  assert.equal(buckets[13].length, 1)
})

test('Unscored attempts count towards volume but never lower the send rate', () => {
  const day = new Date(2026, 0, 3)
  const data = ['sent', 'sent', 'unknown', 'failed'].map(result => attempt(day, result))
  assert.deepEqual(summary(data), { days: 1, seconds: 60, sent: 2, failed: 1, unknown: 1, rate: '67%' })
  assert.equal(summary([attempt(day)]).rate, '—')
  assert.equal(summary([]).rate, '—')
  assert.equal(duration(60), '1 мин')
  assert.equal(duration(3690), '1 ч 1 мин')
})

test('Local midnight separates training days and the previous week', () => {
  const now = new Date(2026, 2, 31, 12)
  const data = [attempt(now), attempt(new Date(2026, 2, 25)), attempt(new Date(2026, 2, 24, 23, 59))]
  const { buckets, previous } = trainingPeriod(data, 'week', now)
  assert.deepEqual(buckets.map(items => items.length), [1, 0, 0, 0, 0, 0, 1])
  assert.equal(previous.length, 1)
  assert.equal(summary(data).days, 3)
})

test('The monthly chart includes February even when viewed on March 31', () => {
  const now = new Date(2026, 2, 31, 12)
  const data = [attempt(now), attempt(new Date(2026, 1, 28)), attempt(new Date(2025, 2, 31))]
  const { buckets, previous } = trainingPeriod(data, 'year', now)
  assert.deepEqual(buckets.slice(-2).map(items => items.length), [1, 1])
  assert.equal(previous.length, 1)
  assert.deepEqual(trainingPeriod([], 'month', now).data, [])
})

test('Score rewards completing a project once and excludes unscored attempts', () => {
  const items = ['failed', 'sent', 'sent', 'failed', 'unknown'].map((result, id) => ({
    ...attempt(new Date(), result), id: String(id),
  }))
  const links = { 0: 'a', 1: 'a', 2: 'a', 3: 'b', 4: 'c' }
  assert.deepEqual(climbingScore(items, links), {
    score: 50, level: 2, sent: 2, known: 4, routes: 2, completed: 1,
  })
  assert.equal(climbingScore(items.slice(0, 2), links).score, 70)
  assert.equal(climbingScore(items.slice(0, 2), {}).score, 50)
})

test('Zero, maximum and missing scores have different levels', () => {
  const result = status => climbingScore([attempt(new Date(), status)], {})
  assert.equal(result('failed').score, 0)
  assert.equal(result('failed').level, 0)
  assert.equal(result('sent').score, 100)
  assert.equal(result('sent').level, 4)
  assert.equal(result('unknown').score, null)
  assert.equal(climbingScore([], {}).level, -1)
})
