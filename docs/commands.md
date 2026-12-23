# What Fleet Flow runs, reads, sends and keeps

This is the full list. The README has the short version.

## What can change something

Everything else only reads. These run only when you do something:

| What you do | What runs | When it goes out |
|---|---|---|
| Answer a question on its card on the board: press an option, press Send after picking several, or type an answer | `agent send` to the chat that asked (command 12) | 3 s later. Undo stops it until then. The worker reads the question again first |
| Send a message from an agent's card on the board | `agent send` to that agent (command 12) | At once when you press Enter or Send, after one `agent read` shows that the agent waits for no answer or permission |
| Press "Try again" when Orca did not say whether the text arrived | the same `agent send` with `--retry-request` (command 12) | At once |
| Open a card in Orca | host calls `workspace.open` or `terminal.focus`. For a pull request or a link, `shell.openExternal` | At once |
| Click the status bar item, or run "Fleet Flow: Open Board" | `plugin open` (command 9) | At once |
| Fold, open, drag, move or zoom | the plugin's own storage, `storage.set` | Shortly after |

By itself, Fleet Flow only updates its own status bar item (`statusBar.update`). It has no command that types into a terminal, creates or changes a work item, dispatches work, starts or stops an agent, or answers a permission prompt.

## The CLI commands

The worker builds every command line in `src/core/commands.js` and runs it in `src/core/runner.js`:

- through `execFile`, with the absolute path `/Applications/Orca.app/Contents/Resources/bin/orca`, never through a shell;
- with a 15 s timeout, or 75 s for `agent send`;
- after `assertAllowed` has checked the argv once more against the fixed shapes below, so a bug in a builder cannot turn into a different command.

| # | argv | When |
|---|---|---|
| 1 | `worktree ps --json` | Every round |
| 2 | `bot list --json` | Full rounds and closed-panel rounds, at most once every 60 s |
| 3 | `bot chats --bot <bot> --all --json` | Full rounds, for at most 4 bots |
| 4 | `bot item list --bot <bot> --all --limit 100 --json` | Full rounds and closed-panel rounds, for at most 4 bots |
| 4b | `bot item list --bot <bot> --limit 100 [--cursor <cursor>] --json` | Only when command 4 has more than one page: reads every open item, page by page, at most 10 pages |
| 5 | `orchestration worker-show --dispatch <ctx_…> --full --json` | Full rounds, for the dispatches that work items and messages name. A finished dispatch is asked once and never again, a live one at most every 5 s, one that was not found again after 60 s. At most 60 per round, 4 at a time |
| 6 | `orchestration inbox --limit 1000 --json` | Full rounds |
| 7 | `orchestration run-list --limit 100 [--cursor <cursor>] --json` | Full rounds, when a message names a run that was not looked up in the last 60 s. Reads page by page, stops once every such run is found, at most 10 pages |
| 8 | `orchestration run-show --id <run_…> --full --json` | Full rounds, at most once every 60 s per run, only for runs that messages name |
| 9 | `plugin open <key> --panel fleet-flow --json` | Only when you click the status bar item or run "Fleet Flow: Open Board" |
| 10 | `bot item show <uid> [--after <event>] --json` | For the open questions on the board and in the sidebar, once for both, and once more right before an answer is sent. Also for the newest comment of each work item card on the board, at most 6 per request, and again only when the item changed. It follows the pages until the end of the item's history |
| 11 | `agent read <orca_session_id:…> --limit 60 --json` | For the conversations on the editor tab's board, at most 6 per request and 3 at a time, and once before an answer or a message is sent |
| 12 | `agent send --id <orca_session_id:…> --text=<text> [--retry-request <id>] --json` | Only when you press an option, send a typed answer, or send a message from an agent's card |

Commands 1 to 8, 10 and 11 only read. Command 9 shows the Fleet Flow panel. No host API call opens a given plugin panel, so this is the only way to do it.

