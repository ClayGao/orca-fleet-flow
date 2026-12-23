# Development

Needs Node 22 or later. Nothing to install: the repository has no dependencies.

```sh
npm test                    # node --test over test/*.test.js
node dev/serve.mjs 4178     # preview pages at http://127.0.0.1:4178/dev/preview.html
node dev/collect-live.mjs   # one round against the real CLI, prints numbers only
```

The preview page, the tests and every image in this repository use only the made-up data in `test/fixtures.js`. Never put real CLI output in this repository.

## Loading into Orca

```sh
orca plugin validate . --json
orca plugin inspect . --json      # permissions: workspace:read, agent:read, workspace:write, storage:own
orca plugin dev load . --json     # Orca lists what it would grant and prints the command to approve it
```

Approve only after reading that list. Then work through [verify-in-orca.md](verify-in-orca.md).

## Dev scripts

**`dev/serve.mjs [port]`** is a tiny static server for the preview. It binds to `127.0.0.1` only and serves this repository's files read-only. It exists because Chrome will not load ES modules from `file://`. The default port is 4178. With `--live` it runs the real worker against your own Orca and opens `dev/whiteboard.html`: only reading commands run, and an answer or a message is recorded instead of sent (`dev/guard.mjs`). What it shows is your real work, so never save it in this repository.

With `--sample` it runs the real worker on made-up data instead (`dev/sample.mjs`), with both pages in `dev/whiteboard.html`. Nothing is sent there either.

**`dev/whiteboard.html?data=sample`** shows the board and the sidebar side by side, with made-up data.

**`dev/preview.html`** shows the sidebar twice, light and dark, side by side. You can switch the scenario and the width, and simulate a state change. Each side is an iframe of `dev/frame.html`, which you can also open on its own:

```
dev/frame.html?scenario=board&theme=light|dark&run=4&asks=2&picture
dev/frame.html?theme=light|dark&scenario=busy|crowd|calm|partial|loading|cli-error|orca-down|worker-down
dev/frame.html?surface=editor&scenario=board&theme=light|dark&run=4&asks=2&picture
```

The first line is the sidebar and the last one the board, with the same data: `run` is how many agents run, `asks` how many questions wait, and `picture` uses the conversations made up for the images. Nothing you press there is sent. `full` opens the sidebar in full view, and `shared=name` makes pages with the same name share their storage.

`dev/frame.js` gives the panel a fake `orca` object. Behind it are the real collector and snapshot code, running on made-up CLI output, with no real data and no network. `now` is fixed, so every preview shows the same relative times. `surface=editor` behaves like the editor tab: worker posts never arrive, so updates have to come through the ping's `seq` (the fallback in `src/ui/chrome.js`).

**`dev/check-board.mjs`** opens the board in a headless browser and checks it at four widths. Start `node dev/serve.mjs 4191`, set `PLAYWRIGHT_CORE`, then run `node dev/check-board.mjs 4191 sample`. `--width=641` runs only the checks of that width (641, 783, 1049 or 1440; several with commas), so the widths can run side by side. Without it everything runs.

**`dev/check-ask.mjs [port]`** does the same for the question buttons: pressing, picking several, typing, Undo, and a send that fails. It needs `PLAYWRIGHT_CORE` and a running `dev/serve.mjs` too. Nothing is sent.

**`dev/check-side.mjs [port]`** checks the sidebar at 320, 394, 560 and 800 px, light and dark: the layout, sizes and contrast, that its numbers, parts and colours are the board's, that everything that opens something can be clicked, that nothing moves under the pointer or while you type, Undo and sending, and one worker with both pages open. It needs `PLAYWRIGHT_CORE` and a running `dev/serve.mjs`, and starts its own `--sample` server on `port + 50`. It takes about a minute. `--only=words` runs the parts whose name has those words, and `SHOTS=folder` keeps pictures. Nothing is sent.

**`dev/check-controls.mjs [port] [shots dir]`** checks Collapse all, Expand all, the pin, the right-click menu and Ctrl+drag on the sample board, at 1440 light and 641 dark. It needs `PLAYWRIGHT_CORE` and a running `dev/serve.mjs`. With a folder as the second argument it saves screenshots of the menu, the folded board and the open board there. Nothing is sent.

**`dev/check-full.mjs [port]`** checks the sidebar's full view at 320, 394, 560, 800 and 1100 px, light and dark: that no bar covers another or the first question, folding, pins and the menu, that five switches back and forth leave no timer, listener or observer, switching while an answer counts down or is being sent, half-typed text, two open boards that save at once, and that the board tab stays where it is. It also checks the numbers at the top of the list, the full view and the board tab at nine widths from 260 to 560 px, that long text with late data leaves no "ResizeObserver loop" line, that changed words go out as a new message, and that a press in the sidebar moves every board in view within 300 ms, once. It needs `PLAYWRIGHT_CORE` and a running `dev/serve.mjs`, and starts its own `--sample` servers on `port + 60` and `port + 61`. It takes about a minute. `--only=words` and `SHOTS=folder` work as in `check-side`. Nothing is sent.

