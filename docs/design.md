# Design notes

How the board is built, and why. The commands, fields and permissions are listed in [commands.md](commands.md).

## Files

| File | What it does |
|---|---|
| `orca-plugin.json` | Manifest: four permissions, one panel, one command, three events, one status bar item, one custom editor and its "new file" entry |
| `src/worker.js` | Worker: schedule, snapshot pushes, status bar, opening what a card points at, reading conversations and questions, and sending what you answer or type |
| `src/core/commands.js` | CLI allowlist: every argv is built here, and ids pass a format check first |
| `src/core/runner.js` | `execFile` (absolute path, no shell, a timeout), with a second allowlist check right before running |
| `src/core/pick.js` | Field picking: only allowed fields are kept from CLI output, the rest is dropped |
| `src/core/text.js` | Cutting to 48 characters, hashing, word tables |
| `src/core/resolve.js` | How a message's from/to address maps to a card (exact matches only) |
| `src/core/snapshot.js` | Builds the snapshot: cards, tree, message lines, order, groups, totals, status bar text |
| `src/core/collector.js` | One fetch round: cache, when to ask `worker-show` again, at most 4 at a time |
| `src/core/talks.js`, `notes.js` | Read conversations and newest comments for the board, and keep them in memory |
| `src/core/answers.js`, `says.js` | Read a question and send your answer; send your message. The only two callers of `agent send` |
| `src/ui/*` | The panel's page (`index.html`, `boot.js`) and the editor tab's page (`board.html`, `boot-board.js`). Keep them as two files: Orca decides what a page gets from its file path, so a page that is also a custom editor's entry gets `orca.document` in the sidebar too. `chrome.js` is shared: data, pings, opening cards, storage |
| `src/core/hues.js` | One colour per workspace, the same on both pages |
| `src/ui/sidebar.js` | The sidebar's shell: the Full view button, and starting and stopping the list or the board |
| `src/ui/main.js`, `side-model.js`, `side.css` | The sidebar's list: drawing and input, what goes in which part |
| `src/ui/life.js` | What a view started (timers, listeners, observers, subscriptions), so that it can all be ended at once |
| `src/ui/shared.js` | Card places, folds and pins that two open boards share |
| `src/ui/board.js`, `board-model.js`, `board-place.js`, `camera.js`, `board.css` | The board: drawing and input, which cards and lines there are, where they go, pan and zoom |
| `src/ui/look.css`, `panel.css`, `render.js` | Used by both: colours, cards, frames and rows; the page itself; small drawing helpers |
| `src/ui/ask.js`, `reply.js`, `say.js`, `talk.js`, `words.js`, `ask.css` | On the cards: the question buttons (both pages), the countdown and sending, the message box, conversations, and markdown shown as plain text |
| `src/ui/board.fleetflow` | The "new file" template. Its content is never read |

Everything is plain ESM `.js`, with no build step and no external libraries. The same files serve the worker, the panel, the Node tests and the browser preview.

## Safety

**Allowlisted commands, and one that writes.** See [commands.md](commands.md). `agent send` is the only command that writes, and it runs only after you press an option or send what you typed. Your text is the only thing from the page that reaches an argument, always as one `--text=…` argument. Everything else is looked up in the worker's own table by card id.

**CLI text goes only where it is shown.** CLI output also carries prompts, report bodies and comments. Open questions reach the board and the sidebar, conversations only the board and the sidebar's full view. They stay in memory, and are never logged or saved.

- `src/core/pick.js` is an allowlist, never a blocklist.
- The runner never logs or returns stdout, stderr or the error object. A failure is an error code only.
- Worker logs carry counts and error codes only.

**No HTML strings.** All text from Orca goes into the page through `textContent` or an SVG text node, never as an HTML string, because titles are untrusted text. `test/commands.test.js` scans `src/` for `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval`, `new Function`, shells, and any write-capable subcommand besides the one `agent send` builder.

**Never guess.** `src/core/resolve.js` maps a message address to a card only when an id matches exactly. Anything else becomes an "unmatched end", which neither page draws.

## The sidebar