For command 9 the worker reads its module URL. It uses the key from an install directory ending in `plugins/<owner>.fleet-flow/<hash>/` when the owner matches a GitHub owner name and the hash has 64 lowercase hexadecimal digits. Other directories use `local.fleet-flow`. Only that exact key passes the command check.

Command 12 is the only one that writes. It sends text to a chat, and Orca records it as a message from you:

- An answer waits 3 s, so you can undo it. Then the worker reads the question again, and sends nothing when it is closed, has changed, or cannot be read.
- A message is not sent while the agent waits for an answer or a permission.
- The text is one argument that starts with `--text=`, so it can never become another option. Text that starts with `/` or has control characters is refused.
- Pressing twice sends once. When Orca does not say whether the text arrived, "Try again" repeats the same request with `--retry-request`, which never sends twice.

The other commands use constants and format-checked values from the CLI:

- a bot name starts with a letter or digit, then up to 63 letters, digits, spaces, `.`, `_` or `-`, so it can never look like a flag;
- a dispatch id is `ctx_` and 12 hex digits;
- a run id is `run_` and 12 hex digits, or `run_unbound`;
- an item id and a request id are UUIDs, a chat is `orca_session_id:` and a UUID, an event is `e` and digits, a work item cursor is two numbers joined by `:`, a run cursor is up to 400 letters, digits, `_` or `-`, starting with a letter or digit, with up to two `=` at the end.

### Rounds

The schedule lives in `src/worker.js` and `src/core/collector.js`.

- **Panel open:** `worktree ps` alone every second, and a full round (commands 1 to 8) every 5 s.
- **Panel closed:** a smaller round every 10 s: `worktree ps`, `bot list` (at most once a minute) and `bot item list`. It keeps the status bar current.
- **Events:** `agent.status.changed`, `workspace.created` and `workspace.removed` start one extra round 150 ms later, full while the panel is open.
- **When the panel counts as open:** the panel pings the worker every 3 s while it is on screen (the editor tab every 1.5 s). The worker counts it as open for 8 s after the last ping.
- **One round at a time:** a round never overlaps another one.

## The fields it keeps

`src/core/pick.js` is the first code that touches CLI output. It copies the fields below, by name, and drops everything else. Report bodies, and the bodies of messages in the `orchestration` inbox, are never copied.

| Command | Fields kept |
|---|---|
| `worktree ps` | worktree id, path, repository, display name, bot, whether it is a bot home, workspace kind, status, last activity. The linked PR: number, state, title, checks status, and its URL only when it starts with `https://github.com/`. Each agent: pane key, session id, address, agent type, state, when the state started, conversation name, tool name, the pane key of the agent that started it, how many sub-agents it has, and the main agent's state and outcome |
| `bot list` | id, name |
| `bot chats` | id, title, closed, home, last activity |
| `bot item list` | id, number, title, status, the open question's text and its event id, what a waiting item waits for, chat id, last activity, closed time, each link's kind, and the dispatch id of dispatch links |
| `bot item show` | for a question that waits for you: its event id, the chat that asked, the questions, their options with details, the recommended one, and the background text. For a work item card: the text of its newest comment (at most 900 characters) and its time. Attachment paths written as `@"/…"` are left out of both |
| `agent read` | whether a turn is running, and the newest 60 entries: who said it, the text (at most 6000 characters each), tool names and states, open questions. Mail between agents is split into sender, subject and body |
| `worker-show` | dispatch id, state, workspace path, terminal address, and the pane key of the agent that got the work. `--full` is needed for that last one; everything else in the full record is dropped |
| `inbox` | message id, type, from, to, and the dispatch, task, session and request ids in its payload |
| `run-list` | run ids, the cursor of the next page |
| `run-show` | run id, coordinator address |

`src/core/text.js` checks every value on its way in:

