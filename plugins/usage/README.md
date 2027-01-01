# Usage

Shows how much of your plan you have used.

This is an unofficial plugin. It is not made by Anthropic.

## What it shows

- 5-hour, weekly and weekly Fable usage. Only limits that the app reports for your plan are shown, so without a Fable limit there is no Fable row.
- A small block with a bar, a percentage and the reset time for each. In the desktop app it floats above the message box, at the right until you move it.
- One line in the bar under the message box, for example `Usage 5h 12% · 7d 40% · Fable 8%`. Claude Code sets its color.

A limit that has passed its reset time shows a dash until a new reading arrives. A number more than 3 minutes old is marked with its age, in the block and in the line, for example `Fable 8% (2h old)`.

## How it refreshes

- A timer redraws the countdown every 15 seconds and asks the app for usage every 60 seconds.
- The app keeps its own answer for up to a minute, so usage from other sessions can show about two minutes late.
- 5-hour and weekly usage also update as soon as a response in this session reports them.
- Sessions share the reading, so many open sessions do not each ask.
- Refreshing makes no model request and uses no tokens.

## Move

Drag the block by its colored header, marked `⋮⋮`. It can go anywhere between the left and the right edge of the conversation, and goes to an edge when dropped near one. The place is kept for new sessions, and chats that are already open follow.

The app lets it go 14 rows above the message box at most. So the minimized block can move up about 12 rows and the full one about 3, and neither reaches the top of the conversation.

## Close and minimize

Click × at the top right of the block to close it. It stays closed in new sessions too, until you run `/usage-panel`. The line under the message box stays.

Chats that are already open follow within about a second: move, minimize or close the block in one, and it is the same in all.

Click the rest of the header to minimize the block, or run `/usage-panel`. The minimized block shows one line. The control under the pointer lights up, because the app does not let a plugin change the mouse cursor there.

## Limits

- The block is not in the column with Environment and Connectors. App 20.10192 does not let a plugin draw there.
- In a narrow window the block covers part of the conversation. Where the full block does not fit, it shows one line.
- The app hides the block while it asks you something.
- The block is only in the desktop app. A terminal and VS Code have the line alone.
- In a terminal session only 5-hour and weekly are updated. Fable needs the desktop app.
- You need a Claude subscription.
- Written against Claude Code 2.1.358.

## Credit

Inspired by [individuum/claude-code-limits](https://github.com/individuum/claude-code-limits). No code is shared.
