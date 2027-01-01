import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Reading, UsageWindow } from '../types'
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

const NOTHING: Reading = { listedAt: 0, windows: [] }

const reading = atom({ plugin: 'usage', key: 'reading' } as const, NOTHING, { shape: 'reading-1' })
const clock = atom({ plugin: 'usage', key: 'now' } as const, 0)
const isMinimized = atom({ plugin: 'usage', key: 'isMinimized' } as const, false)
const problem = atom({ plugin: 'usage', key: 'problem' } as const, '')

const PANE = 'usage'
const COMMAND = 'usage-panel'

const TICK_MS = 15_000
const REFRESH_MS = 60_000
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

// Where the desktop app has it, a widget sits in the column with Environment and Connectors.
// Until it does, the same request opens a tab of the side panel.
const openPanel = ($: EngineInterface) =>
  $.ui.open({ id: PANE, title: 'Usage', placement: 'widget' })

const setMinimized = async ($: EngineInterface, value: boolean) => {
  await update($, isMinimized, () => value)
  await $.store.set(MINIMIZED, value)
}

/** The app writes the plugin's name, `usage`, in front of this. */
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
  const wasMinimized = (await $.store.get(MINIMIZED)) === true
  await update($, isMinimized, () => wasMinimized)
  await $.command.register({
    name: COMMAND,
    description: 'Open the usage panel, or switch it between full and one line',
  })
}

const detail = (w: UsageWindow, now: number) => {
  const age = ageText(w, now)
  return [resetText(w, now), age && `updated ${age} ago`].filter(Boolean).join(' · ')
}

const inBackground = ($: EngineInterface, work: Promise<unknown>) => {
  work.catch(error => $.ui.log(`usage: ${String(error)}`))
}

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    // First, and waiting for nothing: whatever else fails, the numbers stay current.
    timer?.cancel()
    timer = $.clock.every(TICK_MS, () => inBackground($, tick($)))
    inBackground($, tick($))
    inBackground($, openPanel($))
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
    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)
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
    const barHeight = isTerminal ? 1 : 0.3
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
        {!isSmall &&
          list.map(w => {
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
          })}
        {list.length === 0 && trouble === '' && <Text dimColor>Reading the usage…</Text>}
        {isStale && trouble !== '' && <Text dimColor>{trouble}</Text>}
      </Box>
    )
  })
}
