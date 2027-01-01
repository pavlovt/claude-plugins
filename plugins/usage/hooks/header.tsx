import type { ClientSurface } from 'claude-code'

type HeaderProps = {
  text: string
  icon: string
  fromRight: number
  up: number
  maxRight: number
  maxUp: number
}

/** Where the pointer took hold, in cells of this row, and whether it has moved since. */
type Grab = { x: number; y: number; isMoved: boolean }

/**
 * The block's first row: dragged, it moves the block; clicked, it minimizes it.
 * A Button is not allowed beside the prompt, so the row itself is clicked.
 */
export default function Header(props: HeaderProps, surface: ClientSurface<Grab | null>) {
  const { Box, Text } = surface.elements
  const { fromRight, up, maxRight, maxUp } = props

  surface.onPointer(e => {
    if (e.type === 'enter' || e.type === 'leave') return
    const x = e.fine ? e.fine.x : e.x
    const y = e.fine ? e.fine.y : e.y
    if (e.type === 'down') {
      if (e.button === 'left') surface.setState({ x, y, isMoved: false })
      return
    }
    const grab = surface.state
    if (!grab) return
    // The row moves with the block, so this is the way left to go from where it is drawn now.
    const right = x - grab.x
    const down = y - grab.y
    const isMoved = grab.isMoved || Math.abs(right) >= 1 || Math.abs(down) >= 0.5
    const place = { fromRight: fromRight - right, up: up - down, maxRight, maxUp }
    // A move with no button down means that the release was missed.
    if (e.type === 'up' || e.button !== 'left') {
      surface.setState(null)
      if (isMoved) surface.post({ type: 'drop', ...place })
      else if (e.type === 'up') surface.post('toggle')
      return
    }
    if (!isMoved) return
    if (!grab.isMoved) surface.setState({ x: grab.x, y: grab.y, isMoved: true })
    surface.post({ type: 'move', ...place })
  })

  return (
    <Box flexDirection="row" justifyContent="space-between" gap={1} paddingX={1}>
      <Box flexDirection="row" gap={1}>
        <Text color="text">⋮⋮</Text>
        <Text color="text" bold>
          {props.text}
        </Text>
      </Box>
      <Text color="text">{props.icon}</Text>
    </Box>
  )
}
