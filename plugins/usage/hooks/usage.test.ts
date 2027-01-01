import { describe, expect, test } from 'claude-code/testing'
import type { UsageWindow } from '../types'
import {
  ageText,
  fromRateLimits,
  hasReset,
  level,
  lineText,
  mergeReadings,
  parseAppUsage,
  percentText,
  resetText,
  toReading,
} from './usage'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// Built from local parts so the expectations hold in any time zone. 2027-01-01 is a Friday.
const local = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const NOW = local(1, 12, 1)
const iso = (ms: number) => new Date(ms).toISOString()

const win = (id: string, over: Partial<UsageWindow> = {}): UsageWindow => ({
  id,
  label: id,
  short: id,
  percent: 10,
  seenAt: NOW,
  ...over,
})

const app = (windows: unknown, status = 'ok') => JSON.stringify({ plan: { status, plan: 'Max', windows }, context: {} })

describe('parseAppUsage', () => {
  test('maps the app labels', () => {
    const result = parseAppUsage(
      app([
        { label: '5-hour limit', percentUsed: 34, resetsAt: '2027-01-01T12:40:00.000Z', resetsIn: '1h 45m' },
        { label: 'Weekly · all models', percentUsed: 87 },
        { label: 'Weekly · Fable', percentUsed: 40 },
      ]),
      NOW,
    )
    expect(result).toEqual({
      windows: [
        { id: 'five_hour', label: '5-hour', short: '5h', percent: 34, resetsAt: '2027-01-01T12:40:00.000Z', seenAt: NOW },
        { id: 'seven_day', label: 'Weekly', short: '7d', percent: 87, seenAt: NOW },
        { id: 'seven_day:fable', label: 'Weekly · Fable', short: 'Fable', percent: 40, seenAt: NOW },
      ],
    })
  })

  test('skips unknown labels and bad entries', () => {
    const result = parseAppUsage(
      app([
        null,
        7,
        { percentUsed: 1 },
        { label: 'Monthly', percentUsed: 1 },
        { label: '5-hour limit', percentUsed: '34' },
        { label: 'Weekly · all models', percentUsed: null },
        { label: 'Weekly · Opus', percentUsed: 0 },
      ]),
      NOW,
    )
    expect(result).toEqual({
      windows: [{ id: 'seven_day:opus', label: 'Weekly · Opus', short: 'Opus', percent: 0, seenAt: NOW }],
    })
  })

  test('gives a problem instead of throwing', () => {
    const inputs = [
      '',
      '{',
      'null',
      '[]',
      '{}',
      '{"plan":3}',
      app('no'),
      app([], 'odd'),
      app([]),
      app([{ label: 'Monthly', percentUsed: 1 }]),
      app([], 'not_applicable'),
      app([], 'unavailable'),
    ]
    for (const text of inputs) {
      expect(parseAppUsage(text, NOW)).toEqual({ problem: expect.any(String) })
    }
  })

  test('includes the note when unavailable, only if it is a string', () => {
    const of = (note: unknown) => parseAppUsage(JSON.stringify({ plan: { status: 'unavailable', note } }), NOW)
    expect(of('Try later.')).toEqual({ problem: 'Plan usage is unavailable. Try later.' })
    expect(of(5)).toEqual({ problem: 'Plan usage is unavailable.' })
  })
})

describe('fromRateLimits', () => {
  test('keeps five_hour and seven_day only', () => {
    expect(
      fromRateLimits(
        [
          { kind: 'five_hour', percentUsed: 23.5, resetsAt: iso(NOW + HOUR) },
          { kind: 'seven_day', percentUsed: 7 },
          { kind: 'spend_limit', percentUsed: 110 },
        ],
        NOW,
      ),
    ).toEqual([
      { id: 'five_hour', label: '5-hour', short: '5h', percent: 23.5, resetsAt: iso(NOW + HOUR), seenAt: NOW },
      { id: 'seven_day', label: 'Weekly', short: '7d', percent: 7, seenAt: NOW },
    ])
    expect(fromRateLimits([], NOW)).toEqual([])
  })
})

describe('mergeReadings', () => {
  const of = (listedAt: number, ...windows: ReturnType<typeof win>[]) => ({ listedAt, windows })

  test('newer wins, a tie goes to fresh, and limits keep their order', () => {
    const merged = mergeReadings(
      of(0, win('seven_day:fable', { seenAt: 5 }), win('five_hour', { seenAt: 9, percent: 1 })),
      of(0, win('seven_day', { seenAt: 5 }), win('five_hour', { seenAt: 8, percent: 2 })),
    )
    expect(merged.windows.map(w => w.id)).toEqual(['five_hour', 'seven_day', 'seven_day:fable'])
    expect(merged.windows[0]?.percent).toBe(1)
    const tie = mergeReadings(of(0, win('a', { seenAt: 5, percent: 1 })), of(0, win('a', { seenAt: 5, percent: 2 })))
    expect(tie.windows[0]?.percent).toBe(2)
  })

  test('a limit older than the complete list is dropped, in either order', () => {
    const old = of(5, win('a', { seenAt: 5 }), win('b', { seenAt: 5 }))
    const fresh = of(9, win('a', { seenAt: 9 }))
    expect(mergeReadings(old, fresh).windows.map(w => w.id)).toEqual(['a'])
    expect(mergeReadings(fresh, old).windows.map(w => w.id)).toEqual(['a'])
  })
})

