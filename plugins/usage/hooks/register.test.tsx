import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const START = Date.parse('2027-01-01T10:00:00.000Z')
const RESET = '2027-01-01T12:40:00.000Z'

const PANE = {
  plugin: 'Usage',
  component: 'Pane',
  requestId: 'usage',
  surface: 'desktop',
  props: {
    title: 'Usage',
    isFocused: false,
    bodyColumns: 40,
    placement: 'widget',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const BLOCK = {
  plugin: 'Usage',
  component: 'BesidePrompt',
  surface: 'desktop',
  props: {
    maxColumns: 20,
    floatRows: 14,
    floatColumns: 120,
    isWorking: false,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const answer = (five: number, fable = 40) => ({
  plan: {
    status: 'ok',
    windows: [
      { label: '5-hour limit', percentUsed: five, resetsAt: RESET },
      { label: 'Weekly · all models', percentUsed: 87, resetsAt: '2027-01-02T13:00:00.000Z' },
      { label: 'Weekly · Fable', percentUsed: fable, resetsAt: '2027-01-02T13:00:00.000Z' },
    ],
  },
})

/** Stands for the engine and the app; `app.five` is what the app would report now. */
const world = (on: On, store: Record<string, unknown> | null = {}, isRefused = false) => {
  const app = { five: 34, calls: 0, isDown: false, isHung: false, hasFable: true, line: '', opened: 0 }
  const clock = mock.clock(on, { now: START })
  if (store) mock.store(on, store)
  on('command.register', () => {
    if (isRefused) throw new Error('refused')
    return { value: { command: 'usage-panel' } }
  })
  on('session.surfaces', () => ({ value: ['desktop'] }) as never)
  on('ui.open', () => {
    app.opened += 1
    return { value: { isPlaced: true } }
  })
  on('ui.status', (_, e) => {
    app.line = String(e.text)
    return { value: undefined }
  })
  on('ui.panes', () => ({ value: [{ id: 'usage' }] }) as never)
  on('ui.toast', () => ({ value: undefined }) as never)
  on('ui.log', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('mcp.call', () => {
    app.calls += 1
    if (app.isDown) throw new Error('no such server')
    if (app.isHung) return new Promise(() => {}) as never
    const reading = answer(app.five)
    if (!app.hasFable) reading.plan.windows.pop()
    return {
      value: { isError: false, content: [{ type: 'text', text: JSON.stringify(reading) }] },
    } as never
  })
  return { app, clock }
}

const start = { cwd: '/', surface: 'desktop', isInteractive: true } as const

test('an idle session follows usage made elsewhere', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '34%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Fable/ })).toBeDefined()

  app.five = 51
  await clock.advance(75_000)
  expect(await ui.find({ type: 'Text', text: '51%' })).toBeDefined()
  await ui.unmount()
})

test('the countdown moves while nothing else changes', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /in 2h 40m|in 2h 39m/ })).toBeDefined()
  await clock.advance(10 * 60_000)
  expect(await ui.find({ type: 'Text', text: /in 2h 30m|in 2h 29m/ })).toBeDefined()
  await ui.unmount()
})

test('it asks about once a minute, not at every tick', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  await clock.advance(10 * 60_000)
  expect(app.calls >= 9 && app.calls <= 11).toBe(true)
})

test('it uses a reading another session has just stored', async ($, on) => {
  const { app, clock } = world(on, {
    attempt: START - 5_000,
    reading: {
      listedAt: START - 5_000,
      windows: [
        { id: 'five_hour', label: '5-hour', short: '5h', percent: 62, resetsAt: RESET, seenAt: START - 5_000 },
      ],
    },
  })
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '62%' })).toBeDefined()
  expect(app.calls).toBe(0)
  await ui.unmount()
})

