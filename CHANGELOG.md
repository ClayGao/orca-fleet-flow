# Changelog

## 0.1.0

First release.

- A live board in the right sidebar: bots, chats, work items, workspaces, agents and pull requests as small cards, wired parent to child and coloured by state.
- Left to right when the sidebar is wide enough, top to bottom with one line per card when it is not.
- "◆ Your call" on anything waiting for you; quiet branches fold into a line of chips.
- ✉ on a card draws its message lines.
- A click opens a card's workspace, its agent's terminal, the bot's home, or the pull request.
- The same board as an editor tab, from "Fleet Flow Board (works in a split)" in the + menu.
- A status bar item: "N running · N waiting", or "idle", amber when something waits for you.
- Reads Orca through eight read-only `orca` CLI commands, keeps only an allowlist of fields, and never types into a terminal, sends a message or dispatches work.
