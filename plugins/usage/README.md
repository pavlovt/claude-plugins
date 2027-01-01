# usage

Shows how much of your plan you have used.

This is an unofficial plugin. It is not made by Anthropic.

## What it shows

- 5-hour, weekly and weekly Fable usage.
- A panel with a bar, a percentage and the reset time for each.
- One line in the bar under the message box, for example `usage 5h 12% · 7d 40% · Fable 8%`. Claude Code sets its color.

A limit that has passed its reset time shows a dash until a new reading arrives. A number more than 3 minutes old is marked with its age, in the panel and in the line, for example `Fable 8% (2h old)`.

## How it refreshes

- A timer redraws the countdown every 15 seconds and asks the app for usage every 60 seconds.
- The app keeps its own answer for up to a minute, so usage from other sessions can show about two minutes late.
- 5-hour and weekly usage also update as soon as a response in this session reports them.
- Sessions share the reading, so many open sessions do not each ask.
- Refreshing makes no model request and uses no tokens.

## Minimize

Click the button at the top of the panel, or run `/usage-panel`. The minimized panel shows one line. `/usage-panel` also opens the panel if it is closed.

## Limits

- The app decides where the panel sits. The plugin asks for the small form in the right column; app 20.10192 opens it as a tab of the side panel instead.
- In a terminal session only 5-hour and weekly are updated. Fable needs the desktop app.
- You need a Claude subscription.
- Written against Claude Code 2.1.358.

## Credit

Inspired by [individuum/claude-code-limits](https://github.com/individuum/claude-code-limits). No code is shared.
