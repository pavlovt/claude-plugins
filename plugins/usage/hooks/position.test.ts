import { describe, expect, test } from 'claude-code/testing'

import { keepInside, readDrag, readPosition, toPlace, toPosition } from './position'

const LIMITS = { maxRight: 80, maxUp: 11 }

describe('position', () => {
  test('a block dropped near an edge goes to the edge', () => {
    expect(toPosition({ fromRight: 3, up: 1 }, LIMITS)).toEqual({ side: 'right', gap: 0, up: 0 })
    expect(toPosition({ fromRight: 77, up: 10 }, LIMITS)).toEqual({ side: 'left', gap: 0, up: 11 })
    expect(toPosition({ fromRight: 30.4, up: 5.2 }, LIMITS)).toEqual({ side: 'right', gap: 30, up: 5 })
  })

  test('it stays inside', () => {
    expect(keepInside({ fromRight: -5, up: 40 }, LIMITS)).toEqual({ fromRight: 0, up: 11 })
    expect(keepInside({ fromRight: 9, up: 9 }, { maxRight: -3, maxUp: -1 })).toEqual({ fromRight: 0, up: 0 })
  })

  test('a block at the left stays at the left in a chat of another width', () => {
    const position = toPosition({ fromRight: 70, up: 0 }, LIMITS)
    expect(position).toEqual({ side: 'left', gap: 10, up: 0 })
    expect(toPlace(position, { maxRight: 40, maxUp: 2 })).toEqual({ fromRight: 30, up: 0 })
  })

  test('damaged values are refused', () => {
    for (const value of [null, 'left', {}, { side: 'top', gap: 0, up: 0 }, { side: 'left', gap: -1, up: 0 }])
      expect(readPosition(value)).toBeUndefined()
    for (const value of ['toggle', { type: 'move' }, { type: 'drop', fromRight: NaN, up: 0, ...LIMITS }])
      expect(readDrag(value)).toBeUndefined()
  })
})
