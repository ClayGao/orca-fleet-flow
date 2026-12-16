# Development

Needs Node 22 or later. Nothing to install: the repository has no dependencies.

```sh
npm test                    # node --test over test/*.test.js
node dev/serve.mjs 4178     # preview page at http://127.0.0.1:4178/dev/preview.html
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

**`dev/serve.mjs [port]`** is a tiny static server for the preview. It binds to `127.0.0.1` only and serves this repository's files read-only. It exists because Chrome will not load ES modules from `file://`. The default port is 4178.

**`dev/preview.html`** shows the panel twice, light and dark, side by side. You can switch the scenario and the width, and simulate a state change. Each side is an iframe of `dev/frame.html`, which you can also open on its own:

```
dev/frame.html?theme=light|dark&scenario=busy|crowd|calm|partial|loading|cli-error|orca-down|worker-down&surface=editor
```

`dev/frame.js` gives the panel a fake `orca` object. Behind it are the real collector and snapshot code, running on made-up CLI output, with no real data and no network. `now` is fixed, so every preview shows the same relative times. `surface=editor` behaves like the editor tab: worker posts never arrive, so updates have to come through the ping's `seq` (the fallback in `src/ui/main.js`).

**`dev/collect-live.mjs`** runs one real collection with the same code the worker uses, and prints numbers only: card counts, link counts, unmatched message ends, snapshot bytes and round time. It never prints titles, prompts or any other CLI text.

- It runs one full round with a cold cache, then one more with a warm cache.
- It also runs the worker end to end against the real CLI, with a stand-in for Orca's host object, and prints what the worker would post and show in the status bar, again as numbers.
- One more figure is measured and never drawn: if "run → its dispatches → the work items linking them → their chat" were allowed, how many `to: run:` ends would map to one chat. That is an inference, not something `run-show` says, so the plugin does not use it.

**`dev/render-media.mjs [port]`** makes the images in `media/` in a headless browser, from the preview and the made-up data. It never opens a window.

- `icon.png`: `media/icon.svg` at 512×512, transparent corners.
- `screenshot-dark.png`, `screenshot-light.png`: the board at 1280×800. The light one has the Home chat's message lines drawn.
- `screenshot-sidebar.png`: three 420 px panels side by side, 1280×800.
- `cover.png`: the board at 1600×1000.
- Every loop on a page is paused at the same instant, when the running glow is at its brightest step.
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

- A case is `scenario:WxH:theme`, for example `crowd:420x877:light`. With no cases it runs eight: crowd and busy, at 420×877 and 1000×760, light and dark.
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
