# Design notes

How the board is built, and why. The commands, fields and permissions are listed in [commands.md](commands.md).

## Files

| File | What it does |
|---|---|
| `orca-plugin.json` | Manifest: four permissions, one panel, one command, three events, one status bar item, one custom editor and its "new file" entry |
| `src/worker.js` | Worker: schedule, snapshot pushes, status bar, opening what a card points at (`fleet.hello`, `fleet.ping`, `fleet.open`) |
| `src/core/commands.js` | CLI allowlist: every argv is built here, and ids pass a format check first |
| `src/core/runner.js` | `execFile` (absolute path, no shell, 15 s timeout), with a second allowlist check right before running |
| `src/core/pick.js` | Field picking: only allowed fields are kept from CLI output, the rest is dropped |
| `src/core/text.js` | Cutting to 48 characters, hashing, word tables |
| `src/core/resolve.js` | How a message's from/to address maps to a card (exact matches only) |
| `src/core/snapshot.js` | Builds the snapshot: cards, tree, message lines, order, groups, totals, status bar text |
| `src/core/collector.js` | One fetch round: cache, when to ask `worker-show` again, at most 4 at a time |
| `src/ui/*` | Shared by the panel and the editor tab: `index.html`, `boot.js` (tells panel from editor), `main.js` (data, clicks, selection), `layout.js` (pure layout arithmetic), `render.js` (reuses elements by id), `panel.css`. `board.fleetflow` is the "new file" template and is never read |

Everything is plain ESM `.js`, with no build step and no external libraries. The same files serve the worker, the panel, the Node tests and the browser preview.

## Safety

**Read-only, allowlisted commands.** See [commands.md](commands.md). Nothing the panel sends ever reaches an argument: the panel only sends a card id, and the worker looks up what that id opens in its own table.

**CLI text never leaks.** CLI output also carries prompts, replies, item questions, report bodies and comments.

- `src/core/pick.js` is an allowlist, never a blocklist.
- The runner never logs or returns stdout, stderr or the error object. A failure is an error code only.
- Worker logs carry counts and error codes only.

**No HTML strings.** All text from Orca goes into the page through `textContent` or an SVG text node, never as an HTML string, because titles are untrusted text. `test/commands.test.js` scans `src/` for `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`, shells and write-capable subcommands.

**Never guess.** `src/core/resolve.js` maps a message address to a card only when an id matches exactly. Anything else becomes an "unmatched end" card, one per address kind, which opens nothing.

## The board

### Two directions, picked by width

- **Left to right** (like n8n) when every group fits:
  - One column per level. Cards are 116 to 200 px wide and 60 px high.
  - A curve runs from a connection point on the parent's right edge to the child's left edge.
  - A group (a bot, or a repository) is a header line. A bot is its own group's header: click its name to open the bot's home, click the arrow to fold the group.
- **Top to bottom** when it does not fit, and not as a stack of cards:
  - Each card is one 30 px line. Indentation and a line on the left show parent and child.
  - The order within a line: icon, title, sub-line, time, dispatch tag, state.
- **The switch point is not a fixed number.** `layout.js` computes `need`: how wide the widest group is when every column uses the minimum card width and gap. Left to right is used when the panel is at least that wide, so the switch point moves with the data.

### What a card holds (left to right)

- Line 1: kind icon, kind (Chat, Item, Workspace, Agent, PR), and on the right a state mark and word (● running, ◆ waiting, ✕ failed …).
- Line 2: the title, at most 48 characters, cut with … when it does not fit.
- Line 3: the sub-line and time, with badges on the right. ✉ N is the message count; "+N agents" counts sub-agents.
- Top edge: a dispatch tag, for example "dispatch running ×2".
- When something waits for you, it is not a card of its own. It becomes a "◆ Your call" button at the bottom of its parent card.

### Folding and message lines

- **Quiet cards fold away.** When a whole subtree is quiet, it folds into a "quiet N" line of small chips, which opens on click. When a whole group is quiet, the group is a single header line. Which groups and rows are open is kept in the plugin's storage.
- **Message lines only on click.** Click ✉ on a card to draw its message lines, with arrows and labels (for example "dispatch 1"). Related cards light up, and a detail line at the bottom lists each exchange. Click ✉ again, press Esc, or click empty space to clear it. When a line's other end is folded, the line ends on that chip line or on the group header.

### The editor tab

Pick "Fleet Flow Board (works in a split)" from Orca's + menu. It creates an unsaved `.fleetflow` tab that opens with Fleet Flow, which you can drag beside a terminal or a file.

- It is the same page and the same code as the sidebar. `boot.js` checks for `orca.document` to tell which one it is.
- Updates: when the worker's push arrives, the board updates at once. When it does not, the tab pings the worker every 1.5 s and fetches again when the version (`seq`) changed. The sidebar has the same fallback, every 3 s.
- The `.fleetflow` file's content is never read or changed. No command opens the editor tab directly: only the + menu, or opening a `.fleetflow` file.

