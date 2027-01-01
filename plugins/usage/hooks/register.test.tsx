import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const START = Date.parse('2027-01-01T10:00:00.000Z')
const RESET = '2027-01-01T12:40:00.000Z'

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
  const app = { five: 34, calls: 0, isDown: false, isHung: false, hasFable: true, line: '', opened: 0, surfaces: ['desktop'] }
  const clock = mock.clock(on, { now: START })
  if (store) mock.store(on, store)
  on('command.register', () => {
    if (isRefused) throw new Error('refused')
    return { value: { command: 'usage-panel' } }
  })
  on('session.surfaces', () => ({ value: app.surfaces }) as never)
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
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: '34%', in: 'block' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Fable/, in: 'block' })).toBeDefined()

  app.five = 51
  await clock.advance(75_000)
  expect(await ui.find({ type: 'Text', text: '51%', in: 'block' })).toBeDefined()
  await ui.unmount()
})

test('the countdown moves while nothing else changes', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: /in 2h 40m|in 2h 39m/, in: 'block' })).toBeDefined()
  await clock.advance(10 * 60_000)
  expect(await ui.find({ type: 'Text', text: /in 2h 30m|in 2h 29m/, in: 'block' })).toBeDefined()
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
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: '62%', in: 'block' })).toBeDefined()
  expect(app.calls).toBe(0)
  await ui.unmount()
})

test('a failed refresh keeps the numbers, shows their age and recovers', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  app.isDown = true
  await clock.advance(6 * 60_000)
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: '34%', in: 'block' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /updated \dm ago/, in: 'block' })).toBeDefined()

  app.isDown = false
  app.five = 70
  await clock.advance(11 * 60_000)
  expect(await ui.find({ type: 'Text', text: '70%', in: 'block' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /updated/, in: 'block' })).toBeUndefined()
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
  const ui = await $.ui.mount(BLOCK)
  await measure(['context'], 12)
  expect(await ui.find({ type: 'Text', text: '34%', in: 'block' })).toBeDefined()
  await measure(['rateLimits'], 36)
  expect(await ui.find({ type: 'Text', text: '36%', in: 'block' })).toBeDefined()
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

/** Spots of the full block in `BLOCK`'s 120 × 14 cells: its first row, from the right. */
const SPOT = { close: { x: 118, y: 4 }, minimize: { x: 115, y: 4 }, header: { x: 90, y: 4 } }
/** The same on the minimized block. */
const LOW = { close: { x: 118, y: 13 }, minimize: { x: 115, y: 13 }, header: { x: 100, y: 13 } }

type Mounted = {
  find: (query: never) => Promise<unknown>
  pointer: (event: never) => Promise<void>
}
const point = (ui: Mounted, type: string, at: { x: number; y: number }, button: string | undefined = 'left') =>
  ui.pointer({ type, ...at, ...(button && { button }), in: 'block' } as never)
const click = async (ui: Mounted, at: { x: number; y: number }) => {
  await point(ui, 'down', at)
  await point(ui, 'up', at)
}
/** Where the block is drawn now. */
const placeOf = async (ui: Mounted) => {
  const frame = (await ui.find({ key: 'frame', in: 'block' } as never)) as { props: Record<string, number> }
  return { fromRight: frame.props.right, up: frame.props.bottom }
}

test('a click on the arrow or the header minimizes the block and back', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  for (const spot of ['minimize', 'header'] as const) {
    expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeDefined()
    await click(ui, SPOT[spot])
    expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: '5h 34% · 7d 87% · Fable 40%', in: 'block' })).toBeDefined()
    await click(ui, LOW[spot])
  }
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeDefined()
  await ui.unmount()
})

test('a click below the header does nothing', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  await click(ui, { x: 118, y: 8 })
  await click(ui, { x: 90, y: 8 })
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeDefined()
  await ui.unmount()
})

test('the control under the pointer lights up', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  const colorOf = async (text: string) =>
    ((await ui.find({ type: 'Text', text, in: 'block' })) as { props: { color?: string } }).props.color
  for (const [spot, text] of [['close', '×'], ['minimize', '▾'], ['header', '⋮⋮']] as const) {
    await point(ui, 'move', SPOT[spot], undefined)
    expect(await colorOf(text)).toBe('inverseText')
  }
  expect(await colorOf('×')).toBe('text')
  await point(ui, 'leave', SPOT.header, undefined)
  expect(await colorOf('⋮⋮')).toBe('text')
  await ui.unmount()
})

test('the grip highlight is as wide on the right of the dots as on the left', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  const grip = (await ui.find({ key: 'grip', in: 'block' } as never)) as { props: Record<string, number> }
  expect(grip.props.paddingRight).toBe(grip.props.paddingLeft)
  await ui.unmount()
})

