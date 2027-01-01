<img src="images/banner.png" alt="claude-plugins: plugins for Claude Code. Small, where you work. A chat with the usage block over it, showing the 5-hour, weekly and Fable limits." width="100%">

# claude-plugins

Plugins for Claude Code.

| Plugin | What it does |
|---|---|
| [Usage](plugins/usage) | Shows how much of your plan you have used: 5-hour, weekly and weekly Fable. |

Each plugin is installed separately.

## Usage

A small block above the message box that you can drag, minimize and close:

<img src="plugins/usage/images/block.png" width="400" alt="The usage block: a bar, a percentage and a reset time for the 5-hour, weekly and weekly Fable limits">

Minimized, it is one line:

<img src="plugins/usage/images/minimized.png" width="400" alt="The minimized usage block: one line with the grip, 5h 9% · 7d 90% · Fable 43%, an arrow and an ×">

The same numbers are also in a line under the message box:

<img src="plugins/usage/images/line.png" width="720" alt="The message box with the line Usage 5h 8% · 7d 90% · Fable 43% below it">

[Read how to use it](plugins/usage), or see the [project page](https://pavlovt.github.io/projects/claude-plugins/).

## Install

Desktop app:

1. Click + next to the prompt box.
2. Choose Plugins, then Add marketplace.
3. Enter `pavlovt/claude-plugins`.
4. Add the plugin you want.

Terminal:

```
claude plugin install Usage --marketplace pavlovt/claude-plugins
```

## License

MIT. See [LICENSE](LICENSE).