describe('toReading', () => {
  test('keeps sound windows only', () => {
    const good = win('a', { seenAt: NOW })
    const bad = [null, {}, { ...good, seenAt: undefined }, { ...good, label: 7 }, { ...good, seenAt: NOW + 1 }]
    expect(toReading({ listedAt: NOW, windows: [...bad, good] }, NOW)).toEqual({ listedAt: NOW, windows: [good] })
    expect(toReading({ listedAt: NOW + 1, windows: [] }, NOW).listedAt).toBe(0)
    for (const value of [undefined, null, [], {}, 'x']) {
      expect(toReading(value, NOW)).toEqual({ listedAt: 0, windows: [] })
    }
  })
})

describe('reset and percent', () => {
  test('hasReset', () => {
    expect(hasReset(win('a'), NOW)).toBe(false)
    expect(hasReset(win('a', { resetsAt: 'soon' }), NOW)).toBe(false)
    expect(hasReset(win('a', { resetsAt: iso(NOW + 1) }), NOW)).toBe(false)
    expect(hasReset(win('a', { resetsAt: iso(NOW) }), NOW)).toBe(true)
  })

  test('percentText rounds, clamps and dashes', () => {
    expect(percentText(win('a', { percent: 33.5 }), NOW)).toBe('34%')
    expect(percentText(win('a', { percent: -3 }), NOW)).toBe('0%')
    expect(percentText(win('a', { percent: 130 }), NOW)).toBe('100%')
    expect(percentText(win('a', { resetsAt: iso(NOW - 1) }), NOW)).toBe('–')
  })
})

describe('resetText', () => {
  const at = (ms: number) => resetText(win('a', { resetsAt: iso(ms) }), NOW)

  test('same day and another day', () => {
    expect(at(local(1, 15, 40))).toBe('Resets at 15:40 (in 3h 39m)')
    expect(at(local(6, 4, 0))).toBe('Resets Wed 04:00 (in 4d 15h)')
    expect(at(local(2, 0, 5))).toBe('Resets Sat 00:05 (in 12h 4m)')
  })

  test('short countdowns never round up', () => {
    expect(at(NOW + 12 * MINUTE)).toBe('Resets at 12:13 (in 12m)')
    expect(at(NOW + 59_000)).toContain('(in <1m)')
    expect(at(NOW + HOUR - 1)).toContain('(in 59m)')
    expect(at(NOW + HOUR)).toContain('(in 1h 0m)')
    expect(at(NOW + DAY - 1)).toContain('(in 23h 59m)')
    expect(at(NOW + DAY)).toContain('(in 1d 0h)')
  })

  test('reset passed or unknown', () => {
    expect(at(NOW)).toBe('Reset, waiting for a new reading')
    expect(resetText(win('a'), NOW)).toBe('')
    expect(resetText(win('a', { resetsAt: 'x' }), NOW)).toBe('')
  })
})

describe('lineText, ageText, level', () => {
  test('lineText', () => {
    const windows = [
      win('five_hour', { short: '5h', percent: 34 }),
      win('seven_day', { short: '7d', percent: 87 }),
      win('seven_day:fable', { short: 'Fable', percent: 40 }),
    ]
    expect(lineText(windows, NOW)).toBe('5h 34% · 7d 87% · Fable 40%')
    expect(lineText([], NOW)).toBe('5h – · 7d –')
  })

  test('ageText, and its mark in the line', () => {
    const aged = (ms: number) => ageText(win('b', { seenAt: NOW - ms }), NOW)
    expect(aged(3 * MINUTE - 1)).toBe('')
    expect(aged(3 * MINUTE)).toBe('3m')
    expect(aged(HOUR - 1)).toBe('59m')
    expect(aged(2.5 * HOUR)).toBe('2h')
    const old = win('seven_day:fable', { short: 'Fable', percent: 40, seenAt: NOW - 7 * MINUTE })
    expect(lineText([old], NOW)).toBe('Fable 40% (7m old)')
  })

  test('level', () => {
    expect([0, 69.9, 70, 89.9, 90, 120].map(level)).toEqual([
      'success',
      'success',
      'warning',
      'warning',
      'error',
      'error',
    ])
  })
})
