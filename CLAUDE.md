# Yappari JS

Browser program for electrochemical impedance spectroscopy: reads data files, fits equivalent circuits, and runs
DRT, Z-HIT, Kramers–Kronig and model search. It is a port of Yappari 5.1 (LabVIEW). It runs by opening
`index.html` from `file://`: no server, no build step, no libraries, no package.json.

README.md §18 lists what each file does. The user manual is `help.html`.

## Tests

Run from the project root. All are plain Node scripts with no dependencies:

```sh
node tests/run_core_tests.js          # core, IO, DRT, Z-HIT, fix tests (also runs run_fix_tests.js and run_io_tests.js)
node tests/run_units_tests.js         # units of files and projects, the commands on units; compares the section Units of help.html with the program
node tests/run_xml_tests.js
node tests/run_plot_tests.js
node tests/run_modelrank_tests.js
node tests/run_priors_tests.js        # catalog/priors.txt against its sources (after a change of either: node script/build_priors.js), and catalog/bundle.js (after a hand edit: node script/build_bundle.js)
node tests/run_model_search_tests.js
node tests/run_worker_search_tests.js
node tests/run_search_tests.js        # fits from other start values (second try, Thorough search, the search of a global fit) and My definitions
node tests/run_review9_tests.js
node tests/run_review10_tests.js
node tests/run_review11_tests.js
node tests/run_review12_tests.js
node tests/run_review13_tests.js
node tests/run_review14_tests.js
node tests/run_review15_tests.js
node tests/run_review16_tests.js
node tests/run_review17_tests.js
python tests/browser_test.py          # needs Python Playwright, Pillow and Chromium (see README §18); runs browser_panels.py too
python tests/browser_panels.py        # panels, menus, dialogs, model search from disk, recovery copies, Save PNG alone (45 s); with `<out_dir> features` only the last two, the wheel, Series, errors, the Thorough search and My definitions (30 s)
```

The Node tests run only parts of `js/ui/commands.js`, `js/ui/datasets_panel.js` and `js/app.js`:
`run_plot_tests.js` runs the mask, unmask, delete and global fit commands with the real plots,
`run_units_tests.js` (section 8) reads files and runs Correct unit of Z, the project commands, Undo and the fits with stubs of the page,
`run_search_tests.js` runs the fit commands and File → Auto with the real pool on the main thread,
`run_review11_tests.js` runs parts of all three files with stubs, and
`run_review12_tests.js`, `run_review13_tests.js`, `run_review14_tests.js`, `run_review15_tests.js` and `run_review17_tests.js` run single
commands of `js/ui/commands.js` with stubs (14 with `js/ui/model_search.js`, 15 with `js/ui/recovery.js`, 17 with `js/ui/params_panel.js`).
Add the test of a change there where it fits. For the
rest, use the browser test, or a throwaway `vm` sandbox with a stub DOM and stubs for `Y.ui`, `Y.plots` and `Y.history`.
The setup in `tests/run_plot_tests.js` is the model to copy. If a change could not be run, say so.

## Code conventions

- Each file sets one part of the global `Y` (`Y.foo = (function () { 'use strict'; ... })();`). Write `var` and
  `function`; `async`/`await` is fine. Use no `let`/`const`, ES modules, imports, classes or arrow functions in
  `js/` (tests may use them).
- Core modules (`js/core/*`) are DOM-free. The ones the workers need (elements, circuit, linalg, fit,
  globalfit, dataops, drt) register through `Y.defineCore`: their source is rebuilt inside Web Workers, so a factory may use only
  its `Y` argument and standard JS globals (see `js/core/namespace.js`). The others (units, kk, modelrank)
  run on the main thread only and are plain `Y.foo = (function () { ... })();` modules; a module that a worker
  comes to need must move to `Y.defineCore` and follow its rule.
