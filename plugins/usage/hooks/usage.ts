import type { SessionRateLimit } from 'claude-code'
import type { Reading, UsageWindow } from '../types'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const STALE_AFTER = 3 * MINUTE
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

type Kind = Pick<UsageWindow, 'id' | 'label' | 'short'>

const FIVE_HOUR: Kind = { id: 'five_hour', label: '5-hour', short: '5h' }
const SEVEN_DAY: Kind = { id: 'seven_day', label: 'Weekly', short: '7d' }

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function kindOfLabel(label: string): Kind | undefined {
  if (label === '5-hour limit') return FIVE_HOUR
  const model = /^Weekly · (.+)$/.exec(label)?.[1]
  if (model === undefined) return undefined
  if (model === 'all models') return SEVEN_DAY
  return { id: `seven_day:${model.toLowerCase()}`, label: `Weekly · ${model}`, short: model }
}

function toWindow(kind: Kind, percent: number, resetsAt: unknown, now: number): UsageWindow {
  return { ...kind, percent, ...(typeof resetsAt === 'string' ? { resetsAt } : {}), seenAt: now }
}

export function parseAppUsage(text: string, now: number): { windows: UsageWindow[] } | { problem: string } {
  const unreadable = { problem: 'The app sent usage data that could not be read.' }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return unreadable
  }
  const plan = isRecord(data) ? data.plan : undefined
  if (!isRecord(plan)) return unreadable

  if (plan.status === 'not_applicable') return { problem: 'Plan limits do not apply to this account.' }
  if (plan.status === 'unavailable') {
    const note = typeof plan.note === 'string' ? ` ${plan.note}` : ''
    return { problem: `Plan usage is unavailable.${note}` }
  }
  if (plan.status !== 'ok' || !Array.isArray(plan.windows)) return unreadable

  const windows: UsageWindow[] = []
  for (const entry of plan.windows as unknown[]) {
    if (!isRecord(entry) || typeof entry.label !== 'string') continue
    const kind = kindOfLabel(entry.label)
    const percent = entry.percentUsed
    if (!kind || typeof percent !== 'number' || !Number.isFinite(percent)) continue
    windows.push(toWindow(kind, percent, entry.resetsAt, now))
  }
  return windows.length ? { windows } : { problem: 'The app reported no usage limits.' }
}

export function fromRateLimits(list: readonly SessionRateLimit[], now: number): UsageWindow[] {
  return list.flatMap(limit => {
    const kind = limit.kind === 'five_hour' ? FIVE_HOUR : limit.kind === 'seven_day' ? SEVEN_DAY : undefined
    if (!kind || !Number.isFinite(limit.percentUsed)) return []
    return [toWindow(kind, limit.percentUsed, limit.resetsAt, now)]
  })
}

const rank = (id: string): number => (id === 'five_hour' ? 0 : id === 'seven_day' ? 1 : 2)

const isWindow = (v: unknown): v is UsageWindow =>
  isRecord(v) &&
  [v.id, v.label, v.short].every(field => typeof field === 'string') &&
  [v.percent, v.seenAt].every(field => Number.isFinite(field)) &&
  (v.resetsAt === undefined || typeof v.resetsAt === 'string')

/** Reads stored data, leaving out what is damaged or dated after `now` by a clock since corrected. */
export function toReading(value: unknown, now: number): Reading {
  if (!isRecord(value) || !Array.isArray(value.windows)) return { listedAt: 0, windows: [] }
  const { listedAt } = value
  return {
    listedAt: typeof listedAt === 'number' && listedAt <= now ? listedAt : 0,
    windows: value.windows.filter(isWindow).filter(w => w.seenAt <= now),
  }
}

export function mergeReadings(old: Reading, fresh: Reading): Reading {
  const byId = new Map<string, UsageWindow>()
  for (const w of [...old.windows, ...fresh.windows]) {
    const held = byId.get(w.id)
    if (!held || w.seenAt >= held.seenAt) byId.set(w.id, w)
  }
  const listedAt = Math.max(old.listedAt, fresh.listedAt)
  // The app's list is complete: a limit last seen before it is one the app has dropped.
  const windows = [...byId.values()].filter(w => w.seenAt >= listedAt)
  return { listedAt, windows: windows.sort((x, y) => rank(x.id) - rank(y.id) || x.id.localeCompare(y.id)) }
}

const resetTime = (w: UsageWindow): number => (w.resetsAt === undefined ? NaN : Date.parse(w.resetsAt))

export function hasReset(w: UsageWindow, now: number): boolean {
  return resetTime(w) <= now
}

export function percentText(w: UsageWindow, now: number): string {
  if (hasReset(w, now)) return '–'
  return `${Math.round(Math.min(100, Math.max(0, w.percent)))}%`
}

function countdown(ms: number): string {
  if (ms < MINUTE) return '<1m'
  const minutes = Math.floor(ms / MINUTE)
  if (ms < HOUR) return `${minutes}m`
  const hours = Math.floor(ms / HOUR)
  if (ms < DAY) return `${hours}h ${minutes % 60}m`
  return `${Math.floor(ms / DAY)}d ${hours % 24}h`
}

export function resetText(w: UsageWindow, now: number): string {
  const at = resetTime(w)
  if (Number.isNaN(at)) return ''
  if (hasReset(w, now)) return 'Reset, waiting for a new reading'
  const date = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const sameDay = date.toDateString() === new Date(now).toDateString()
  const when = sameDay ? `at ${time}` : `${WEEKDAYS[date.getDay()]} ${time}`
  return `Resets ${when} (in ${countdown(at - now)})`
}

/** How old a reading is, such as `7m`; '' while it counts as current. */
export function ageText(w: UsageWindow, now: number): string {
  const age = now - w.seenAt
  if (age < STALE_AFTER) return ''
  return age < HOUR ? `${Math.floor(age / MINUTE)}m` : `${Math.floor(age / HOUR)}h`
}

export function lineText(windows: readonly UsageWindow[], now: number): string {
  if (!windows.length) return '5h – · 7d –'
  return windows
    .map(w => {
      const age = ageText(w, now)
      return `${w.short} ${percentText(w, now)}${age && ` (${age} old)`}`
    })
    .join(' · ')
}

export function level(percent: number): 'success' | 'warning' | 'error' {
  if (percent >= 90) return 'error'
  return percent >= 70 ? 'warning' : 'success'
}
