import type { ClientSurface } from 'claude-code'

// The × and the space around it, at the right end of the row.
const CLOSE_COLUMNS = 2

type HeaderProps = { text: string; icon: string; isTitle: boolean }

/** The block's first row. A Button is not allowed beside the prompt, so the row itself is clicked. */
export default function Header(props: HeaderProps, surface: ClientSurface) {
  const { Box, Text } = surface.elements
  surface.onPointer(e => {
    if (e.type !== 'down' || e.button !== 'left') return
    surface.post(e.x >= surface.columns - CLOSE_COLUMNS ? 'close' : 'toggle')
  })
  return (
    <Box flexDirection="row" justifyContent="space-between" gap={1}>
      <Text color="text" bold={props.isTitle}>
        {props.text}
      </Text>
      <Text color="text">{`${props.icon} ×`}</Text>
    </Box>
  )
}
