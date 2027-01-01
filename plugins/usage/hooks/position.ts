import type { Choices, Position } from '../types'

/** Where the block is drawn, in character cells from the chat's right edge and up from the lowest place. */
export type Place = { fromRight: number; up: number }

/** How far the block may go from there without leaving the area that the app draws it in. */
export type Limits = { maxRight: number; maxUp: number }

/** A block dropped this near an edge goes to the edge. */
const SNAP_COLUMNS = 4
const SNAP_ROWS = 1

const clamp = (value: number, max: number) => Math.max(0, Math.min(Math.max(0, max), value))

export const keepInside = (place: Place, limits: Limits): Place => ({
  fromRight: clamp(place.fromRight, limits.maxRight),
  up: clamp(place.up, limits.maxUp),
})

/** Counted from the nearer side, so that the block stays at that side in a chat of another width. */
export const toPosition = (place: Place, limits: Limits): Position => {
  const { fromRight, up } = keepInside(place, limits)
  const fromLeft = Math.max(0, limits.maxRight) - fromRight
  const side = fromLeft < fromRight ? 'left' : 'right'
  const gap = Math.round(Math.min(fromLeft, fromRight))
  const isLow = up <= SNAP_ROWS
  const isHigh = !isLow && limits.maxUp - up <= SNAP_ROWS
  return {
    side,
    gap: gap <= SNAP_COLUMNS ? 0 : gap,
    up: isLow ? 0 : isHigh ? limits.maxUp : Math.round(up),
  }
}

export const toPlace = (position: Position, limits: Limits): Place => {
  const fromRight = position.side === 'left' ? limits.maxRight - position.gap : position.gap
  return keepInside({ fromRight, up: position.up }, limits)
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** What was stored, or nothing where it is no position. */
export const readPosition = (value: unknown): Position | undefined => {
  if (typeof value !== 'object' || value === null) return undefined
  const { side, gap, up } = value as Record<string, unknown>
  if ((side !== 'left' && side !== 'right') || !isCount(gap) || !isCount(up)) return undefined
  return { side, gap, up }
}

export const isSamePosition = (a: Position, b: Position) =>
  a.side === b.side && a.gap === b.gap && a.up === b.up

/** What the block reports as chosen, or nothing where the message is something else. */
export const readChoices = (value: unknown): Partial<Choices> | undefined => {
  if (typeof value !== 'object' || value === null) return undefined
  const { position, isMinimized, isClosed } = value as Record<string, unknown>
  const chosen: Partial<Choices> = {}
  const at = readPosition(position)
  if (at) chosen.position = at
  if (typeof isMinimized === 'boolean') chosen.isMinimized = isMinimized
  if (typeof isClosed === 'boolean') chosen.isClosed = isClosed
  return Object.keys(chosen).length > 0 ? chosen : undefined
}
