import type { ClientSurface } from 'claude-code'

import type { Choices, Position } from '../types'
import { keepInside, toPlace, toPosition } from './position'
import type { Place } from './position'

/** One limit, ready to draw. */
type Row = { label: string; percent: string; fill: number; color: string; detail: string }

export type BlockProps = {
  rows: Row[]
  /** The one-line form. */
  line: string
  note: string
  /** The area the block moves in, which is this module's whole region. */
  columns: number
  height: number
  position: Position
  isMinimized: boolean
}

type Control = 'move' | 'minimize' | 'close'

type State = {
  hover?: Control
  /** Where the pointer took hold, and where the block was then. */
  grab?: { x: number; y: number; control: Control; from: Place; isMoved: boolean }
  /** Where the block is while it is dragged. */
  place?: Place
  /** What was chosen here and has not come back in the props yet. */
  pending: Partial<Choices>
}

// In character cells.
const FULL_COLUMNS = 38
const HEADER_ROWS = 1.5
const LIMIT_ROWS = 2.75
const NOTE_ROWS = 2
const BODY_PADDING_ROWS = 0.75
const BORDER_ROWS = 0.25
const CONTROL_COLUMNS = 3
// The padding, the grip, the gaps, both controls and the border around the one line.
const SMALL_EXTRA_COLUMNS = 13

/**
 * The whole floating block. It is drawn here, on the app's side, because a drag that goes through
 * the hooks module for each step shows seconds late. The module only hears what was chosen.
 */