test('the X closes the block, a new session keeps it closed, the command shows it', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  await click(ui, SPOT.close)
  expect(await ui.find({ key: 'block' })).toBeUndefined()
  expect(app.line).toBe('5h 34% · 7d 87% · Fable 40%')
  await $.session.start(start)
  await clock.advance(1)
  expect(await ui.find({ key: 'block' })).toBeUndefined()
  await $.command.run({ command: 'usage-panel', args: '' } as never)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeDefined()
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
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeDefined()

  values.minimized = true
  await clock.advance(1_000)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeUndefined()
  expect(await ui.find({ key: 'block' })).toBeDefined()

  values.closed = true
  await clock.advance(1_000)
  expect(await ui.find({ key: 'block' })).toBeUndefined()

  values.closed = false
  values.minimized = false
  await clock.advance(1_000)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeDefined()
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
  await click(ui, SPOT.minimize)
  release()
  gate.wait = undefined
  await clock.advance(1)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeUndefined()
  await ui.unmount()
})

test('the block follows the pointer without waiting for the hooks module, then is stored', async ($, on) => {
  const { clock } = world(on, null)
  const { values } = sharedStore(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  expect(await placeOf(ui)).toEqual({ fromRight: 0, up: 0 })

  await point(ui, 'down', { x: 90, y: 4 })
  for (const x of [80, 70, 60]) {
    await point(ui, 'move', { x, y: 4 })
    expect(await placeOf(ui)).toEqual({ fromRight: 90 - x, up: 0 })
  }
  // Nothing is sent while it moves, and another look at the shared state does not put it back.
  await clock.advance(2_000)
  expect(values.position).toBeUndefined()
  expect((await placeOf(ui)).fromRight).toBe(30)
  await point(ui, 'up', { x: 60, y: 4 })
  expect((await placeOf(ui)).fromRight).toBe(30)
  expect(values.position).toEqual({ side: 'right', gap: 30, up: 0 })
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeDefined()

  await point(ui, 'down', { x: 60, y: 4 })
  await point(ui, 'move', { x: -200, y: 4 })
  await point(ui, 'up', { x: -200, y: 4 })
  expect((await placeOf(ui)).fromRight).toBe(82)
  expect(values.position).toEqual({ side: 'left', gap: 0, up: 0 })

  // A later choice in another chat wins.
  values.position = { side: 'right', gap: 7, up: 1 }
  await clock.advance(1_000)
  expect(await placeOf(ui)).toEqual({ fromRight: 7, up: 1 })
  await ui.unmount()
})

test('the minimized block can go higher than the full one, and comes back down when it grows', async ($, on) => {
  const { clock } = world(on, { minimized: true, position: { side: 'left', gap: 0, up: 12 } })
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  expect((await placeOf(ui)).up).toBe(12)
  await $.command.run({ command: 'usage-panel', args: '' } as never)
  expect((await placeOf(ui)).up).toBe(3.25)
  await ui.unmount()
})

test('a damaged stored position is ignored', async ($, on) => {
  const { clock } = world(on, { position: { side: 'top', gap: 'x' } })
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  expect(await placeOf(ui)).toEqual({ fromRight: 0, up: 0 })
  await ui.unmount()
})

test('the command switches the floating block', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount(BLOCK)
  await $.command.run({ command: 'usage-panel', args: '' } as never)
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeUndefined()
  await ui.unmount()
})

test('the command opens no side panel, even before the app is known to draw', async ($, on) => {
  const { app, clock } = world(on)
  app.surfaces = []
  await $.session.start(start)
  await $.command.run({ command: 'usage-panel', args: '' } as never)
  await clock.advance(1)
  await $.command.run({ command: 'usage-panel', args: '' } as never)
  expect(app.opened).toBe(0)
})

test('the floating block is one line where the full one does not fit', async ($, on) => {
  const { clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  const ui = await $.ui.mount({ ...BLOCK, props: { ...BLOCK.props, floatRows: 6 } })
  expect(await ui.find({ type: 'Text', text: 'Weekly · Fable', in: 'block' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /5h 34%/, in: 'block' })).toBeDefined()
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
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: /does not offer/, in: 'block' })).toBeDefined()
  await ui.unmount()
})

test('a limit the app stops reporting goes away', async ($, on) => {
  const { app, clock } = world(on)
  await $.session.start(start)
  await clock.advance(1)
  app.hasFable = false
  await clock.advance(3 * 60_000)
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: /Fable/, in: 'block' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /updated/, in: 'block' })).toBeUndefined()
  await ui.unmount()
})

test('a call that never answers does not stop later ones', async ($, on) => {
  const { app, clock } = world(on)
  app.isHung = true
  await $.session.start(start)
  await clock.advance(2 * 60_000)
  app.isHung = false
  await clock.advance(5 * 60_000)
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: '34%', in: 'block' })).toBeDefined()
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
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: '34%', in: 'block' })).toBeDefined()
  await ui.unmount()
})

test('damaged stored readings are ignored', async ($, on) => {
  const { clock } = world(on, {
    reading: { listedAt: 0, windows: [null, {}, {}, stored({ seenAt: undefined }), stored({ id: 'seven_day', label: 7 })] },
  })
  await $.session.start(start)
  await clock.advance(90_000)
  const ui = await $.ui.mount(BLOCK)
  expect(await ui.find({ type: 'Text', text: '34%', in: 'block' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /NaN/, in: 'block' })).toBeUndefined()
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
