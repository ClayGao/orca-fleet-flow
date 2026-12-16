# Fleet Flow

An Orca plugin that draws a live board of what every bot and agent is working on, and which ones are waiting for you.

![Fleet Flow in the dark theme, with sample data](media/cover.png)

## What you get

- **A board in the right sidebar.** Bots, chats, work items, workspaces, agents and pull requests are small cards, wired parent to child and coloured by state: running, waiting, failed or quiet.
- **Left to right, or top to bottom.** When the sidebar is wide enough the board runs left to right, one column per level. When it is narrow, it runs top to bottom with one line per card.
- **What needs you stands out.** Anything waiting for you gets a "◆ Your call" button. Quiet branches fold into a line of small chips that opens on click.
- **Message lines on demand.** Click ✉ on a card to draw the dispatches, questions and handoffs it exchanged.
- **One click to get there.** A card opens its workspace, its agent's terminal, the bot's home, or the pull request.
- **A tab beside your work.** "Fleet Flow Board (works in a split)" in Orca's + menu opens the same board as an editor tab, which can sit in a split next to a terminal.
- **A status bar item.** It shows "N running · N waiting", or "idle", and turns amber when something waits for you. Click it to open the board, but see the known limits below.

## Install

```sh
orca plugin install ClayGao/orca-fleet-flow
```

Fleet Flow runs its own code, so Orca asks before installing it. The first run stops with `approval_required`, lists what Fleet Flow would be allowed to do, and prints the same command ending in `--approve <fingerprint>`. Read the list, then run that command. Then pick Fleet Flow in the right sidebar.

What Orca will list:

| Orca asks for | Fleet Flow uses it to |
|---|---|
| `trusted-worker` | Run its worker, a Node.js process on your machine, which reads the `orca` CLI |
| `workspace:read` | Find the workspace or terminal a card points at, and refresh when a workspace is created or removed |
| `agent:read` | Refresh when an agent's status changes |
| `workspace:write` | Open a workspace or focus a terminal when you click a card |
| `storage:own` | Remember which groups you folded and which quiet rows you opened |

## What it reads, and what it never does

- **Read-only commands.** The worker runs the `orca` CLI directly, without a shell, and only these commands:
  - `worktree ps`, `bot list`, `bot chats`, `bot item list`;
  - `orchestration worker-show`, `orchestration inbox`, `orchestration run-list`, `orchestration run-show`.
- **Every command line is checked.** Right before it runs, it is compared with a fixed list of shapes, and anything else is refused. The allowed arguments include constants, the key of this plugin, and format-checked ids and bot names from the CLI.
- **Only a few fields are kept.** As soon as output arrives, the worker copies out a short list of fields and drops the rest. Prompts, replies, item questions, report bodies, comments and message bodies are never kept.
- **What reaches the board:**
  - the names of bots, repositories and workspaces;
  - the titles of chats, work items and pull requests;
  - an agent's type, conversation name and the tool it is using;
  - states, times and counts;
  - a pull request's number, checks and GitHub link.

  Each of these text fields is cut to 48 characters as it is read. Bot names are not cut, but their format check allows at most 64 characters. All of it goes onto the page as plain text, never as HTML.
- **The board's data is not saved.** It stays in the worker's memory. The plugin's storage holds only which groups you folded and which quiet rows you opened, as ids.
- **Logs hold counts and error codes**, never CLI text.
- **How often it reads.** While the board is open, it reads `worktree ps` every second and runs the full list every 5 s. While it is closed, a smaller round every 10 s keeps the status bar current.
- **What a click opens.** A click on a card sends only the card's id to the worker, which looks up what to open:
  - a workspace card opens that workspace;
  - an agent card focuses the agent's terminal, or opens its workspace when the terminal cannot be found;
  - a bot, chat, work item or "Your call" card opens the bot's home workspace;
  - a pull request card opens it in your browser, only when its link starts with `https://github.com/`. Orca may ask you first.
- **The one command that is not a read.** Clicking the status bar item, or running "Fleet Flow: Open Board", opens the panel with `orca plugin open <key> --panel fleet-flow --json`. A GitHub install uses its installed key. A development folder uses `local.fleet-flow`.
- **What it never does.** It never types into a terminal, sends a message, creates or answers a work item, dispatches work, or starts or stops an agent. No command on its list does any of that. Besides reading, the only things it asks Orca to do are open a workspace, focus a terminal, open a pull request link you clicked, show its own panel, and update its own status bar item. The plugin makes no network requests of its own.

The full lists are in [docs/commands.md](docs/commands.md).

## Requirements

- Orca 1.4.300 or later (`engines.orca` is `>=1.4.300`).
- macOS, with Orca installed at `/Applications/Orca.app`. The worker runs the CLI at `/Applications/Orca.app/Contents/Resources/bin/orca`.

Known limits:

- It reads at most 4 bots.
- A message whose sender or receiver does not match a card exactly is drawn as an "unmatched end" instead of being guessed.

## Develop

Needs Node 22 or later. Nothing to install: the repository has no dependencies.

```sh
npm test                          # node --test over test/*.test.js
node dev/serve.mjs 4178           # preview with made-up data at http://127.0.0.1:4178/dev/preview.html
orca plugin validate . --json
orca plugin inspect . --json      # permissions: workspace:read, agent:read, workspace:write, storage:own
orca plugin dev load . --json     # load this folder into Orca; it asks you to approve first
```

The preview, the tests and the images use only the made-up data in `test/fixtures.js`. Never put real CLI output in this repository.

- [docs/development.md](docs/development.md): the dev scripts, including the headless preview, motion and image tools.
- [docs/design.md](docs/design.md): how the board is laid out, and why.
- [docs/commands.md](docs/commands.md): every command, field and permission.
- [docs/verify-in-orca.md](docs/verify-in-orca.md): what to check once it is loaded in Orca.

## License

MIT. See [LICENSE](LICENSE).