export default function Block(props: BlockProps, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  const state: State = surface.state ?? { pending: {} }

  const pending: Partial<Choices> = {}
  const { position: chosen, isMinimized: small, isClosed } = state.pending
  if (chosen && JSON.stringify(chosen) !== JSON.stringify(props.position)) pending.position = chosen
  if (small !== undefined && small !== props.isMinimized) pending.isMinimized = small
  if (isClosed) pending.isClosed = true
  // Once the props say the same, a later choice made in another chat has to win.
  if (Object.keys(pending).length !== Object.keys(state.pending).length) {
    surface.setState({ ...state, pending })
  }

  const bodyRows =
    Math.max(1, props.rows.length * LIMIT_ROWS) + (props.note ? NOTE_ROWS : 0) + BODY_PADDING_ROWS
  const fullRows = HEADER_ROWS + bodyRows + BORDER_ROWS
  const canGrow = props.columns >= FULL_COLUMNS && props.height >= fullRows
  const isSmall = !canGrow || (pending.isMinimized ?? props.isMinimized)
  const title = isSmall ? props.line || 'Usage' : 'Usage'
  const columns = isSmall ? Math.min(props.columns, title.length + SMALL_EXTRA_COLUMNS) : FULL_COLUMNS
  const rows = isSmall ? HEADER_ROWS + BORDER_ROWS : fullRows
  const limits = { maxRight: props.columns - columns, maxUp: props.height - rows }
  const place = state.place
    ? keepInside(state.place, limits)
    : toPlace(pending.position ?? props.position, limits)

  const controlAt = (x: number, y: number): Control | undefined => {
    const fromTop = y - (props.height - place.up - rows)
    const fromEnd = props.columns - place.fromRight - x
    if (fromTop < 0 || fromTop > HEADER_ROWS + BORDER_ROWS || fromEnd < 0 || fromEnd > columns) return undefined
    if (fromEnd < CONTROL_COLUMNS) return 'close'
    return canGrow && fromEnd < 2 * CONTROL_COLUMNS ? 'minimize' : 'move'
  }

  const choose = (choice: Partial<Choices>) => {
    const next = { ...(surface.state ?? state).pending, ...choice }
    surface.setState({ pending: next })
    // All of them each time: a post replaces an earlier one that has not left yet.
    surface.post(next)
  }

  surface.onPointer(e => {
    const now = surface.state ?? state
    if (e.type === 'leave') {
      if (now.hover && !now.grab) surface.setState({ ...now, hover: undefined })
      return
    }
    if (e.type === 'enter') return
    const x = e.fine ? e.fine.x : e.x + 0.5
    const y = e.fine ? e.fine.y : e.y + 0.5

    if (e.type === 'down') {
      const control = controlAt(x, y)
      if (e.button !== 'left' || !control) return
      surface.setState({ ...now, hover: control, grab: { x, y, control, from: place, isMoved: false } })
      return
    }

    const grab = now.grab
    if (!grab) {
      const hover = controlAt(x, y)
      if (e.type === 'move' && hover !== now.hover) surface.setState({ ...now, hover })
      return
    }

    const right = x - grab.x
    const down = y - grab.y
    const isMoved = grab.isMoved || Math.abs(right) >= 1 || Math.abs(down) >= 0.5
    const to = keepInside({ fromRight: grab.from.fromRight - right, up: grab.from.up - down }, limits)
    if (e.type === 'move' && e.button === 'left') {
      if (isMoved) surface.setState({ ...now, grab: { ...grab, isMoved }, place: to })
      return
    }
    // Released, or moving with no button down because the release was missed.
    if (isMoved) choose({ position: toPosition(to, limits) })
    else if (e.type !== 'up') surface.setState({ pending: now.pending })
    else if (grab.control === 'close') choose({ isClosed: true })
    else if (canGrow) choose({ isMinimized: !isSmall })
  })

  if (pending.isClosed) return <Box />

  // The app gives a plugin no mouse cursor here, so the control under the pointer lights up.
  const fill = (control: Control) => (state.hover === control ? 'suggestion' : undefined)
  const ink = (control: Control) => (state.hover === control ? 'inverseText' : 'text')

  return (
    <Box width={props.columns} height={props.height} position="relative">
      <Box
        key="frame"
        position="absolute"
        right={place.fromRight}
        bottom={place.up}
        width={columns}
        height={rows}
        flexDirection="column"
        padding={0}
        overflow="hidden"
        borderStyle="round"
        borderColor="promptBorder"
        backgroundColor="userMessageBackground"
      >
        <Box flexDirection="row" alignItems="stretch" height={HEADER_ROWS} flexShrink={0} backgroundColor="selectionBg">
          <Box flexDirection="row" alignItems="center" flexGrow={1} gap={1}>
            <Box key="grip" height="100%" alignItems="center" paddingLeft={1} paddingRight={1} backgroundColor={fill('move')}>
              <Text color={ink('move')}>⋮⋮</Text>
            </Box>
            <Text color="text" bold>
              {title}
            </Text>
          </Box>
          {canGrow && (
            <Box width={CONTROL_COLUMNS} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={fill('minimize')}>
              <Text color={ink('minimize')}>{isSmall ? '▸' : '▾'}</Text>
            </Box>
          )}
          <Box width={CONTROL_COLUMNS} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={fill('close')}>
            <Text color={ink('close')}>×</Text>
          </Box>
        </Box>
        {!isSmall && (
          <Box flexDirection="column" paddingX={1} paddingTop={0.5}>
            {props.rows.map(row => (
              <Box flexDirection="column" height={LIMIT_ROWS} flexShrink={0}>
                <Box flexDirection="row" justifyContent="space-between">
                  <Text color="text">{row.label}</Text>
                  <Text color="text">{row.percent}</Text>
                </Box>
                <Box width="100%" height={0.3} flexShrink={0} backgroundColor="promptBorder">
                  {row.fill > 0 && <Box width={`${row.fill}%`} height={0.3} backgroundColor={row.color} />}
                </Box>
                <Text dimColor>{row.detail}</Text>
              </Box>
            ))}
            {props.rows.length === 0 && !props.note && <Text dimColor>Reading the usage…</Text>}
            {props.note !== '' && <Text dimColor>{props.note}</Text>}
          </Box>
        )}
      </Box>
    </Box>
  )
}
