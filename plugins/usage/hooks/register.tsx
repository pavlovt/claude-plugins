import { atom, read, update } from 'claude-code'
import type { ClientElements, EngineInterface, Register } from 'claude-code'

import type { Position, Reading, UsageWindow } from '../types'
import { keepInside, readDrag, readPosition, toPlace, toPosition } from './position'
import type { Place } from './position'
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

const CORNER: Position = { side: 'right', gap: 0, up: 0 }
const NOTHING: Reading = { listedAt: 0, windows: [] }

const reading = atom({ plugin: 'Usage', key: 'reading' } as const, NOTHING, { shape: 'reading-1' })
const clock = atom({ plugin: 'Usage', key: 'now' } as const, 0)
const isMinimized = atom({ plugin: 'Usage', key: 'isMinimized' } as const, false)
const isClosed = atom({ plugin: 'Usage', key: 'isClosed' } as const, false)
const position = atom({ plugin: 'Usage', key: 'position' } as const, CORNER, { shape: 'position-1' })
// Where the block is while it is dragged. Not stored: other chats move it once it is dropped.
const dragged = atom({ plugin: 'Usage', key: 'dragged' } as const, null, { shape: 'dragged-1' })
const problem = atom({ plugin: 'Usage', key: 'problem' } as const, '')

const PANE = 'usage'
const COMMAND = 'usage-panel'

const TICK_MS = 15_000
const REFRESH_MS = 60_000
// Nothing tells a session that another one wrote to $.store, so it looks this often.
const FOLLOW_MS = 1_000
// The app answers from a cache this old at most, so an answer is dated by it:
// dated now, it would replace a newer measurement.
const APP_CACHE_MS = 60_000
const CALL_MS = 30_000
const FIRST_RETRY_MS = 15_000
const LAST_RETRY_MS = 120_000

// Keys of $.store, which every session of this computer shares.
const READING = 'reading'
const ATTEMPT = 'attempt'
const MINIMIZED = 'minimized'
const CLOSED = 'closed'
const POSITION = 'position'

// The floating block, in character cells. The app gives a floating box 14 rows at most.
const BLOCK_COLUMNS = 38
// Around the text of the one-line form: border, padding, the grip, the arrow and the ×.
const SMALL_EXTRA_COLUMNS = 13
const SMALL_ROWS = 2
const MIN_COLUMNS = 20
const FRAME_ROWS = 3
const WINDOW_ROWS = 3
const TROUBLE_ROWS = 2

// The desktop app has the floating block instead: there a pane is a tab of the side panel.
const openPanel = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Usage' })

let choices = 0
let isFollowing = false

/** Shows the person's choice here at once, then stores it for every other session. */
const choose = async ($: EngineInterface, show: () => Promise<unknown>, key: string, value: boolean | Position) => {
  choices += 1
  try {
    await show()
    await $.store.set(key, value)
  } finally {
    // Counted again, so that a read begun before the write ended is dropped too.
    choices += 1
  }
}

const setMinimized = ($: EngineInterface, value: boolean) =>
  choose($, () => update($, isMinimized, () => value), MINIMIZED, value)

const setClosed = ($: EngineInterface, value: boolean) =>
  choose($, () => update($, isClosed, () => value), CLOSED, value)

const setPosition = ($: EngineInterface, value: Position) =>
  choose($, () => update($, position, () => value), POSITION, value)

/** Takes over what was last chosen in any session: minimized or not, closed or not, and where. */
const followChoices = async ($: EngineInterface) => {
  if (isFollowing) return
  isFollowing = true
  try {
    const before = choices
    const held = await Promise.all([MINIMIZED, CLOSED, POSITION].map(key => $.store.get(key)))
    const wasMinimized = held[0] === true
    const wasClosed = held[1] === true
    const wasAt = readPosition(held[2]) ?? CORNER
    // A click made during the read is newer than what was read.
    if (choices !== before) return
    if ((await read($, isMinimized)) !== wasMinimized) await update($, isMinimized, () => wasMinimized)
    if ((await read($, isClosed)) !== wasClosed) await update($, isClosed, () => wasClosed)
    const at = await read($, position)
    if (at.side !== wasAt.side || at.gap !== wasAt.gap || at.up !== wasAt.up) {
      await update($, position, () => wasAt)
    }
  } finally {
    isFollowing = false
  }
}

/** The app writes the plugin's name in front of this, which is why the name has a capital. */
const showLine = async ($: EngineInterface, now: number) => {
  $.ui.status(lineText((await read($, reading)).windows, now))
}

/** Takes in what other sessions stored, and shares `fresh` with them. */
const share = async ($: EngineInterface, fresh: Reading, now: number) => {
  // Another session may write between the read and the write: then merge again.
  for (let tries = 0; tries < 5; tries += 1) {
    const held = await $.store.get(READING, { isVersioned: true })
    const current = await read($, reading)
    const known = mergeReadings(toReading(current, now), toReading(held.value, now))
    const merged = mergeReadings(known, fresh)
    if (JSON.stringify(merged) !== JSON.stringify(current)) await update($, reading, () => merged)
    if (fresh.windows.length === 0) return
    if ((await $.store.set(READING, merged, { ifVersion: held.version })).isSet) return
  }
}

