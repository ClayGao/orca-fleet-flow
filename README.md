# Fleet Flow

An Orca plugin that draws a live board of what every bot and agent is working on, and lets you answer the ones that are waiting for you.

![The board in the dark theme, with sample data: a bot's conversation, two yellow question cards with options, and a running agent](media/cover.png)

## What you get

**The board, in an editor tab.** Pick "Fleet Flow Board (works in a split)" in Orca's + menu. It can sit in a split next to a terminal.

- **Read it left to right.** A bot's chats, then its work items, then the workspaces with the agents doing them, then the agents those agents started. Lines show what led to what, and a line moves only while the agent at its end is running.
- **Everything is open.** Running agents show their conversation, and work items show their newest comment. Only the quiet ones are folded, at the bottom.
- **Answer on the card.** A question that waits for you is a yellow card with its background and options. Pick one, pick several, or type your own answer. It goes out after 3 seconds, and Undo stops it until then.
- **Write to an agent.** Type in the box on its card. Enter sends, Shift+Enter starts a new line, and the button in the card's corner makes the conversation larger.
- **Find what matters.** The Activity list shows what needs you, what runs, what just failed and what just finished. Click a row, or a number in the toolbar, to go there.
- **Fold what you are not reading.** The arrow on a card shows only its title. "Collapse all" and "Expand all" in the bottom bar fold or open every card, and each undoes the other.
- **Keep a card open.** The pin on a card keeps it open: Collapse all and a restart leave it open, and a pinned agent card stays on the board after its agent ends. Click the pin again to let it fold.
- **Right-click for more.** A card's menu has Keep open, Collapse or Expand, the larger conversation, Go to this card, Open in Orca, its pull request, and "Put back in place" for a card you moved. On the background it has Expand all, Collapse all, See all, Tidy up and the Activity list. With a card's title focused, Shift+F10 opens the same menu. A text box and selected text keep the browser's own menu.
- **Arrange it your way.** Drag cards, and they stay where you put them. "Tidy up" restores the default layout, and "Undo" brings yours back.
- **Move around.** Scroll or drag the background to move, and hold Cmd or Ctrl and scroll, or pinch, to zoom. `0` shows everything, `1` is 100%, and Esc goes back.

![Pressing an option: the answer counts down, with an Undo button](docs/shots/board-answer-light.png)

**The same look, in the right sidebar.** The sidebar uses the board's cards and colours, one under the other.

- **What needs you comes first.** Questions are the same yellow cards, with the same options. Press one there, and it goes out after 3 seconds unless you press Undo.
- **Then what runs, what failed, what waits and what is done.** Each workspace is a frame around its agents, in the same colour as on the board.
- **Quiet work stays folded.** It is one line per repository, with a number. Click a line to open it in place.
- **The numbers jump.** Click "need you", "running" or "waiting" at the top to go to that part.
- **It holds still.** Nothing in "Needs you" moves while you point at it, type, or have an answer counting down.
- **One click to get there.** A click on a card or a row opens its workspace, its agent's terminal, the bot's home, or the pull request. While the board is in view, the first click shows the card there.

The list does not show how the work is connected or what the agents say. For that, use the board or the full view. From 720 px wide the list has two columns, with the questions on the left.

![The right sidebar with sample data, light and dark, and with more questions](media/screenshot-sidebar.png)

**Full view.** The button with four arrows, beside "Live", turns the sidebar into the board itself: the same cards, lines, conversations, answers, folds, pins and menu, at full size. Drag or scroll to see the rest. Press it again to go back to the list.

- **Any width works, wider shows more.** Orca does not let a plugin change the sidebar's width: drag the sidebar's edge yourself.
- **One board, two places.** Where you put cards, what you folded and what you pinned is the same here and in the editor tab. Where you are looking is kept for each.
- **It remembers.** The sidebar opens the way you left it. Text you were typing and options you had picked are still there when you switch. An answer that is counting down is cancelled, and its card says "Not sent".

![The right sidebar in full view, 394 px and 800 px wide, with sample data](docs/shots/side-full.png)

**A status bar item.** It shows "N running · N waiting", or "idle", and turns amber when something waits for you. Click it to open the sidebar.

## Install

```sh
orca plugin install ClayGao/orca-fleet-flow
```

Fleet Flow runs its own code, so Orca asks before installing it. The first run stops with `approval_required`, lists what Fleet Flow would be allowed to do, and prints the same command ending in `--approve <fingerprint>`. Read the list, then run that command. Then pick Fleet Flow in the right sidebar, or "Fleet Flow Board (works in a split)" in the + menu.

To update later, run `orca plugin update <plugin-key>`. Orca asks for approval again only when a new version wants more access than you approved. [CHANGELOG.md](CHANGELOG.md) says what each version changes.

What Orca will list:

| Orca asks for | Fleet Flow uses it to |
|---|---|
| `trusted-worker` | Run its worker, a Node.js process on your machine, which reads the `orca` CLI, and sends an agent the answer you press or the message you type |
| `workspace:read` | Find the workspace or terminal a card points at, and refresh when a workspace is created or removed |
| `agent:read` | Refresh when an agent's status changes |
| `workspace:write` | Open a workspace or focus a terminal when you click a card |
| `storage:own` | Remember how you left the board: what you folded or opened, where you put cards, where you were looking, and whether the sidebar shows the list or the full view |

## What it reads, what it sends, and what it never does

- **What it reads.** The worker runs the `orca` CLI directly, without a shell. These commands only read:
  - `worktree ps`, `bot list`, `bot chats`, `bot item list`, `bot item show`;
  - `orchestration worker-show`, `orchestration inbox`, `orchestration run-list`, `orchestration run-show`;
  - `agent read`, for the conversations on the board, in the editor tab and in the sidebar's full view. The sidebar's list shows none. Right before an answer is sent, from either page, the worker reads that chat once to see if it is busy.
- **What it sends.** One command writes: `agent send`. It runs only when you act on the board or in the sidebar:
  - you press an option, or type an answer, on a question card, on the board or in the sidebar. It goes out after 3 seconds, and Undo stops it until then. The chat that asked gets the text of your answer and one line that names the question;
  - on the board, or in the sidebar's full view, you type a message on an agent's card and press Enter or Send. The agent gets the words you typed.

  Orca records the text as a message from you. An agent that is busy reads it when its current turn ends. Permission prompts cannot be answered from Fleet Flow; the button takes you to Orca.
- **Every command line is checked.** Right before it runs, it is compared with a fixed list of shapes, and anything else is refused. The allowed arguments are constants, the key of this plugin, format-checked ids and bot names from the CLI, and the text you send. That text is always one argument, so it is never run as a command or read as an option.
- **Only a few fields are kept.** As soon as output arrives, the worker copies out a short list of fields and drops the rest. Report bodies, and the bodies of messages in the `orchestration` inbox, are never kept.
- **What reaches the board and the sidebar:**
  - the names of bots, repositories and workspaces;
  - the titles of chats, work items and pull requests;
  - an agent's type, conversation name and the tool it is using;
  - states, times and counts;
  - a pull request's number, checks and GitHub link;
  - the text of open questions with their options and background, and what a waiting item waits for;
  - on the board and in the full view only, the newest comment of a work item, and the newest messages of the conversations it shows, with the names of the tools they used.

  Names and titles are cut to 48 characters as they are read. Longer text has its own limits. Bot names are not cut, but their format check allows at most 64 characters. All of it goes onto the page as plain text, never as HTML.
- **The board's data is not saved to disk.** Conversations, questions, comments and what you type stay in memory, in the worker and on the open pages. The plugin's storage holds only how you left the board and the sidebar: which view the sidebar shows, ids of what you folded, opened or pinned open, card positions, and the camera.
- **Logs hold counts and error codes**, never CLI text or what you type.
- **How often it reads.** While the board or the sidebar is open, it reads `worktree ps` every second and runs the full list every 5 s. While both are closed, a smaller round every 10 s keeps the status bar current. The board, in the editor tab or in the sidebar's full view, also reads the conversations it shows, each about every 2.5 s, or every 5 s when it is out of view. It stops while the page is not on screen.
- **What a click opens.** Opening a card sends only the card's id to the worker, which looks up what to open:
  - a workspace card opens that workspace;
  - an agent card focuses the agent's terminal, or opens its workspace when the terminal cannot be found;
  - a bot, chat, work item or question opens the bot's home workspace;
  - a pull request opens in your browser, only when its link starts with `https://github.com/`. Orca may ask you first.

  In the sidebar's list, a click on an agent's card, a question's title or a row opens it. While the board is in view, the first click shows the card on the board instead, and a second click within 10 seconds opens it. On the board and in the full view, a click on a title opens it, and a click elsewhere on a card selects it.
- **Opening the panel.** Clicking the status bar item, or running "Fleet Flow: Open Board", opens the panel with `orca plugin open <key> --panel fleet-flow --json`. A GitHub install uses its installed key. A development folder uses `local.fleet-flow`.
- **What it never does.** It never sends anything by itself: every `agent send` starts with your press or your Enter. It never types into a terminal, creates or changes a work item, dispatches work, starts or stops an agent, or answers a permission prompt. Besides reading and that one command, the only things it asks Orca to do are open a workspace, focus a terminal, open a pull request link you clicked, show its own panel, and update its own status bar item. The plugin makes no network requests of its own.

The full lists are in [docs/commands.md](docs/commands.md).

## Requirements

- Orca 1.4.300 or later (`engines.orca` is `>=1.4.300`).
- macOS, with Orca installed at `/Applications/Orca.app`. The worker runs the CLI at `/Applications/Orca.app/Contents/Resources/bin/orca`.

Known limits:

- It reads at most 4 bots, and only bots whose name uses the letters A to Z, digits, spaces, `.`, `_` and `-`.
- No command opens the board directly. Use the + menu, or open a `.fleetflow` file.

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