- **Units.** Z is in memory in Ω, f in Hz, and a parameter in the unit of its element (`Y.state.baseUnit`); no dataset has a unit of its own.
  A reader never parses or converts a unit itself: it gives the headings and the line of units to `Y.units.table`, uses the factors it
  returns, and adds its `doubts` to `warnings`. A raw dataset can be in `Ω·cm²` or `Ω·cm` (`raw.unit`): the commands ask for the area and the
  thickness and call `Y.state.toOhm` before `addDatasets`, which refuses any other unit than Ω. `ds.read` remembers how the
  values became Ω, for *Correct unit of Z*. No unit clearly named means Ω; whatever is missing, contradictory or unreadable is a warning,
  never a guess. Every file the program writes names the unit of each value (`Y.units.ascii`).
- **No legacy formats.** The program reads only the current format of its own files (project version 4, settings version 3, XML definitions
  version 3, *Save data* with Z in Ohm) and of what the browser keeps. When a format changes, raise its version and refuse the older one with a message that says what to do instead. A new, renamed or removed setting changes both the project and the settings format.
- Colours, fonts and sizes live in `style.css` custom properties and are read through `Y.theme`. Do not
  hard-code colours in JS.
- `Y.bus` events are synchronous.

## Rules for commands that change data (`js/ui/commands.js` and the panels)

- Guard with `idle()` (no dataset edits while a fit runs, `S.busy`) and `haveSel()`.
- Take a restore point before the change: `snapshot(label)`, which is `Y.history.take`. For bursts of key or
  wheel edits, pass `{ merge: key }`, and make the key specific to the thing being edited (one parameter or one
  row). A toast merge key that goes with it must match.
- After any `await` (`ui.confirm`, `ui.prompt`), check the state again before acting. The page stays live while
  a dialog is open (a file that finishes reading, for example), so recompute or verify what was computed before the question.
  Dialogs open one at a time: one asked for while another is open waits for it to close.
- Ask before an action that leaves a dataset with no unmasked points, or deletes data. Exception: deleting whole
  datasets asks nothing and offers Undo in the status bar instead (`Y.ui.offerUndo` with the restore point).
- Parse a frequency typed by the user with `parseFreq` (SI prefixes k, M, m, u, µ, μ; case-sensitive), not
  `ui.parseNum`.
- Validate values read from `localStorage` (`Y.state.load`) before use; they may be missing or corrupt.

## Accessibility (WCAG 2.1 AA is a project goal)

- Every action works from the keyboard. Plots, the circuit drawing and the dataset list have key handling, and
  their key help appears in four places (see below).
- A command that cannot run now stays focusable: `Y.ui.able(el, reason)` sets `aria-disabled` and the reason
  (from `Y.cmd.why`). Do not use the `disabled` attribute for these. A CSS hover rule for a button with its own
  resting style needs an `[aria-disabled="true"]` counterpart.
- Give controls accessible names and states (`aria-label`, `aria-pressed`, `aria-valuenow`, ...). Keep text
  contrast at 4.5:1 and UI parts at 3:1 in both themes.

## Keep user-facing text in sync

A change to a command, key or menu item must reach every copy of its description:

- `README.md` (command and key tables)
- `help.html` (manual, "Mouse and keys")
- `config/definitions/README.md` (when a reader or an XML definition changes)
- `index.html` (the About tab, "Mouse and keys")
- the `HELP` list in `js/ui/commands.js` (the `help` command)
- the header comment of the module (for example the key list at the top of `js/ui/plot2d.js`)

A message about units needs its row in the table “Messages about units” of `help.html`; `run_units_tests.js` checks it.

UI messages are plain English in full sentences ending with a period. A message that refuses an action says why
and what to do instead.

## Commits

- Every commit bumps `Y.version` in `js/core/namespace.js` (format `'1.22, 27 nov 2026'`).
- Subject: `1.NN: <summary of the changes>`. Body: one bullet (`-`) per area changed.
- `.gitattributes` has `* text=auto`. Leave line endings as they are; the LF→CRLF warnings on commit are
  expected.