test('a failed refresh keeps the numbers, shows their age and recovers', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  app.isDown = true
  await clock.advance(6 * 60_000)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '34%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /updated \dm ago/ })).toBeDefined()

  app.isDown = false
  app.five = 70
  await clock.advance(11 * 60_000)
  expect(await ui.find({ type: 'Text', text: '70%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /updated/ })).toBeUndefined()
  await ui.unmount()
})

test('a measurement that only moved the context does not bring old limits back', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const measure = (changed: ('context' | 'rateLimits')[], percentUsed: number) =>
    $.session.measure({
      context: { windowTokens: 200_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt: RESET }],
      changed,
    } as never)
  const ui = await $.ui.mount(PANE)
  await measure(['context'], 12)
  expect(await ui.find({ type: 'Text', text: '34%' })).toBeDefined()
  await measure(['rateLimits'], 36)
  expect(await ui.find({ type: 'Text', text: '36%' })).toBeDefined()
  await ui.unmount()
})

test('the button minimizes the panel to one line and back', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'minimize' })
  expect(await ui.find({ type: 'Text', text: '5h 34% · 7d 87% · Fable 40%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Resets/ })).toBeUndefined()
  await ui.press({ key: 'minimize' })
  expect(await ui.find({ type: 'Text', text: /Resets/ })).toBeDefined()
  await ui.unmount()
})

test('the line goes to the status bar and no tab opens in the desktop app', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  expect(app.line).toBe('5h 34% · 7d 87% · Fable 40%')
  expect(app.opened).toBe(0)
  app.five = 51
  await clock.advance(75_000)
  expect(app.line).toBe('5h 51% · 7d 87% · Fable 40%')
})

test('a click on the header of the floating block minimizes it and back', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  const click = async () => {
    await ui.pointer({ type: 'down', x: 1, y: 0, button: 'left', in: 'header' })
    await ui.pointer({ type: 'up', x: 1, y: 0, button: 'left', in: 'header' })
  }
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeDefined()
  await click()
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '5h 34% · 7d 87% · Fable 40%', in: 'header' })).toBeDefined()
  await click()
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeDefined()
  await ui.unmount()
})

test('no click on the minimize row closes the block, wherever it lands', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  // First as the app may report it before it has measured the row, then measured.
  for (const columns of [0, 36]) {
    if (columns > 0) await ui.resize({ columns, rows: 1, in: 'header' })
    for (const x of [0, 20, 33, 34, 35]) {
      await ui.pointer({ type: 'down', x, y: 0, button: 'left', in: 'header' })
      await ui.pointer({ type: 'up', x, y: 0, button: 'left', in: 'header' })
      expect(await ui.find({ key: 'header' })).toBeDefined()
    }
  }
  await ui.unmount()
})

test('the X closes the floating block, a new session keeps it closed, the command shows it', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  await ui.pointer({ type: 'down', x: 1, y: 0, button: 'left', in: 'close' })
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeUndefined()
  expect(await ui.find({ key: 'header' })).toBeUndefined()
  expect(app.line).toBe('5h 34% · 7d 87% · Fable 40%')
  await $.session.start(start)
  await clock.advance(1)
  expect(await ui.find({ key: 'header' })).toBeUndefined()
  await $.command.run({ command: 'usage-panel', args: '' } as never)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeDefined()
  await ui.unmount()
})

/** A store that the test can write to, as a session in another chat would. */
const sharedStore = (on: On) => {
  const values: Record<string, unknown> = {}
  const gate: { wait?: Promise<void> } = {}
  on('store.get', async (_, e) => {
    const value = values[e.key]
    if (e.key === 'minimized') await gate.wait
    return { value: (e as { isVersioned?: boolean }).isVersioned ? { value, version: 1 } : value, version: 1 } as never
  })
  on('store.set', (_, e) => {
    values[e.key] = e.value
    return { value: (e as { ifVersion?: number }).ifVersion === undefined ? undefined : { isSet: true, version: 1 } } as never
  })
  return { values, gate }
}

