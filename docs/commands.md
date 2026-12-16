# What Fleet Flow runs, reads and keeps

This is the full list. The README has the short version.

## The nine CLI commands

The worker builds every command line in `src/core/commands.js` and runs it in `src/core/runner.js`:

- through `execFile`, with the absolute path `/Applications/Orca.app/Contents/Resources/bin/orca`, never through a shell;
- with a 15 s timeout;
- after `assertAllowed` has checked the argv once more against the nine fixed shapes below, so a bug in a builder cannot turn into a different command.

| # | argv | When |
|---|---|---|
| 1 | `worktree ps --json` | Every round |
| 2 | `bot list --json` | Full rounds and closed-panel rounds, at most once every 60 s |
| 3 | `bot chats --bot <bot> --all --json` | Full rounds, for at most 4 bots |
| 4 | `bot item list --bot <bot> --all --limit 100 --json` | Full rounds and closed-panel rounds, for at most 4 bots |
| 5 | `orchestration worker-show --dispatch <ctx_…> --json` | Full rounds, for the dispatches that work items and messages name. A finished dispatch is asked once and never again, a live one at most every 5 s, one that was not found again after 60 s. At most 60 per round, 4 at a time |
| 6 | `orchestration inbox --limit 1000 --json` | Full rounds |
| 7 | `orchestration run-list --json` | Full rounds |
| 8 | `orchestration run-show --id <run_…> --full --json` | Full rounds, at most once every 60 s per run |
| 9 | `plugin open <key> --panel fleet-flow --json` | Only when you click the status bar item or run "Fleet Flow: Open Board" |

Commands 1 to 8 only read. Command 9 is the one that is not a read: it shows the Fleet Flow panel. No host API call opens a given plugin panel, so this is the only way to do it.

For command 9 the worker reads its module URL. It uses the key from an install directory ending in `plugins/<owner>.fleet-flow/<hash>/` when the owner matches a GitHub owner name and the hash has 64 lowercase hexadecimal digits. Other directories use `local.fleet-flow`. Only that exact key passes the command check.

Commands 1 to 8 use constants and format-checked values from the CLI:

- a bot name starts with a letter or digit, then up to 63 letters, digits, spaces, `.`, `_` or `-`, so it can never look like a flag;
- a dispatch id is `ctx_` and 12 hex digits;
- a run id is `run_` and 12 hex digits, or `run_unbound`.

### Rounds

The schedule lives in `src/worker.js` and `src/core/collector.js`.

- **Panel open:** `worktree ps` alone every second, and a full round (commands 1 to 8) every 5 s.
- **Panel closed:** a smaller round every 10 s: `worktree ps`, `bot list` (at most once a minute) and `bot item list`. It keeps the status bar current.
- **Events:** `agent.status.changed`, `workspace.created` and `workspace.removed` start one extra round 150 ms later, full while the panel is open.
- **When the panel counts as open:** the panel pings the worker every 3 s (the editor tab every 1.5 s). The worker counts it as open for 8 s after the last ping.
- **One round at a time:** a round never overlaps another one.

## The fields it keeps

`src/core/pick.js` is the first code that touches CLI output. It copies the fields below, by name, and drops everything else. Prompts, replies, item questions, report bodies, comments and message bodies are never copied.

| Command | Fields kept |
|---|---|
| `worktree ps` | worktree id, path, repository, display name, bot, whether it is a bot home, workspace kind, status, last activity. The linked PR: number, state, title, checks status, and its URL only when it starts with `https://github.com/`. Each agent: pane key, session id, address, agent type, state, when the state started, conversation name, tool name, how many sub-agents it has, and the main agent's state and outcome |
| `bot list` | id, name |
| `bot chats` | id, title, closed, home, last activity |
| `bot item list` | number, title, status, chat id, last activity, closed time, each link's kind, and the dispatch id of dispatch links |
| `worker-show` | dispatch id, state, stage, liveness, workspace path, terminal address, waiting-on-human |
| `inbox` | message id, type, from, to, and the dispatch, task, session and request ids in its payload |
| `run-list` | run ids |
| `run-show` | run id, coordinator address |

`src/core/text.js` checks every value on its way in:

- Free text (titles, display names, repository, conversation and tool names) is put on one line and cut to 48 characters. Bot names are not cut: their format check allows at most 64 characters.
- States and kinds must look like a short word, ids like printable ASCII, and numbers must be finite. Anything else becomes a blank or `unknown`.

## What reaches the panel

The worker builds a snapshot (`src/core/snapshot.js`) and sends it to the panel. It holds:

- cards: an id, a kind, a state and its word, a title, a sub-line, a time, a badge, a dispatch tag, the parent card and group, whether it can be clicked, and for a PR its GitHub link;
- lines between cards: the two card ids, a kind, a state, and a label made of message types or dispatch states (short words that passed the format check) and counts, such as "question 1 · done 2" or "dispatch running ×2";
- groups: an id, a kind, a title (a bot or repository name) and counts;
- totals, a phase, and each failed command as its name and an error code.

Workspace paths, pane keys and terminal addresses stay in the worker, in a table keyed by card id. The panel sends back only a card id, and the worker looks up what to open there.

The snapshot lives in the worker's memory. The only things written to the plugin's storage are the two view preferences below, and they hold card and group ids, which are hashes or fixed words, never names or titles.

## Host API calls and the four permissions

| Permission | What uses it |
|---|---|
| `workspace:read` | `workspace.list` (find a workspace id by its path), `terminal.list` (find an agent's terminal), the `workspace.created` and `workspace.removed` events |
| `agent:read` | the `agent.status.changed` event |
| `workspace:write` | `workspace.open` and `terminal.focus`, only when you click a card |
| `storage:own` | the panel's `storage.get` and `storage.set` for two keys: `collapsed` (the ids of folded groups) and `expanded` (the ids of opened quiet rows) |

Calls that need no permission:

- The worker calls `statusBar.update`.
- The panel calls `plugin.request` (`fleet.hello`, `fleet.ping`, `fleet.open`), and `shell.openExternal` when you click a PR card.
- The editor tab calls `document.get` once, to tell Orca the page is ready. It never reads or changes the `.fleetflow` file's content.

## What the worker logs

The worker logs counts and error codes, never CLI text:

- `round <kind> failed: <code>`, `statusBar.update failed: <code>`, `plugin open failed: <code>`, `workspace.list failed: <code>`;
- once: how many `workspace.list` rows matched a CLI row by path, and how many of those had the same id;
- once: four true/false values about the first `agent.status.changed` event;
- on an agent click: how many terminals `terminal.list` returned, and whether one matched.

The runner never logs or returns the CLI's stdout, stderr or error object. A failed command comes back as an error code only.