let retryAt = 0
let retryMs = FIRST_RETRY_MS
let isAsking = false
let timer: { cancel: () => void } | undefined
let followTimer: { cancel: () => void } | undefined

// One session at a time asks, so that ten open sessions do not ask ten times.
const claim = async ($: EngineInterface, now: number, minAgeMs: number) => {
  const held = await $.store.get(ATTEMPT, { isVersioned: true })
  const last = typeof held.value === 'number' ? held.value : 0
  // A clock that was set back must not hold the next attempt off.
  if (last <= now && now - last < minAgeMs) return false
  return (await $.store.set(ATTEMPT, now, { ifVersion: held.version })).isSet
}

const ask = async ($: EngineInterface, now: number) => {
  let limit: { cancel: () => void } | undefined
  try {
    const result = await Promise.race([
      $.mcp.call('ccd_session_mgmt', 'get_usage'),
      new Promise<undefined>(resolve => {
        limit = $.clock.after(CALL_MS, () => resolve(undefined))
      }),
    ])
    if (!result) return { problem: 'The app did not answer in time.' }
    if (result.isError) return { problem: 'The app could not read the usage.' }
    const text = result.content.map(block => ('text' in block ? String(block.text) : '')).join('')
    return parseAppUsage(text, now - APP_CACHE_MS)
  } catch {
    return { problem: 'The app does not offer its usage reading here.' }
  } finally {
    limit?.cancel()
  }
}

const refresh = async ($: EngineInterface, now: number, minAgeMs: number) => {
  if (isAsking || now < retryAt) return
  isAsking = true
  try {
    if (!(await claim($, now, minAgeMs))) return
    const answer = await ask($, now)
    if ('problem' in answer) {
      retryAt = now + retryMs
      retryMs = Math.min(retryMs * 2, LAST_RETRY_MS)
      await update($, problem, () => answer.problem)
      // A session that cannot ask (one in a terminal) must not hold off one that can.
      await $.store.set(ATTEMPT, 0)
      return
    }
    retryMs = FIRST_RETRY_MS
    await update($, problem, () => '')
    await share($, { listedAt: now - APP_CACHE_MS, windows: answer.windows }, now)
  } finally {
    isAsking = false
  }
}

const tick = async ($: EngineInterface) => {
  const now = await $.clock.now()
  await update($, clock, () => now)
  await share($, NOTHING, now)
  const isOver = (await read($, reading)).windows.some(w => hasReset(w, now))
  await showLine($, now)
  await refresh($, now, isOver ? TICK_MS : REFRESH_MS)
  await showLine($, now)
}

const prepare = async ($: EngineInterface) => {
  await followChoices($)
  await $.command.register({
    name: COMMAND,
    description: 'Show the usage panel, or switch it between full and one line',
  })
}

const detail = (w: UsageWindow, now: number) => {
  const age = ageText(w, now)
  return [resetText(w, now), age && `updated ${age} ago`].filter(Boolean).join(' · ')
}

const inBackground = ($: EngineInterface, work: Promise<unknown>) => {
  work.catch(error => $.ui.log(`usage: ${String(error)}`))
}

type Drawing = Pick<ClientElements, 'Box' | 'Text'>