test('a chat that is already open follows minimizing and closing in another chat', async ($, on) => {
  const { clock } = world(on, null)
  const { values } = sharedStore(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeDefined()

  values.minimized = true
  await clock.advance(1_000)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeUndefined()
  expect(await ui.find({ key: 'header' })).toBeDefined()

  values.closed = true
  await clock.advance(1_000)
  expect(await ui.find({ key: 'header' })).toBeUndefined()

  values.closed = false
  values.minimized = false
  await clock.advance(1_000)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeDefined()
  await ui.unmount()
})

test('a click made while the shared state is being read is kept', async ($, on) => {
  const { clock } = world(on, null)
  const { gate } = sharedStore(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  let release = () => {}
  gate.wait = new Promise(resolve => {
    release = resolve
  })
  await clock.advance(1_000)
  await ui.pointer({ type: 'down', x: 1, y: 0, button: 'left', in: 'header' })
  await ui.pointer({ type: 'up', x: 1, y: 0, button: 'left', in: 'header' })
  release()
  gate.wait = undefined
  await clock.advance(1)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeUndefined()
  await ui.unmount()
})

/** The offsets of the floating box, whatever else the tree holds. */
const placeOf = async (ui: { find: (query: never) => Promise<unknown> }) => {
  const header = (await ui.find({ key: 'header' } as never)) as { props: { props: Record<string, number> } }
  const { fromRight, up, maxRight, maxUp } = header.props.props
  return { fromRight, up, maxRight, maxUp }
}

test('dragging the header moves the block, keeps it open and is kept for other sessions', async ($, on) => {
  const { clock } = world(on, null)
  const { values } = sharedStore(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  const { maxRight } = await placeOf(ui)
  expect(maxRight).toBe(82)

  await ui.pointer({ type: 'down', x: 30, y: 0, button: 'left', in: 'header' })
  await ui.pointer({ type: 'move', x: 10, y: 0, button: 'left', in: 'header' })
  expect((await placeOf(ui)).fromRight).toBe(20)
  // Another look at the shared state must not put the block back while it is held.
  await clock.advance(2_000)
  expect((await placeOf(ui)).fromRight).toBe(20)
  // The row has moved with the block: the pointer is over the same spot of it again.
  await ui.pointer({ type: 'up', x: 30, y: 0, button: 'left', in: 'header' })
  expect((await placeOf(ui)).fromRight).toBe(20)
  expect(values.position).toEqual({ side: 'right', gap: 20, up: 0 })
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeDefined()

  await ui.pointer({ type: 'down', x: 30, y: 0, button: 'left', in: 'header' })
  await ui.pointer({ type: 'move', x: -200, y: 0, button: 'left', in: 'header' })
  await ui.pointer({ type: 'up', x: 28, y: 0, button: 'left', in: 'header' })
  expect((await placeOf(ui)).fromRight).toBe(82)
  expect(values.position).toEqual({ side: 'left', gap: 0, up: 0 })

  values.position = { side: 'right', gap: 7, up: 1 }
  await clock.advance(1_000)
  expect(await placeOf(ui)).toMatchObject({ fromRight: 7, up: 1 })
  await ui.unmount()
})

test('the minimized block can go higher than the full one, and comes back down when it grows', async ($, on) => {
  const { clock } = world(on, { minimized: true, position: { side: 'left', gap: 0, up: 12 } })
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  expect((await placeOf(ui)).up).toBe(12)
  await $.command.run({ command: 'usage-panel', args: '' } as never)
  const full = await placeOf(ui)
  expect(full.up).toBe(full.maxUp)
  expect(full.up).toBe(2)
  await ui.unmount()
})

test('a damaged stored position is ignored', async ($, on) => {
  const { clock } = world(on, { position: { side: 'top', gap: 'x' } })
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  expect(await placeOf(ui)).toMatchObject({ fromRight: 0, up: 0 })
  await ui.unmount()
})

test('the command switches the floating block and opens no tab', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  await $.command.run({ command: 'usage-panel', args: '' } as never)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeUndefined()
  expect(app.opened).toBe(0)
  await ui.unmount()
})

test('the floating block is one line where the full one does not fit', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount({ ...BLOCK, props: { ...BLOCK.props, floatRows: 6 } })
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /5h 34%/, in: 'header' })).toBeDefined()
  await ui.unmount()
})

