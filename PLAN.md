# Plan: `usage` plugin, trial

Goal: plan usage (5-hour, weekly, weekly Fable) that is always current, as a block at the right
of the desktop app's conversation and as one line under the message box.

## Why the original goes stale

`claude-code-limits` changes its numbers only on `session.measure`, which follows a response in the
same session. An idle session misses what other sessions use, a window that resets keeps its old
percentage, and the "in 3h 39m" text stands still.

## How this one refreshes

1. Every 15 s: redraw the countdown and take a newer reading that another session has stored.
2. Every 60 s: ask the app (`ccd_session_mgmt` / `get_usage`, which includes Fable). Sessions share
   the reading and the time of the last attempt in `$.store`, so many sessions make one call.
3. `session.measure` updates 5-hour and weekly at once. It is the only source in a terminal.
4. For each window the newest reading wins. The app answers from a cache up to 60 s old, so its
   answers are dated 60 s back. For the same reason there is no extra request after a turn.
5. The app's answer is the complete list: a limit it no longer reports goes away.
6. A window past its reset time shows a dash, not its old percentage.
7. If refreshing fails, the last numbers stay, each marked with its age once it is over 3 min old.
   It retries after 15 s, then at longer intervals up to 2 min.

## Steps

| # | Step | Model, effort | Why |
|---|---|---|---|
| 1 | Plan and design | Opus, main session | Decides the refresh rules |
| 2 | `hooks/usage.ts`: parse, merge, format; its tests | Sonnet, medium | Pure functions with a fixed contract |
| 3 | `hooks/register.tsx`: refresh, panel, line, command; its tests | Opus, main session | Timing and plugin API details |
| 4 | Validate, type-check, run tests | Opus, main session | Commands only |
| 5 | Independent review | Opus, high | Races and stale data are easy to miss |
| 6 | README, marketplace file | Sonnet, low | Writing from a finished plugin |
| 7 | Trial in the app | Opus, main session, with the user | Only the app shows the seat and clicks |

Publishing on GitHub comes after the trial works.

## What the trial showed

- A plugin may call the app's usage tool, so Fable works.
- The panel opens as a tab of the side panel, not in the right column. App 20.10192 has two ways to
  seat a plugin there. The small form (`placement: 'widget'`) is behind a switch that Anthropic sets
  from its servers. The `rail` placement is dropped by Claude Code 2.1.358 before the app sees it.
  So the block floats above the message box instead (`BesidePrompt`), and no tab is opened.
- Only `Box`, `Text` and `Client` may be drawn there, without a mouse cursor or hover styles. One `Client`
  (`block.tsx`) covers the whole area and draws the block itself: a drag that goes through the hooks
  module for each step showed seconds late.
- The side panel tab was removed in 0.6.0 at the user's request. `/usage-panel` opened it whenever the
  session did not yet list the desktop app among its surfaces.
- The app cuts the floating layer 14 rows above the message box (`floatRows`), so the block can be
  dragged left and right but not to the top of the chat. No other place for a plugin reaches there.
- The plugin's name is `Usage` with a capital because the app writes it in front of the line.
- The line is now the status line under the message box. The app draws it gray and the color cannot
  be set. A white line beside the message box (0.3.0) was tried and dropped: the user prefers this spot.
