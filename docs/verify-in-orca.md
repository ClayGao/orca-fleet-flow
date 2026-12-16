# Checking it inside Orca

The tests and the preview run without Orca. These checks need the plugin loaded and approved in Orca. Loaded from a folder, its key is `local.fleet-flow`; replace `<folder>` with the path of this repository. For a GitHub install, substitute the installed key in the commands below and check both the status bar and command palette entry.

| What to check | How |
|---|---|
| The worker starts | `orca plugin logs local.fleet-flow --json` shows no activate error, and the status bar item shows numbers |
| Events trigger a fetch | `orca plugin dev emit <folder> agent.status.changed --data '{"workspaceId":null,"paneKey":"x","state":"working","receivedAt":0}'`, then look for the `first agent.status.changed: …` line in the logs. With the panel open, one extra round runs within 150 ms |
| The status bar item | It reads "N running · N waiting", or "idle", in the warning tone when something waits |
| Clicking the status bar item opens the panel | Click it, or run "Fleet Flow: Open Board" from the command palette. The right sidebar should switch to Fleet Flow. On failure the logs show `plugin open failed: <code>` |
| What the panel looks like | `orca plugin shot local.fleet-flow --panel fleet-flow --theme light --width 420 --json`, and again with `--theme dark` |
| Left to right when there is room | `orca plugin shot local.fleet-flow --panel fleet-flow --width 900 --json`, or drag the right sidebar wider: the cards line up in columns, with connection points and curves |
| The panel gets its first snapshot | `orca plugin dev request local.fleet-flow fleet.hello --data '{}' --json` returns `{ v: 1, phase: "ok", … }` |
| Opening what a card points at | Take a workspace card id and an agent card id from the `fleet.hello` answer and run `orca plugin dev request local.fleet-flow fleet.open --data '{"id":"<id>"}' --json`. The answer's `how` is `terminal-from-event` or `terminal-by-address` when an agent's terminal was focused, and `workspace` otherwise |
| Ids from `workspace.list` and the CLI | After loading, read the `workspace.list …` and `first agent.status.changed …` lines in the logs. The code matches workspaces by path, so it works either way |
| Theme switching | Switch Orca between light and dark; the panel follows |
| The editor tab in the + menu | "Fleet Flow Board (works in a split)" is in Orca's + menu and creates a `.fleetflow` tab |
| The editor tab draws | Copy `src/ui/board.fleetflow` to any folder and run `orca plugin shot local.fleet-flow --editor <that folder>/board.fleetflow --theme dark --width 1200 --json`. If it shows "Can't reach the Fleet Flow worker", `plugin.request` does not reach the worker from the editor |
| The editor tab updates | With the tab open, start an agent. The board should update within 3 s, through the worker's push or the 1.5 s ping fallback |
| Split view | Drag the `.fleetflow` tab to one half of the editor area, with a terminal or a file beside it. Both sides keep working |
