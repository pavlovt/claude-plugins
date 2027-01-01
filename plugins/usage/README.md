# Usage

Shows how much of your plan you have used.

This is an unofficial plugin. It is not made by Anthropic.

## What it shows

- 5-hour, weekly and weekly Fable usage.
- A small block with a bar, a percentage and the reset time for each. In the desktop app it floats at the bottom right of the conversation, above the message box.
- One white line level with the row under the message box, to its right, for example `Usage 5h 12% · 7d 40% · Fable 8%`. Where there is no room beside the message box, the line moves into that row, where the app draws it gray.

A limit that has passed its reset time shows a dash until a new reading arrives. A number more than 3 minutes old is marked with its age, in the block and in the line, for example `Fable 8% (2h old)`.

## How it refreshes

- A timer redraws the countdown every 15 seconds and asks the app for usage every 60 seconds.
- The app keeps its own answer for up to a minute, so usage from other sessions can show about two minutes late.
- 5-hour and weekly usage also update as soon as a response in this session reports them.
- Sessions share the reading, so many open sessions do not each ask.
- Refreshing makes no model request and uses no tokens.

## Minimize

Click the top row of the block, or run `/usage-panel`. The minimized block shows one line. In a terminal or VS Code the block is a panel, and `/usage-panel` also opens it if it is closed.

## Limits

- The block is not in the column with Environment and Connectors. App 20.10192 does not let a plugin draw there.
- In a narrow window the block covers part of the conversation. Where the full block does not fit, it shows one line.
- The app hides the block while it asks you something.
- In a terminal session only 5-hour and weekly are updated. Fable needs the desktop app.
- You need a Claude subscription.
- Written against Claude Code 2.1.358.

## Credit

Inspired by [individuum/claude-code-limits](https://github.com/individuum/claude-code-limits). No code is shared.