**`dev/collect-live.mjs`** runs one real collection with the same code the worker uses, and prints numbers only: card counts, link counts, unmatched message ends, snapshot bytes and round time. It never prints titles, prompts or any other CLI text.

- It runs one full round with a cold cache, then one more with a warm cache.
- It also runs the worker end to end against the real CLI, with a stand-in for Orca's host object, and prints what the worker would post and show in the status bar, again as numbers.
- One more figure is measured and never drawn: if "run → its dispatches → the work items linking them → their chat" were allowed, how many `to: run:` ends would map to one chat. That is an inference, not something `run-show` says, so the plugin does not use it.

**`dev/render-media.mjs [port] [filter]`** makes every image in `media/` and `docs/shots/` in a headless browser, from the preview and the made-up data. It never opens a window.

- `icon.png`: `media/icon.svg` at 512×512, transparent corners.
- `screenshot-light.png`: the board at 1440×900, saved at 2160×1350.
- `screenshot-dark.png`: the board at 1296×810, saved at 2160×1350, with Activity folded and the view moved to the work items and their agents.
- `screenshot-sidebar.png`: three 420 px sidebars side by side, 1280×800: light, dark, and with more questions.
- `cover.png`: the board at 1440×900, saved at 1600×1000.
- `docs/shots/`: the views listed in [design.md](design.md).
- `filter` makes only the files whose path contains it. `TEXTS=1` also prints the words on the pages, to check that no real name got in.
- Every loop on a page is paused at the same instant, with the running glow and the yellow ring at their brightest.
- Playwright is not a dependency; point `PLAYWRIGHT_CORE` at any `playwright-core` folder:

```sh
node dev/serve.mjs 4188 &
PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core node dev/render-media.mjs 4188
```

Orca's limits for these images: the icon is square, at least 128×128 and at most 256 KB; each screenshot is at least 1280×800 and at most 1536 KB; the cover is at least 800×500 and at most 1024 KB; alt texts are at most 160 characters.

**`dev/measure-motion.mjs`** measures what the panel's motion costs, in a headless browser. It never opens a window. Headless GPU numbers mean nothing, so it counts what drives the cost instead: which properties loop forever, how many animations run at once, and how many style recalcs a still page does in 5 seconds (CDP `Performance.getMetrics`). Made-up data only.

```sh
node dev/serve.mjs 4187 &
PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core node dev/measure-motion.mjs 4187 [case ...]
```

- A case is `scenario:WxH:theme`, for example `crowd:420x877:light`. Add `:editor` for the board, as in `board:1049x900:light:editor`, or `:panel:run=8&asks=6` for the sidebar with that data; `:panel:full&run=8` measures its full view. With no cases it runs eight: crowd and busy, at 420×877 and 1000×760, light and dark.
- `--label=name` tags the output lines.
- `--css=file` and `--js=file` inject a stylesheet or script after load, for experiments.
- `--out=file` also appends the JSON lines to that file.
- Playwright keeps every page "visible": covering the tab or minimising the window changes nothing. So the hidden check fakes `document.visibilityState` and fires `visibilitychange`. That tests the panel's own handler, not the browser.

**`dev/compare-tokens.mjs [base] [--literals]`** checks that a change only touched words and comments. For every tracked `.js`/`.mjs` file, it tokenizes the file now and at `base`, then compares the two token sequences, including where line breaks fall, because a line break can change how semicolon-free code parses. It also checks that no `.js`, `.mjs`, `.css` or `.html` file has a comment left. The default base is `c2d7469`; pass another commit when that one is not in your history. It needs acorn, which is not a dependency of this repository; point `ACORN` at any copy's `dist/acorn.mjs`:

```sh
ACORN=/path/to/node_modules/acorn/dist/acorn.mjs node dev/compare-tokens.mjs <base>            # summary, exit 1 on any difference
ACORN=/path/to/node_modules/acorn/dist/acorn.mjs node dev/compare-tokens.mjs <base> --literals # also print every changed literal
```

A file is reported as one of the following:

- `identical`: every token is the same.
- `literals only`: only the contents of strings or template literals changed.
- `regex escapes`: a regular expression is written differently but matches the same characters, for example a literal character written as a `\u` escape.
- `different`: anything else. This fails the check.
- `new file`: not at `base`; only its comments are counted.