const windowRows = ({ Box, Text }: Drawing, list: UsageWindow[], now: number, isTerminal: boolean) => {
  const barHeight = isTerminal ? 1 : 0.3
  return list.map(w => {
    const percent = hasReset(w, now) ? 0 : Math.max(0, Math.min(100, Math.round(w.percent)))
    return (
      <Box flexDirection="column" gap="xs">
        <Box flexDirection="row" justifyContent="space-between">
          <Text color="text">{w.label}</Text>
          <Text color="text">{percentText(w, now)}</Text>
        </Box>
        <Box
          width="100%"
          height={barHeight}
          backgroundColor={isTerminal ? 'userMessageBackground' : 'promptBorder'}
        >
          {percent > 0 && (
            <Box width={`${percent}%`} height={barHeight} backgroundColor={level(percent)} />
          )}
        </Box>
        <Text dimColor>{detail(w, now)}</Text>
      </Box>
    )
  })
}

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    // First, and waiting for nothing: whatever else fails, the numbers stay current.
    timer?.cancel()
    timer = $.clock.every(TICK_MS, () => inBackground($, tick($)))
    inBackground($, tick($))
    followTimer?.cancel()
    followTimer = $.clock.every(FOLLOW_MS, () => inBackground($, followChoices($)))
    if (e.surface === 'terminal') inBackground($, openPanel($))
    inBackground($, prepare($))
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    // Other changes repeat the last limits, which may be old by now.
    if (e.changed.includes('rateLimits')) {
      const now = await $.clock.now()
      await update($, clock, () => now)
      await share($, { listedAt: 0, windows: fromRateLimits(e.rateLimits, now) }, now)
      await showLine($, now)
    }
    return next(e)
  })

  on('command.run', { command: COMMAND }, async $ => {
    const hasBlock = (await $.session.surfaces()).includes('desktop')
    if (hasBlock && (await read($, isClosed))) {
      await setClosed($, false)
      return { text: 'Usage panel opened.' }
    }
    const isOpen = hasBlock || (await $.ui.panes()).some(pane => pane.id === PANE)
    if (!isOpen) {
      await openPanel($)
      return { text: 'Usage panel opened.' }
    }
    const value = !(await read($, isMinimized))
    await setMinimized($, value)
    return { text: value ? 'Usage panel minimized.' : 'Usage panel expanded.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const list = (await read($, reading)).windows
    const now = await read($, clock)
    const isSmall = await read($, isMinimized)
    const trouble = await read($, problem)
    const isTerminal = e.surface === 'terminal'
    const isStale = list.length === 0 || list.some(w => ageText(w, now) !== '')

    return (
      <Box flexDirection="column" gap={isSmall ? 'xs' : 'md'}>
        <Box flexDirection="row" justifyContent="space-between">
          <Text color="text" bold={!isSmall}>
            {isSmall ? lineText(list, now) : 'Usage'}
          </Text>
          <Button
            key="minimize"
            label={isSmall ? '▸' : '▾'}
            plain
            onPress={() => setMinimized($, !isSmall)}
          />
        </Box>
        {!isSmall && windowRows({ Box, Text }, list, now, isTerminal)}
        {list.length === 0 && trouble === '' && <Text dimColor>Reading the usage…</Text>}
        {isStale && trouble !== '' && <Text dimColor>{trouble}</Text>}
      </Box>
    )
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const { maxColumns, floatColumns, floatRows } = e.props
    if (e.surface !== 'desktop' || floatColumns < MIN_COLUMNS) return next(e)
    if (await read($, isClosed)) return next(e)
    const { Box, Client, Text } = $.ui.resolve(e)
    const list = (await read($, reading)).windows
    const now = await read($, clock)
    const trouble = await read($, problem)
    const isStale = list.length === 0 || list.some(w => ageText(w, now) !== '')
    const hasTrouble = isStale && trouble !== ''
    const rows = FRAME_ROWS + list.length * WINDOW_ROWS + (hasTrouble ? TROUBLE_ROWS : 0)
    const canGrow = floatColumns >= BLOCK_COLUMNS && floatRows >= rows
    const isSmall = !canGrow || (await read($, isMinimized))
    const text = isSmall ? lineText(list, now) || 'Usage' : 'Usage'
    const columns = isSmall ? Math.min(floatColumns, text.length + SMALL_EXTRA_COLUMNS) : BLOCK_COLUMNS
    const limits = {
      maxRight: Math.max(0, floatColumns - columns),
      maxUp: Math.max(0, floatRows - (isSmall ? SMALL_ROWS : rows)),
    }
    const held: Place | null = await read($, dragged)
    const place = held ? keepInside(held, limits) : toPlace(await read($, position), limits)
    const header = { text, icon: canGrow ? (isSmall ? '▸' : '▾') : '', ...place, ...limits }

    // The cell itself takes no room, and stands at the message box's right edge. The chat's right
    // edge is `maxColumns` further, and the block's place counts from there.
    return (
      <Box width={0}>
        <Box
          position="absolute"
          anchor="above"
          right={place.fromRight - maxColumns}
          bottom={place.up}
          width={columns}
          flexDirection="column"
          borderStyle="round"
          borderColor="promptBorder"
          backgroundColor="userMessageBackground"
        >
          <Box flexDirection="row" backgroundColor="selectionBg">
            <Client key="header" module="./header.tsx" props={header} flexGrow={1} />
            <Client key="close" module="./close.tsx" props={null} />
          </Box>
          {!isSmall && (
            <Box flexDirection="column" gap="xs" paddingX={1}>
              {windowRows({ Box, Text }, list, now, false)}
              {hasTrouble && <Text dimColor>{trouble}</Text>}
            </Box>
          )}
        </Box>
      </Box>
    )
  })

  on('ui.message', async ($, e, next) => {
    if (e.data === 'close') {
      await setClosed($, true)
      $.ui.toast(`Usage panel closed. Type /${COMMAND} to show it again.`)
      return {}
    }
    const drag = readDrag(e.data)
    if (drag?.type === 'move') {
      await update($, dragged, () => ({ fromRight: drag.fromRight, up: drag.up }))
      return {}
    }
    if (drag) {
      // The place first: with the drag over and the old place still set, the block would jump back.
      await setPosition($, toPosition(drag, drag))
      await update($, dragged, () => null)
      return {}
    }
    if (e.data !== 'toggle') return next(e)
    await setMinimized($, !(await read($, isMinimized)))
    return {}
  })
}