- Free text (titles, display names, repository, conversation and tool names) is put on one line and cut to 48 characters. Bot names are not cut: their format check allows at most 64 characters.
- States and kinds must look like a short word, ids like printable ASCII, and numbers must be finite. Anything else becomes a blank or `unknown`.

## What reaches the panel

The worker builds a snapshot (`src/core/snapshot.js`) and sends it to the panel. It holds:

- cards: an id, a kind, a state and its word, a title, a sub-line, a time, a badge, a dispatch tag, the parent card and group, whether it can be clicked, an open question's text or what an item waits for, and for a PR its GitHub link;
- lines between cards: the two card ids, a kind, a state, and a label made of message types or dispatch states (short words that passed the format check) and counts, such as "question 1 · done 2" or "dispatch running ×2";
- groups: an id, a kind, a title (a bot or repository name) and counts;
- totals, a phase, and each failed command as its name and an error code.

Workspace paths, pane keys and terminal addresses stay in the worker, in a table keyed by card id. The panel sends back a card id, and the worker looks up what to open there.

Both pages ask for the options of an open question by card id. The board, in the editor tab or the sidebar's full view, also asks for the newest comment of a work item, and the newest part of a conversation. When you answer or write, it sends the card id with the options you picked or the words you typed. The worker looks up which chat that is.

The snapshot, the conversations, the comments and what you send live in memory only: they are never written to a file or to storage, never logged, and never sent anywhere. The only things written to the plugin's storage are the view preferences below. They hold numbers, true or false, and card and group ids, which are hashes or fixed words, never names, titles or messages.

## Host API calls and the four permissions

| Permission | What uses it |
|---|---|
| `workspace:read` | `workspace.list` (find a workspace id by its path), `terminal.list` (find an agent's terminal), the `workspace.created` and `workspace.removed` events |
| `agent:read` | the `agent.status.changed` event |
| `workspace:write` | `workspace.open` and `terminal.focus`, only when you click a card |
| `storage:own` | the panel's `storage.get` and `storage.set` for `side7.quiet` (the ids of the quiet lines you opened), `side8.full` (list or full view), on the board `board6.pins` (cards you placed), `board6.folded`, `board6.keep` (pinned cards) and `board5.quiet` (what is open), and for each place of the board where you look and whether Activity is open: `board6.camera` and `board6.activity` in the editor tab, `side8.camera` and `side8.activity` in the full view. `storage.onDidChange` tells one open board what the other changed |

Calls that need no permission:

- The worker calls `statusBar.update`, and posts to the plugin's own pages: `fleet.snapshot`, and `fleet.focus` when a click in the sidebar should show a card on the board. Every board in view goes to the card at once and answers with `fleet.shown`. A board that missed the post gets the same request with its next `fleet.ping`, and moves only once. If no board shows the card within 1.7 seconds, the click opens it in Orca.
- The panel calls `plugin.request` (`fleet.hello`, `fleet.ping`, `fleet.open`, `fleet.ask`, `fleet.answer`, on the board `fleet.talks`, `fleet.notes`, `fleet.say`, and in the editor tab `fleet.shown`), and `shell.openExternal` when you click a PR card or a link in a question's background.
- The editor tab calls `document.get` once, to tell Orca the page is ready. It never reads or changes the `.fleetflow` file's content.

## What the worker logs

The worker logs counts and error codes, never CLI text or what you type:

- `round <kind> failed: <code>`, `statusBar.update failed: <code>`, `plugin open failed: <code>`, `workspace.list failed: <code>`;
- `an answer was not confirmed: <reason> <code>`, `a message was not confirmed: <reason> <code>`;
- once: how many `workspace.list` rows matched a CLI row by path, and how many of those had the same id;
- once: four true/false values about the first `agent.status.changed` event;
- on an agent click: how many terminals `terminal.list` returned, and whether one matched.

The runner never logs or returns the CLI's stdout, stderr or error object. A failed command comes back as an error code only.
