# Usage

A Claude Code plugin that shows how much of your plan you have used, so you do not have to open the settings to find out. It shows the 5-hour limit, the weekly limit and the weekly Fable limit, and keeps them up to date while you work.

This is an unofficial plugin. It is not made by Anthropic.

## What you see

### The block

In the desktop app, a small block floats above the message box:

<img src="images/block.png" width="400" alt="The usage block: a header with a grip, an arrow and an ×, then a bar, a percentage and a reset time for the 5-hour, weekly and weekly Fable limits">

Each limit has:

- the percentage used
- a bar: green below 70%, amber from 70% and red from 90%
- the time it resets, and how long that is from now

### The minimized block

Minimized, the block is one line with the percentages only:

<img src="images/minimized.png" width="400" alt="The minimized usage block: one line with the grip, 5h 9% · 7d 90% · Fable 43%, an arrow and an ×">

### The line

The same numbers are always in one line under the message box, also while the block is closed:

<img src="images/line.png" width="720" alt="The message box with the line Usage 5h 8% · 7d 90% · Fable 43% below it">

`5h` is the 5-hour limit, `7d` the weekly limit for all models and `Fable` the weekly limit for Fable.

### Where each one works

| | Block | Line | Limits kept up to date |
|---|---|---|---|
| Desktop app | Yes | Yes | 5-hour, weekly and Fable |
| Terminal | No | Yes | 5-hour and weekly |

Only limits that the app reports for your plan are shown. Without a Fable limit there is no Fable row.

## Install

You need a Claude subscription. The plugin was written against Claude Code 2.1.358.

Desktop app:

1. Click + next to the prompt box.
2. Choose Plugins, then Add marketplace.
3. Enter `pavlovt/claude-plugins`.
4. Add Usage.

Terminal:

```
claude plugin install Usage --marketplace pavlovt/claude-plugins
```

Then start a new chat. There is nothing to set up.

To update or remove it:

```
claude plugin update Usage
claude plugin uninstall Usage
```

## Use the block

| To | Do this |
|---|---|
| Move it | Drag it by the header, for example by the grip `⋮⋮` |
| Minimize it to one line, or expand it | Click the arrow or the header, or type `/usage-panel` |
| Close it | Click × |
| Show it again | Type `/usage-panel` |

The grip, the arrow and the × light up when the mouse is over them.

The block remembers where you put it and whether it is minimized or closed. All chats share this: change it in one, and the other open chats follow within about a second. New chats start the same way.

## Change the position

1. Put the mouse on the header: the grip `⋮⋮` or the title. For the minimized block that is the grip or the numbers.
2. Hold the left button and drag. The block follows the mouse.
3. Let go. The block stays there, and the place is saved.

The full and the minimized block both move this way. A click without moving the mouse minimizes or expands the block instead.

The block starts at the bottom right, just above the message box. To put it back, drag it there.

### How the place is kept

- There is one place for all chats, open and new. You cannot have a different place in each chat.
- The place is counted from the nearer side. A block at the right edge stays at the right edge when the window gets wider or narrower.
- Dropped within 4 characters of the left or right edge, the block goes to that edge. Dropped within 1 row of the lowest or highest place, it goes there.
- The full and the minimized block share the place. If you put the minimized block higher than the full one can go, the full one opens as high as it can. Minimize it, and it goes back up.

### Limits

**The block moves mostly left and right, and only a little up and down.** This is a limit of the Claude Code desktop app, not a choice of the plugin: the app lets a plugin draw only in a low, wide area above the message box, and cuts off everything outside it.

The area is:

| Direction | How far |
|---|---|
| Left and right | The whole width of the conversation |
| Up and down | Between the message box and 14 rows of text above it at most, less in a low window |

The block itself takes part of the 14 rows. The full block with three limits can move up about 3 rows, and the minimized one about 12.

So the block cannot be:

- at the top of the conversation
- in the sidebar, in the column with Environment and Connectors, or in another pane
- outside the app's window
- made larger or smaller by dragging

## How current the numbers are

- The plugin asks the app for usage about once a minute. The app may answer with numbers up to a minute old, so usage from another chat or device can show about two minutes late.
- The 5-hour and weekly numbers also update as soon as a response in the current chat reports them.
- Open chats share one reading, so many open chats do not each ask.
- Asking sends no message to a model and uses none of your plan.

What the marks mean:

| You see | It means |
|---|---|
| `Fable 8% (2h old)` in the line, `updated 2h ago` in the block | The number is more than 3 minutes old, because no newer one could be read |
| `–` instead of a percentage | The limit has reset and no new number has arrived yet |

## If something is not right

**The block is not there.**
It may be closed: type `/usage-panel`. The app also hides it while Claude asks you something, and in a very narrow window.

**The block shows only one line and has no arrow.**
There is no room for the full block. Make the window larger.

**The block covers the conversation.**
Drag it to the other side, or minimize it.

**Nothing changed after an update.**
Start a new chat. Chats that were already open may still run the old version.

## What the app does not allow

- The block cannot leave its area above the message box. See [Limits](#limits).
- The mouse cursor cannot change over the block. That is why the controls light up instead.
- The color of the line under the message box is set by Claude Code.

## Credit

Inspired by [individuum/claude-code-limits](https://github.com/individuum/claude-code-limits). No code is shared.

## License

MIT. See [LICENSE](../../LICENSE).