### What a click opens

| Card | Opens |
|---|---|
| Bot, chat, work item, "Your call" | The bot's home workspace |
| Workspace | That workspace |
| Agent | The agent's terminal, found from the `agent.status.changed` event's `terminalId`, or else from `terminal.list` when a terminal id equals the CLI address exactly. When neither works, its workspace |
| PR | The PR in your browser, only when its link starts with `https://github.com/` |
| Unmatched end | Nothing |

## Look

- **Colour.** Follows Orca's `--orca-*` theme variables. Each kind of card has its own colour (`--k-*`, one set for light and one for dark), behind its icon and in the chips' dots. Colour is never the only signal: every card also carries a state mark and a word, and every kind has its own icon.
- **Canvas.** A dotted grid, cards with rounded corners and soft shadows. Running cards have a green border and a faint glow, waiting cards are amber, failed ones red, quiet ones translucent and grey.
- **Icons.** One small icon per kind, as SVG paths in the code; no external font or library.
- **Top bar.** A row of small pills ("3 running", "2 waiting", "25 total"). On the right a light: green "live", grey "stale" when the worker cannot be reached.
- **Labels.** A label that does not fit fades out at its right end instead of being cut mid-letter.
- **Width estimates.** `layout.js` estimates label widths without measuring the DOM: CJK and other wide characters count as 1 em, everything else as 0.6 em.

## Motion

`test/motion.test.js` enforces these rules against `src/ui/panel.css`:

- A loop only changes `opacity` or `transform`, and only on a real element, never a pseudo-element. That way the compositor runs it without repainting.
- Every loop moves in steps on a 300 ms beat and lasts a multiple of it. `render.js` starts late loops on the beat.
- At most `MAX_MOVING` (6) cards move at a time: `layout.js` picks them ("Your call" first, then top to bottom) and `render.js` marks them `.moving`. With the live light and the three flow layers, at most 10 loops run.
- Nothing moves while the page is hidden: `main.js` sets `data-ff-paused`.
- Everything that moves also has a still look, which shows under reduced motion, while paused, and for cards over the cap.

What moves: a running card's glow breathes; a running parent–child line is a pale green track with bright dashes stepping along it; the amber ring around "Your call" blinks; the "live" light sends out a ring; a bot header's ● blinks while something runs.

## Updates

`src/ui/render.js` keys every element (card id, chip-line key, group id) and reuses it, so an update only touches what changed and never redraws the whole board. The worker pushes a snapshot only when it changed, and gives each one a version number `seq`, which the panel's ping compares.

## Decisions

- **`bot chats` gets `--all`.** Without it the CLI hides closed chats, and closed chats are drawn dim.
- **`run-show` gets `--full`.** The short form has no coordinator.
- **`bot item show` is not used.** `bot item list --all` already has each item's links.
- **Finished dispatches are not asked again.** The set is `stopped`, `succeeded`, `completed`, `failed`, `abandoned`, `canceled`, `cancelled`.
- **Bot names are not hard-coded.** They come from `bot list`, after a format check, so a new bot shows up by itself.
- **The status bar uses the one command that is not a read**, `plugin open`, because no host API call opens a given panel.
- **The status bar tone.** Warning when something waits for you, danger when the CLI cannot be read, neutral otherwise.
- **How "total" is counted.** Real cards only, leaving out "Your call" and unmatched ends. The "Unmatched ends" group's own header counts its own cards.
- **A PR link that does not start with `https://github.com/` is dropped**, and the PR card opens nothing.
- **Many message ends do not match a card**, because the workspace was deleted or the run has no live coordinator. They are drawn as unmatched ends rather than guessed.

## Screenshots

`media/` holds the plugin page images, made by `dev/render-media.mjs` (see [development.md](development.md)). `docs/shots/` holds older screenshots of the preview at the panel's real widths. All of them use the made-up data in `test/fixtures.js`.

| File | What it shows |
|---|---|
| `docs/shots/ttb-420-light-busy.png` | Right sidebar at 420 px, light, top to bottom |
| `docs/shots/ttb-420-dark-crowd.png` | 420 px, dark, a lot of data (16 repositories, most of them quiet) |
| `docs/shots/ltr-900-dark-crowd.png` | 900 px, dark, left to right |
| `docs/shots/ltr-900-light-busy-selected.png` | 900 px, light, message lines and the detail line after clicking ✉ |
| `docs/shots/editor-1200-dark-busy.png` | The editor tab, 1200 px |
| `docs/shots/preview-page.png` | The preview page: light and dark side by side |
| `docs/shots/dark-orca-down.png` | The state screen when Orca is not running |
