import type { ClientSurface } from 'claude-code'

/** The block's ×. Apart from the header, so that no click meant to minimize can close. */
export default function Close(_props: null, surface: ClientSurface) {
  const { Box, Text } = surface.elements
  surface.onPointer(e => {
    if (e.type === 'down' && e.button === 'left') surface.post('close')
  })
  return (
    <Box paddingX={1}>
      <Text color="text">×</Text>
    </Box>
  )
}
