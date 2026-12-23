# Checking it inside Orca

The tests and the preview run without Orca. These checks need the plugin loaded and approved in Orca. Loaded from a folder, its key is `local.fleet-flow`; replace `<folder>` with the path of this repository. For a GitHub install, substitute the installed key in the commands below and check both the status bar and command palette entry.

| What to check | How |
|---|---|
| The worker starts | `orca plugin logs local.fleet-flow --json` shows no activate error, and the status bar item shows numbers |
| Events trigger a fetch | `orca plugin dev emit <folder> agent.status.changed --data '{"workspaceId":null,"paneKey":"x","state":"working","receivedAt":0}'`, then look for the `first agent.status.changed: …` line in the logs. With the panel open, one extra round runs within 150 ms |
| The status bar item | It reads "N running · N waiting", or "idle", in the warning tone when something waits |
| Clicking the status bar item opens the panel | Click it, or run "Fleet Flow: Open Board" from the command palette. The right sidebar should switch to Fleet Flow. On failure the logs show `plugin open failed: <code>` |
| What the panel looks like | `orca plugin shot local.fleet-flow --panel fleet-flow --theme light --width 420 --json`, and again with `--theme dark` |
| Two columns when there is room | `orca plugin shot local.fleet-flow --panel fleet-flow --width 800 --json`, or drag the right sidebar wider than 720 px while a question is open: "Needs you" is on the left, the rest on the right |
| Both pages agree | With both in view, a workspace has the same colour on both, and the three numbers are the same |
| The panel gets its first snapshot | `orca plugin dev request local.fleet-flow fleet.hello --data '{}' --json` returns `{ v: 1, phase: "ok", … }` |
| Opening what a card points at | Take a workspace card id and an agent card id from the `fleet.hello` answer and run `orca plugin dev request local.fleet-flow fleet.open --data '{"id":"<id>"}' --json`. The answer's `how` is `terminal-from-event` or `terminal-by-address` when an agent's terminal was focused, and `workspace` otherwise |
| Ids from `workspace.list` and the CLI | After loading, read the `workspace.list …` and `first agent.status.changed …` lines in the logs. The code matches workspaces by path, so it works either way |
| Theme switching | Switch Orca between light and dark; the panel follows |
| The editor tab in the + menu | "Fleet Flow Board (works in a split)" is in Orca's + menu and creates a `.fleetflow` tab |
| The editor tab draws | Copy `src/ui/board.fleetflow` to any folder and run `orca plugin shot local.fleet-flow --editor <that folder>/board.fleetflow --theme dark --width 1200 --json`. If it shows "Can't reach the Fleet Flow worker", `plugin.request` does not reach the worker from the editor |
| The editor tab updates | With the tab open, start an agent. The board should update within 3 s, through the worker's push or the 1.5 s ping fallback |
| The board's layout | Chats, work items, workspaces and the agents they started run left to right. Running agents show their conversation, and a question that waits for you is a yellow card with its options |
| Fold, pin and the menu | On the editor tab, press "Collapse all": every card shows only its title, except pinned ones. Pin a card, collapse all again, and close and reopen the tab: the pinned card is open and the others stay folded. Right-click a card and the background: each shows its menu, Esc closes it, and right-clicking in a text box shows Orca's own menu. Nothing is sent |
| Full view | In the sidebar, press the button beside "Live": the board shows in the sidebar, and you can drag it, fold, pin and right-click. Close and reopen the sidebar: it is still the board. Press again: the list is back |
| Two boards share places | With the board tab and the sidebar's full view both in view, move, fold and pin a card on one: the other follows within a second, and its view does not move. This relies on `storage.onDidChange` reaching the other page |
| Full view leaves the board tab alone | With both in view, click a card's title in the full view: it opens in Orca, and the board tab does not move |
| The sidebar moves the board | With both in view, click a card in the sidebar's list: the board goes to it. Click it again within 10 s: it opens in Orca |
| Undo stops an answer | On the board and in the sidebar: press an option on a question, then Undo before the bar runs out. The question stays open and the chat gets nothing |
| An answer arrives | This really sends. Ask a bot to put a test question on a work item, press an option and wait 3 s. The chat gets your answer once, and the card says "You answered" on both pages. Do it once from each page |
| A message arrives | This really sends. Write to a test chat from its card and press Enter. The words show up in that chat once, as a message from you |
| A permission prompt is left alone | When an agent waits for a permission, its card offers only "Answer in Orca" |
| Split view | Drag the `.fleetflow` tab to one half of the editor area, with a terminal or a file beside it. Both sides keep working |