The sidebar opens as a list: one column of the board's own cards. It shows what is going on now. How the work is connected, and what the agents say, is on the board, and in the sidebar's [full view](#full-view).

| Part | What is in it |
|---|---|
| Needs you | Open questions as yellow cards you can answer, and agents that stopped to ask, inside their workspace's frame with "Answer in Orca". The oldest is on top, and a new one goes under the others |
| Running | One frame per workspace, one card per running agent: its title in two lines at most, the tool it uses, and "Started by …" when another agent opened it |
| Just failed | Agents that stopped with an error, red. Hidden when there are none |
| Waiting | The board's waiting items, one row each, with what it waits for |
| Just done | The same rows as in the board's Activity list |
| Quiet | Everything else, one line per repository with a number, and one for the bots. Click a line to open it in place. What you opened is kept in storage |

- **One set of rules.** `side-model.js` builds its parts from `buildBoard` and `buildActivity`, so the numbers and the parts cannot disagree with the board. The page loads the board's `look.css` and `ask.css`.
- **A workspace with a stopped and a running agent** gives two frames, one in each part, in the same colour.
- **Colours come from the worker.** `src/core/hues.js` gives a workspace its colour and keeps it while the worker runs. Both pages get it with the snapshot, so it does not matter which one opens first.
- **Width.** From 720 px there are two columns, "Needs you" on the left. When nothing needs you there is one column of at most 560 px, in the middle.
- **Nothing jumps.** While the pointer is in "Needs you", while you type there, or while an answer counts down, the cards in that part keep their order, place and height. New data waits until 350 ms after you leave. The number at the top is right at once, and the other parts go on. A press within 400 ms of a move does not count. Notices float over the page.
- **The background** of a question shows two lines, and "Show all" only when something is cut.
- **Show more is measured first.** A card measures whether its text is cut as soon as it is on the page, before anything watches its size. Measured later, the card would grow while the page is still reporting sizes, and Orca's log would get a "ResizeObserver loop" line.
- **Reading.** A question is read once with `bot item show`, and both pages share it. It is read again only when it changes, and right before an answer is sent. The sidebar reads nothing while it is not on screen. The list reads no conversations at all, except that right before an answer is sent the worker reads that chat once to see if it is busy.

### Two pages, and closing a page

Checked by `dev/check-side.mjs` with the real worker code on made-up data, where a send is recorded and never made:

| What happens | Result |
|---|---|
| The same question is answered on the board and in the sidebar at the same moment | One send. Both pages show the same "You answered" |
| It is answered in the sidebar | The board shows it as answered |
| The sidebar closes while an answer counts down | Nothing is sent. The question is open when the sidebar opens again |
| The sidebar closes after the 3 seconds are over | It was sent once, and the sidebar says "You answered" when it opens again |

The countdown lives in the page, and the send in the worker. So a page that goes away can lose an answer that was still counting down, but it never shows an answer as sent when it was not.

### Full view

The button beside "Live" swaps the list for the board. It is `startBoard`, the same code the editor tab runs, not a copy. `sidebar.js` ends one view, puts the page's empty elements back and starts the other.

- **Telling the pages apart.** The worker still goes by Orca's `context.panel.surface`, and the sidebar never asks for `orca.document`. Only the button, or what it saved, turns the sidebar into the board. So a sidebar in full view is never taken for the board tab, and its opens carry `direct`, which keeps the board tab where it is.
- **Width.** Orca has no call that sets the sidebar's width, so the full view works at any width and you drag the edge. Cards are always at 100% when it opens. Under 640 px, Activity, Tidy up and Undo sit in a second row under the numbers. Where the bottom bar does not fit on one line it wraps. The view measures its bars and puts the first question clear of them.
- **Activity** starts folded unless it fits beside the first two stations. Below that width it opens over the board, and closes when you pick a row or press beside it.
- **Shared and separate.** Places, folds, pins and the quiet list are shared with the editor tab. The view (`side8.camera`) and the Activity list (`side8.activity`) are the sidebar's own.
- **Two boards at once.** A page saves only what it changed, one card at a time, on top of what is stored at that moment, and hears about the other page's changes through `storage.onDidChange`. If both save in the same instant, the page whose change got lost puts it back. Undo takes back only its own steps, and skips a card that was moved again since.

| You switch while | What happens |
|---|---|
| An answer counts down | It is cancelled and nothing is sent. The card in the other view is open and says "Not sent" |
| An answer is being sent | It is sent once. The other view says "You answered" when Orca confirms it |
| You typed part of an answer, or picked some options | They are there in the other view, until the sidebar closes |
| You typed part of a message to an agent | The list has no message box. The text is there when you go back to the full view, until the sidebar closes |
| A message is being sent | It is sent once. Back in the full view the box is empty when it arrived, or says that it is not sure |

`dev/check-full.mjs` checks all of this.

## The board (the editor tab)

Pick "Fleet Flow Board (works in a split)" from Orca's + menu. It creates an unsaved `.fleetflow` tab that opens with Fleet Flow, which you can drag beside a terminal or a file.

- It has its own page and code. It shares the worker, `chrome.js`, the question buttons and the look of the cards with the sidebar.
- **Left to right, in stations.** A bot's chats, then its work items, then the worktrees with the agents doing them, then the agents those agents started. Every station has one left edge, and each card shows once. An agent without a work item hangs straight on the chat that started it. When Orca does not say who started an agent, it gets a row of its own at the bottom.
- **Everything is open.** Running agents show their conversation, work items their newest comment, questions their whole background (more than 24 lines get a "Show more"). Only the quiet ones are folded, at the bottom.
- **Lines.** One trunk leaves a card and branches to each card it leads to. Lines are always visible. A line moves only while an agent at its far end runs, and the trunk only as far as the last such branch. Nothing moves under reduced motion.
- **Nothing jumps.** While the pointer is on a card, while you type, or while an answer counts down, new data moves no card: new cards go to free places, and a card that needs more room gets it when you leave. A card you open yourself pushes down the ones under it.
- **Folding and pins.** A folded card shows only its title, and an agent that waits for you also what it asks. Its conversation is not read, unless its agent waits. A pin keeps a card open and on the board.
- **Dragging.** A dragged card stays where you put it, also after a restart, and its old place stays free, so the others do not move unless it covers them. Tidy up goes back to the default layout, Undo brings yours back.
- **See all** (or `0`) shrinks the whole board evenly until all of it is in view, down to 30%. A board that fits stays at 100%.
- **The opening view** shows the first two stations. It is as large as they allow, at most 100% and at least 65%, and the board scales evenly. When something waits for your answer, the top question and its options are in view. When Activity does not fit beside the two stations it starts folded; once you open or close it yourself, your choice is kept. So are your own zoom and place.
- **A question that is not read yet** says "Reading the question…". Questions the worker already holds come with the board's first `fleet.hello`, so they are in the first picture. When a question fills in under the pointer, its card stays where it is.
- **Text from agents.** Bold is shown bold, `code` in a monospace font, and other markdown signs are taken away. It is built from text nodes, never from HTML. A bot message that is only `NO_REPLY` is left out.
- Updates: when the worker's push arrives, the board updates at once. When it does not, the tab pings the worker every 1.5 s and fetches again when the version (`seq`) changed. The sidebar has the same fallback, every 3 s.
- The `.fleetflow` file's content is never read or changed. No command opens the editor tab directly: only the + menu, or opening a `.fleetflow` file.

## What a click opens

In the sidebar's list, a click on an agent's card, a title or a row opens it in Orca. When a board tab is in view, the first click shows the card on the board instead, and a second click on the same card within 10 s opens it. "Answer in Orca" and "Open in Orca" always open it at once. On the board and in the full view, a click on a title opens it, a click elsewhere on a card selects it, and below 50% zoom a click goes to the card first.

| Card | Opens |
|---|---|
| Bot, chat, work item, question | The bot's home workspace |
| Workspace | That workspace |
| Agent | The agent's terminal, found from the `agent.status.changed` event's `terminalId`, or else from `terminal.list` when a terminal id equals the CLI address exactly. When neither works, its workspace |
| PR | The PR in your browser, only when its link starts with `https://github.com/` |

Where each kind is in the sidebar: a workspace is a frame's title or a quiet row, an agent a card or a quiet row, a work item a yellow card or a row under Waiting, Just done or Bots, a pull request the button beside its workspace, and bots, their home workspaces and chats rows under Bots.

## Look

- **Colour.** Follows Orca's `--orca-*` theme variables. A frame has its workspace's colour, yellow means it needs you, red means it failed. Colour is never the only signal: a card's part, words or mark say the same.
- **Background.** A dotted grid, cards with rounded corners and soft shadows.
- **Top bar.** Three numbers you can click: "need you", "running" and "waiting". On the right a light: green "Live", grey when the worker cannot be reached. Where the three words do not fit, first "Live" keeps only its light, then all three numbers become a coloured mark and a number, with the full words in the tooltip and the label. The page measures this, so it holds for any width, number or text size. The sidebar's list and full view do the same. Under 640 px the board tab puts Tidy up, Undo and the light in a second row.
- **State screens** (no data yet, the CLI failed, Orca is not running, the worker cannot be reached) are one card in the same look.

## Motion

`test/motion.test.js` enforces these rules against `panel.css`, `look.css`, `board.css`, `ask.css` and `side.css` in `src/ui`:

- A loop only changes `opacity` or `transform`, and only on a real element, never a pseudo-element. That way the compositor runs it without repainting.
- Every loop moves in steps on a 300 ms beat and lasts a multiple of it. `render.js` starts late loops on the beat.
- At most 6 yellow rings blink at a time. In the sidebar's list, with the live light, at most 7 loops run.
- Nothing moves while the page is hidden: the page sets `data-ff-paused`.
- Everything that moves also has a still look, which shows under reduced motion, while paused, and for cards over the cap.

What moves: the yellow ring around a card that needs you blinks, the "Live" light sends out a ring, and on the board dots step along the lines that lead to a running agent.

## Updates

Both pages key every card by its id and reuse its element, so an update only touches what changed. A half-typed answer, picked options and a running countdown stay where they are. The worker pushes a snapshot only when it changed, and gives each one a version number `seq`, which the panel's ping compares.

## Decisions

- **`bot chats` gets `--all`.** Without it the CLI hides closed chats, and closed chats are drawn dim.
- **`run-show` gets `--full`.** The short form has no coordinator.
- **`worker-show` gets `--full`.** Only the full record names the exact agent, which tells two agents in one worktree apart.
- **`bot item show` is read page by page.** One page holds 50 events, and a question can be far down. The worker follows `nextCursor` to the end, and remembers where the question was for the next read.
- **`run-list` is read until the runs that messages name are found**, at most 10 pages of 100. A run that is not found is looked up again after 60 s. Neither page draws lines for messages.
- **Finished dispatches are not asked again.** The set is `stopped`, `succeeded`, `completed`, `failed`, `abandoned`, `canceled`, `cancelled`.
- **Bot names are not hard-coded.** They come from `bot list`, after a format check, so a new bot shows up by itself.
- **The status bar uses `plugin open`**, because no host API call opens a given panel.
- **The status bar tone.** Warning when something waits for you, danger when the CLI cannot be read, neutral otherwise.
- **A PR link that does not start with `https://github.com/` is dropped**, and the PR card opens nothing.
- **Many message ends do not match a card**, because the workspace was deleted or the run has no live coordinator. They stay unmatched in the snapshot rather than guessed, and neither page draws them.

## Screenshots

`media/` holds the plugin page images, made by `dev/render-media.mjs` (see [development.md](development.md)). `docs/shots/` holds more views, made by the same script. All of them use the made-up data in `test/fixtures.js`.

| File | What it shows |
|---|---|
| `docs/shots/board-641-light.png` | The board in a narrow split, light: the bot's conversation, two questions and a work item |
| `docs/shots/board-641-dark.png` | The same in dark |
| `docs/shots/board-answer-light.png` | Just after pressing an option: the countdown and Undo |
| `docs/shots/side-394-light.png` | The right sidebar, light: two questions, then running agents |
| `docs/shots/side-394-dark-quiet.png` | The same in dark, further down, with one repository's quiet rows open |
| `docs/shots/side-800-dark.png` | 800 px wide, dark: questions on the left, everything else on the right |
| `docs/shots/side-full.png` | The sidebar in full view: 394 px light and 800 px dark |
| `docs/shots/preview-page.png` | The preview page: light and dark side by side |
| `docs/shots/dark-orca-down.png` | The state screen when Orca is not running |