const stored = (fields: Record<string, unknown>) => ({
  id: 'five_hour',
  label: '5-hour',
  short: '5h',
  percent: 5,
  resetsAt: RESET,
  seenAt: START,
  ...fields,
})

const measured = (percentUsed: number) =>
  ({
    context: { windowTokens: 200_000 },
    rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt: RESET }],
    changed: ['rateLimits'],
  }) as never

test('an answer the app cached does not replace a newer measurement', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(50_000)
  await $.session.measure(measured(40))
  const calls = app.calls
  await clock.advance(30_000)
  expect(app.calls > calls).toBe(true)
  expect(app.line).toContain('5h 40%')
})

test('the one line marks a number that is no longer current, and only that one', { timeoutMs: 15_000 }, async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  app.isDown = true
  await clock.advance(3_600_000)
  await $.session.measure(measured(41))
  expect(app.line).toBe('5h 41% · 7d 87% (1h old) · Fable 40% (1h old)')
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /does not offer/ })).toBeDefined()
  await ui.unmount()
})

test('a limit the app stops reporting goes away', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  app.hasFable = false
  await clock.advance(3 * 60_000)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /Fable/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /updated/ })).toBeUndefined()
  await ui.unmount()
})

test('a call that never answers does not stop later ones', async ($, on) => {
  const { app, clock } = world(on)
  app.isHung = true
  await $.session.start(start)
  await clock.advance(2 * 60_000)
  app.isHung = false
  await clock.advance(5 * 60_000)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '34%' })).toBeDefined()
  await ui.unmount()
})

test('a failed command registration does not stop the refresh', async ($, on) => {
  const { app, clock } = world(on, {}, true)
  await $.session.start(start).catch(() => undefined)
  await clock.advance(2 * 60_000)
  expect(app.calls > 0).toBe(true)
})

test('a reading dated in the future gives way', async ($, on) => {
  const { clock } = world(on, { reading: { listedAt: START + 86_400_000, windows: [stored({ seenAt: START + 86_400_000 })] } })
  await $.session.start(start)
  await clock.advance(90_000)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '34%' })).toBeDefined()
  await ui.unmount()
})

test('damaged stored readings are ignored', async ($, on) => {
  const { clock } = world(on, {
    reading: { listedAt: 0, windows: [null, {}, {}, stored({ seenAt: undefined }), stored({ id: 'seven_day', label: 7 })] },
  })
  await $.session.start(start)
  await clock.advance(90_000)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: '34%' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /NaN/ })).toBeUndefined()
  await ui.unmount()
})

test('a reading stored by another session during the write is not lost', async ($, on) => {
  const { clock } = world(on, null)
  const other = stored({ id: 'seven_day:fable', label: 'Weekly · Fable', short: 'Fable', percent: 55 })
  let held: unknown
  let version = 1
  let isFirst = true
  // Another session writes right after this one's first read.
  on('store.get', (_, e) => {
    if (e.key !== 'reading') return { value: START, version: 1 } as never
    const answered = { value: held, version }
    if (isFirst) {
      isFirst = false
      held = { listedAt: START - 1, windows: [other] }
      version += 1
    }
    return answered as never
  })
  on('store.set', (_, e) => {
    const condition = (e as { ifVersion?: number }).ifVersion
    const isSet = condition === undefined || condition === version
    if (e.key === 'reading' && isSet) {
      held = e.value
      version += 1
    }
    return { value: condition === undefined ? undefined : { isSet, version } } as never
  })
  await $.session.measure(measured(40))
  await clock.advance(1)
  expect(JSON.stringify(held)).toContain('"percent":55')
  expect(JSON.stringify(held)).toContain('"percent":40')
})
