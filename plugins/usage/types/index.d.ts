/** One plan limit as last observed. */
export type UsageWindow = {
  /** `five_hour`, `seven_day`, or `seven_day:<model>` in lower case, such as `seven_day:fable`. */
  id: string
  /** Shown in the block: `5-hour`, `Weekly`, `Weekly · Fable`. */
  label: string
  /** Shown in the one-line form: `5h`, `7d`, `Fable`. */
  short: string
  /** 0 to 100. */
  percent: number
  /** ISO 8601. */
  resetsAt?: string
  /** When this window was observed, in ms since the epoch. */
  seenAt: number
}

/** What is known of the limits, as kept in the session and shared between sessions. */
export type Reading = {
  /** When the app last gave its complete list, in ms since the epoch; 0 when it has not. */
  listedAt: number
  windows: UsageWindow[]
}

/** Where the floating block was dropped, in character cells. */
export type Position = {
  /** The side of the chat that `gap` counts from. */
  side: 'left' | 'right'
  gap: number
  /** Rows above the lowest place. */
  up: number
}

/** What the person chose for the block. All chats share it. */
export type Choices = {
  position: Position
  isMinimized: boolean
  isClosed: boolean
}

declare module 'claude-code' {
  interface PluginState {
    Usage: {
      reading: Shaped<Reading>
      now: number
      isMinimized: boolean
      isClosed: boolean
      position: Shaped<Position>
      problem: string
    }
  }
}
