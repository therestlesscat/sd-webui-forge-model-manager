# Tests

```
python tests/run.py --all           the offline suites and the static checks
python tests/run.py --changed       only the suites the uncommitted changes need
python tests/run.py --online        those, plus the ones that call Civitai
python tests/run.py --tools         those, plus the suites of tools run by hand (TOOLS: the NSFW trainer)
python tests/run.py nsfw hash       only suites matching these words
python tests/run.py -j 8            at most 8 at a time (default: 20)
python tests/py/hash_test.py        any suite, on its own, always
python tests/coverage.py            line coverage, by hand: tests/work/coverage/report.txt
```

The suites run side by side, each in its own process with its own folder under
`tests/work/`, twenty at a time: 38.5 to 39.7 s for all of them, where sixteen took
46.6 to 47.6 s and twelve 59.4 to 61.0 s (2026-12-11) - most suites wait on
timers more than they work: `gallery_civitai_test` takes 6.8 s and 0.4 s of
CPU. A run that long is bound by the sum of the suites' times over the number
at once, not by its slowest suite, and each suite slows as more run beside
it: the same suites summed 643 s at twelve, 678 s at sixteen, 744 s at
twenty. Not one per CPU: 32 processes beside two running WebUIs left Windows
out of memory, where twelve's processes peaked at about 2 GB (#270); with
both WebUIs up, the machine's committed memory rose 7.7 GB during a run at
twelve, 8.6 GB at sixteen and 10.6 to 12.7 GB at twenty. The slowest suites
of the last run start first, after the static checks, by the times each run
keeps in `tests/work/test_times.json`; the results are printed in the list's
order. A failing suite's tail is printed after the list, its name in the last
line, and its whole output kept in `tests/work/last_failures.log` until the
next run.

A suite long enough to end a run alone runs in parts, side by side
(`VARIANTS` in `run.py`): `MM_PART` names the part, and the suite run with
none runs whole; a part it does not know fails it, so a part named wrong in
`VARIANTS` cannot pass having run no check.
`forge_preset_test.mjs` runs in four, `tile_reading_test.py` in three - 31 to
36 s whole, and twenty at a time ended with it; its parts made the same 4,358
checks as the whole, in the same order (2026-12-11). Each part is traced to
files of its own, and the suite keeps its slowest part's time.
A check in a part sees only the stand-ins its own part sets.
`forge_preset_test`'s stand-in for missing resources is set up in `sends`;
#503's check, placed in `rest`, got no answer and failed in that part alone
(2026-12-17). A new check's result is read from its part (`MM_PART=rest`):
five whole runs of the suite at once passed a 55 s limit with no result line.

**--changed** compares the working tree with the last commit and runs the
suites that use a changed file, a changed suite itself, and the static checks.
Which files a suite uses is recorded by every `--all` run in
`tests/work/test_map.json`: the extension's functions a Python suite called
(`trace_run.py`), the scripts whose functions a browser suite ran (Node's
coverage), and the files either read - the tab markup, the stylesheet, the
changelog. Importing is not using: nearly every suite imports the whole
package. Code no recorded run used runs every suite that could use it - a
Markdown file, such as a folder's notes for agents, is not code, and runs
none (#376) - and a
change to `harness.mjs`, `fixtures.py` or `webui_stub.py` runs every suite of
that kind. Another helper beside the suites - `shared_script.cjs` - runs the
suites the map has using it.
`runner_test.py` covers the rules.

A page setting that waits or polls reads `TIMING` in `core.mjs`; a browser
suite shortens them with `window.mmTiming` before loading the page, and waits
for what it is waiting on (`whenSendSettled()` in `send.mjs`, a condition) rather than
for a fixed time. Node is needed for the JavaScript suites; most of them also
want a DOM, linkedom, through `harness.mjs`, and `check_js_references.mjs`
parses the modules with acorn. Without acorn it fails, saying so:

```
npm install --prefix tests
```

## How a suite is written

Each file is a script that prints its own failures and exits non-zero. There is
no framework, and no runner is required to read one — that is deliberate. A
suite you can run, read and edit by itself is a suite people actually run.

```python
fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))
```

Whose a listener or a timer is, a suite reads from the stack.
`service_stop_test` wraps `addEventListener` and the timers and names the
file of ours that asked - past the loading module, whose scopes add for the
tabs and services - so what a stop leaves behind says whose it is.

## The library they run against

`fixtures.py` builds one from nothing: twelve models, fourteen linked versions,
three files Civitai has never heard of, a spread of NSFW levels, one model that
refuses every licence and one that says nothing about any. Small enough that
every number in a test can be written down, varied enough that the queries have
something to discriminate between.

They used to run against whichever database the author had, and it cost four
suites: a count that was right last week, three rows marked by a later sync, a
filter that found two models until the library grew. **Assert what the code
does, not what a library happens to contain.** Nor an incidental fact: "the
schema is at 29" failed the moment v30 came.

Everything goes in through the real `ModelsDatabase`, so a fixture exercises
the migrations on the way and cannot drift from the schema. **No suite reaches
the live database.** A service that saves through `get_models_db()` is given a
store of the test's own (`DownloadService.store`), or the test's database is
set as `model_manager.db.database._db_instance` before anything runs, and a
service saves nothing when there is nothing to keep. A before/after harness is
a test too: it sets `_db_instance` first - the settings window's GET asks
`get_models_db()` for the file in use, and run on a copy of HEAD it once
created a `models.db`.

## What a browser suite cannot see

`harness.mjs` gives a tab its markup and the WebUI's globals in linkedom, which
is close to a browser and not one:

- **No inline handlers run.** The page's markup has none (#95): it names an
  action in `data-action`, and a
  suite presses what the page draws - `act(name, data)`, `tick(name, on)`,
  `choose(name, value)`, `press(element)` in `harness.mjs` - which dispatches a
  real click or change to the page's one listener (`shared/calls.mjs`) and
  gives back what the action answered. It clicks the nearest element with a
  `data-action`, not the one given (`harness.mjs:122`): a check that a press
  starting on a child - a mark over a picture - reaches its parent's action
  dispatches the click on the child itself. #438's planned checks would
  have clicked the tile, and passed whatever the mark did. What linkedom never showed is a stop
  in markup: `onclick="event.stopPropagation()"` on the metadata window kept
  Copy JSON's click from its listener for three releases. Headless Edge
  showed it ("Probes").
- **No capture phase.** A listener for the way down runs with the ones on the
  way up, and an event that does not bubble - an image's load error - reaches
  none on the document: a suite calls `fallBack` (`shared/media.mjs`) itself.
  A hold on the way down - Generate's question, #166 - is checked with the
  held listener on the document after the page's (`queue_ask_test.mjs`), and
  proven in headless Edge ("Probes").
- **No `KeyboardEvent`.** A key press is a plain `Event` with its keys
  assigned (`queue_ask_test.mjs`).
- **No `<dialog>`, and no focus.** linkedom 0.18.13 has no `showModal()` or
  `close()`, and its `focus()` does nothing: the harness stands in for both -
  a stack for the top layer, and `document.activeElement` - and `escape()`
  delivers Esc as a browser does, a keydown to what has focus, then `cancel`
  on the top dialog (#292). A suite that answered `confirm()` answers the
  question instead (`answerQuestions`). The harness refuses `focus()`
  outside the top modal dialog, moves the focus into a modal as it opens,
  and its `blur()` clears the focus and fires `blur` only on the element
  that has it, as a browser does. linkedom's own `blur()` sits on
  `HTMLElement`'s prototype, below the harness's, and fired the event
  whatever had the focus: no check could tell a handed blur from a `blur()`
  call, and a planned break passed every suite (#493). linkedom has no
  `FocusEvent`, and throws on `:modal`.
- **No refusal in `insertBefore`.** linkedom puts a node before one that is
  not the parent's own child, and names that parent as the node's; a browser
  throws `NotFoundError` and puts nothing in. `gallery_place_test` and
  `generations_place_test` refuse it as a browser does, and note it: Previous
  Position's row and the button it goes before must be parent and child, and
  with the toolbar's buttons grouped both suites passed a row left as the
  whole toolbar (#444).
- **No layout.** Widths and positions are 0 - `getBoundingClientRect` gives
  zeros, so `endIsNear` always says the end is near - and a suite checks the
  stylesheet's rule instead. The tabs' tile grids get one (#240): `gridLayout`
  in `harness.mjs`, which `mountTab` installs, makes a grid 1,000 px wide with
  columns of 200 and a gap of 4 (`GRID_LAYOUT`), at the top of a window tall
  enough that every row is near; the setter it returns moves the view, and the
  scroll is pulled back when the grid is shorter, as a browser does - Rate
  sent the page to the top in a browser, and nowhere in the suites until it
  did.
- **Its MutationObserver misses a change made through `element.style`**, which
  a browser reports - so `showTab` looks at the panel each frame rather than
  observing it.
- **The markup is read from the tab's `.py`**, as written (`tabMarkup`), with
  the header's version and gear and the downloads panel filled in from
  `ui/header.py`'s templates; any other markup Python adds with `.replace()`
  is not there - build it in the page. A check that reads a template rather
  than the tab as drawn passes on what the drawing gets wrong: the
  Generations gear said "TAB" in 0.44.21 under one. `tab_markup_test.py`
  draws the tabs as Gradio is handed them.
- **The markup is there before the script runs.** In the WebUI, Gradio draws
  it after, and a suite passed while the real panel never showed. A suite
  that matters for that removes the container, loads the page, then puts it
  back (`download_controls_test.mjs`).
- **`onAfterUiUpdate` does nothing** unless the suite collects the callbacks
  and runs them (`quiet_updates_test.mjs`), and `onUiTabChange` is not there
  at all (`queue_opened_test.mjs` stands in for it).
- **The stand-in window starts at `scrollY` 0, as a browser's** (#271).
  Without it a gallery going to its top worked out NaN, asked for a scroll
  the harness ignores, and waited out its 500 ms fallback, 19 times in 8
  suites; `gallery_test`'s "back at the top" passed only because every switch
  scrolled. A suite that builds its own window sets it itself: #271's fix did
  not reach `bridge_test`'s.

When a suite passes and the page does not, look for what the suite set up
that the WebUI does not - and ask a real browser ("Probes").

## Traps suites fell into

- **`stopTab` on a tab never started does nothing**, so a check that a
  repair outlives one of its two tabs needs both running: mount the second
  tab's markup beside the first
  (`document.body.insertAdjacentHTML('beforeend', tabMarkup(...))`). Until
  #232's page suite did, its "stopped with any tab" break failed nothing.
- **A tab's notes are a pile, one drawn at a time:** a second note's button
  is in the page only once the pile is stepped to it (`[data-note-step="1"]`,
  `notes.mjs`'s `drawNotes`). #392's suite waited for the second repair's
  Review until it stepped.
- **A suite that finds a stylesheet rule by its text takes the first
  match.** `toolbar_test.py` slices from `CSS.index('.mm-dialog-select {')`;
  #415's `.mm-pick-sort > .mm-dialog-select {`, earlier in the file, matched
  first and failed 3 of its checks. A new rule's selector does not end in
  one a suite searches for (`.mm-pick-sort > select`). So does one that
  finds an action by name: `toolbar_test.py` reads the 200 characters before
  the first `modelManager.syncModel` in `model_manager.mjs` for its button's
  classes, and #418's `drawAbsence`, which named that action earlier in the
  file, failed it. New code naming an action goes after the markup that
  draws it.
- **`forgeRefreshButtons` called a second time adds buttons with the same
  ids**, and the page's `querySelector` presses the first set: the new ones
  are never pressed, and their `refreshes` stays empty. Remove the old
  buttons first. #425's check 21 timed out so until it did.
- **`press` acts on a disabled control.** The harness dispatches the click
  or change whatever `disabled` says (`harness.mjs`, `press`), so a check
  that a control can be used reads `.disabled` itself: #415's Sort box,
  drawn always disabled, passed both list suites until one did.
- **A window closed with a question is closed later.** Cancel on the
  settings window with unsaved changes asks Discard?, which
  `answerQuestions` answers asynchronously, and a window opened before that
  answer is closed by it. #357's guard in `settings_window_test`, placed
  right after such a Cancel, read the window closed on the old code and the
  new alike. Made to wait, it then failed by chance. Moved after a Save,
  which closes without asking, it passed 3 runs of 3.
- **A `{ once: true }` listener goes without a `removeEventListener`.** A suite
  that tracks listeners by wrapping `addEventListener` drops one when it
  fires: `service_stop_test` counted core's `DOMContentLoaded` as left behind
  until it did.
- **Wait for what is shown, not what is drawn.** A closed list keeps its
  items: `tag_chip_test` waited for three suggestions in the markup, found the
  last round's, and pressed Esc before the answer came - the fix looked
  broken. Wait on what says shown (`.show`). And a synthetic event bubbles
  only if told to: the suite's `key()` sends a keydown no page listener hears.
  linkedom hands one to a listener on the document, capture phase included,
  only if it bubbles: `media_queue_test` sends `load` and `error` with
  `bubbles: true`, which a browser's never have.
- **No lazy image loads in a suite.** `harness.mjs`'s `IntersectionObserver`
  stand-in never calls back, so no gallery image gets its address (#213). A
  suite that needs images loaded puts in its own before the tab starts
  (`mm_gallery_queue_test`, `cb_gallery_queue_test`). To test a page with no
  watcher, delete `globalThis.IntersectionObserver`: linkedom's window reads
  globalThis, so `'IntersectionObserver' in window` stays true.
- **`three_js_test` runs the modules as one script**, their top-level names in
  one scope. `media.mjs`'s `waiting` clashed with `downloads.mjs`'s, and its
  sets became `mediaLoading` and `mediaWaiting`.
- **A suite waits in seconds, never in thousands of tries.** A `waitFor` try
  is 50 ms: 4,000 tries is 200 s, and two such waits in one suite ran a
  whole run past ten minutes, leaving the suite's process behind. The harness
  refuses a limit over `MAX_WAIT_TRIES`, 400 tries - 20 s (#145).
- **A shortened poll stays slower than `waitFor`'s look (10 ms since #271,
  15.5 ms on Windows).** With the restamp poll at 25 ms and a look every 50
  ms, a state went by between two looks, and a check that reads each state
  missed it.
- **A save added mid-suite moves every wait after it.** `settings_window_test`
  waits for each save by `saved.length`, and reads `posted` by index: #107's
  save went at the end, after the last of the four, read as `posted.at(-1)`.
- **A line the page rewrites later is recorded, not read.** The grid reloads
  500 ms after a sync and replaces the status line; a check that read it
  after a busy moment failed 3 runs in 10. `dialog_test` records every status
  shown (`statusSeen`). The estimate, asked again once the new-file count has
  come, is waited for, not settled.
- **A test passes for the wrong reason when something else rescues it.** The
  downloads test had a running download, whose poll redrew the panel; the
  bug was a panel of paused downloads only, which nothing polls. And a sync
  test listed one of a model's two versions, so the first file was refiled as
  the second: it counted two galleries only because galleries were fetched
  per file - the bug #133 fixed - and failed once they were not.
- **A stand-in server answers with copies.** One that hands the page the
  test's own objects lets the page's changes - renaming a card's file after a
  delete - rewrite the test's fixtures; a fetch never shares objects. Answer
  with `structuredClone`.
- **An action a suite presses returns its promise.** `deleteFile` did not, so
  `press` went on at once and the checks read the panel before the delete was
  done; one passed by the request alone.
- **`progress_test.js` runs `pollSyncProgress`'s body in a vm sandbox.** A name
  the poll starts using is given there too, or the poll throws inside its own
  `try` and does nothing.
- **A crash hides a suite's earlier failures.** `checker()` prints them at
  `done()`: a TypeError at line 588 of a browser suite hid the failures of the
  section above it. Read the crash, then run again. Run on HEAD, a suite for
  a new control crashes at its first use: `cb_hide_owned_test` hid its four
  markup FAILs at `$('cb_hide_owned').checked = false`, and now ends at
  `done()` after them when the control is missing (#217).
- **The suites have no Gradio tab buttons**, so `showTab` answers false.
  `goToTab` (#263) first skipped the entry when the tab was not found, and 15
  suites failed: a wrapper around `showTab` keeps its old order, the entry
  running either way.
- **A check that nothing happens needs the page's chance, not a long sleep.**
  Shorten the timer it would show in (`window.mmTiming`, before the page
  loads) and wait a few of them: the stop suites went from one 1,000 ms poll
  waited 1,300 ms to 100 ms polls waited 300, and still failed on every leak
  (#272). Where only promises are pending, one `setImmediate` turn drains
  them: `import_work_test` went from 2.0 s to 0.25 s, its six breaks failing
  still.
- **`browser_api_test`'s `get(url, **params)` drops a query written in the
  address.** The test client's `params`, even empty, replace the address's
  query: `get('/model-manager/civitai/prices?versions=71')` - a route removed
  since (#474) - reached the route with no versions, and its checks of a
  request made saw none. Pass the query as keywords:
  `get(path, versions='71')` (#437).
- **A wait's condition answers at once, without awaiting.** A promise counts
  as true: `generations_grid_test`'s `loaded()` awaited a sleep inside its
  condition, and would have passed at once; nothing called it. The harness
  now fails such a wait, naming it (#271).
- **A tab's script is imported once a process**: Node keeps a module by its
  address, so a page suite is one page load, and what a tab reads only at
  its start - a key kept in the browser, read before the first draw - is
  set before `startTab` and cannot be set again for a second start.
  #481's saved filters took four suites, one start each: the saved
  filters, and three pairs of keys that cannot be read (2026-12-08).

## What is here

**Static checks** (`tools/`) run first, because they fail fastest.

| | |
|---|---|
| `check_python_references.py` | relative imports name real attributes, the dots read by Python's own rule, so one climbing above the package fails (`check_python_references_test.py` puts one back in a copy); facade methods exist with matching arity; call sites fit the signatures they call |
| `check_js_references.mjs` | every imported and destructured name is exported; every name read or called is created where it is used - its function, a block around it, or the file - imported, or a known global, the modules parsed with acorn (`check_references_test.mjs` runs it on made-up modules); no `window.*` read but never assigned; no file reads a `window.*` another file defines, and every name called through `shared/calls.mjs` is provided; a tab's `SHARED_MODULES` is what it awaits; markup holds no inline handler, and every action it names - in the modules and the tabs' Python - is provided, its area too (only an object's key, a label, is let through); no file defines a `window.*` global but the shared modules' version |
| `check_api_contract.py` | the Sync dialog's requests are what its endpoints declare, and its reads what the estimate returns |
| `check_forge_imports.py` | nothing in the package but `forge_host.py` (and `ui/settings.py`) imports Forge, or reaches it by name |
| `check_hash_access.py` | stored hashes are read only through `hashing.read_hashes` / `hash_key`, either case |
| `check_import_cycles.py` | the extension's package imports without a cycle, counting imports inside functions |

**Suites** (`py/`, `js/`) cover, roughly: hashing and its one-read guarantee;
trusting stored hashes while a file is unchanged; the walk every sync starts
with; the no-clobber rule on both tables; what a sync may and may not delete;
what Civitai fails on, tried again at a sync's end; the console and the sync's
log; trained-versus-merged inference; the NSFW rule and the licence filters; a
changed filter clearing the results, and Reset filters;
the not-found memo; the sync dialog, driven through the shipped module against
the markup the tab actually serves.

Three groups are skipped by default and the runner says so:

- **online** — they check our reading of Civitai against Civitai. Worth
  running when the API might have changed, not on every commit.
- **historical** — they compare against a specific commit to show a refactor
  changed nothing. They did their job; they are kept for the record.
- **tools** — the suites of tools run by hand (the NSFW trainer), with
  `--tools`.

## Adding one

Put it in `py/` or `js/`, have it exit non-zero on failure, and build any data
it needs with `fixtures.build(directory)`. The runner will find it: every
`.py`, `.js` and `.mjs` there is run as a suite, so a helper goes in `tests/`
itself, or is a `.cjs`, or is named in the runner's `SHARED`, as `harness.mjs`
is.

One habit worth keeping: after writing a check, run it against the code as it
was **before** your fix and watch it fail. A check that has never failed has
not been shown to check anything — `MM_ROOT` on the JavaScript suites exists
for exactly this, so they can be pointed at a worktree. From WSL, running
Windows' `node.exe`, set `WSLENV=MM_ROOT` as well: WSL passes a Windows program
only the variables named there, and without it the suite quietly runs against
the current code and passes. So with `MM_TEST_GRID=Classic`, which makes
ui-options say Classic for both tile grids whatever a suite's stand-in answers:
without `WSLENV=MM_TEST_GRID`, 28 suites ran on Fast and passed. In `--all`,
`grid_classic_test.mjs` reruns every suite that mounts either tab that way,
from node, where the variable passes - 38 of them, four at a time - and a suite
run as Classic fails if any grid ended placed by the tab. It leaves out 22
that mount a tab and run no page code under Classic that they do not run
under Fast, which their Fast run already covers: measured with V8's block
coverage both ways, a block's count read from the innermost range holding it
(`SAME_EITHER_WAY`, about 42 % of the 60 suites' time). A suite goes on that
list only measured so, by hand, with `tools/measure_classic_grid.mjs`: each
suite four times, twice each way, which took 22 and 35 s for two halves of the
60 (2026-12-11). A name on the list that is no suite fails it; nothing
notices a listed suite that starts drawing a grid later, so the tool is run
again after a change to how a tab draws its grid. It starts the slowest
first, by `tests/work/test_times.json`: in the list's order `settings_window_test`
(23 s) started late and ran on alone, and the suite was `--all`'s slowest,
31.0 to 38.9 s; slowest first it took 27.9 and 28.1 s, and 16.2 to 18.3 s
once the first 19 were left out (2026-12-11).

A stand-in wraps a suite's `fetch` as it is set, never the newest one read at
call time: `generations_send_test.mjs` keeps the `fetch` before and calls it
from the next, which then called itself, and the suite hung until its process
was killed. `check_python_references.py` takes `MM_PY_ROOT`
the same way: a folder holding a copy of `model_manager`.

## Probes

What a suite cannot see, a probe can. They live under `tests/work/`, which is
git-ignored: a probe is local, and written again when needed.

- **Headless Edge** for a real browser: `msedge --headless
  --allow-file-access-from-files --virtual-time-budget=5000 --dump-dom
  file:///...` on a page under `tests/work/`, with its own `--user-data-dir`.
  For styles, load what the WebUI loads (`javascript/AGENTS.md`, "Seen in both
  modes"), from the page's own `<link>`s: their hrefs are relative
  (`./assets/...`, `file=...` with backslashes), so join each to the WebUI's
  address with forward slashes. A WebUI with a login serves `./assets/...`
  and `theme.css`, and answers each `file=` stylesheet with `{"detail":"Not
  authenticated"}`, 30 bytes, which the page loads as an empty stylesheet
  without a word: check each fetched file's size, and take the WebUI's and
  its extensions' stylesheets from that WebUI's folder (#490). The theme's
  font is not among the page's `<link>`s: `theme.css` names Source Sans Pro,
  and the page links only a `preconnect` to fonts.googleapis.com. A probe
  adds
  `https://fonts.googleapis.com/css2?family=Source+Sans+Pro:wght@400;600&display=swap`
  and measures after `document.fonts.ready`: in the fallback font, #486's
  menu choices measured 1 to 17 px wider - the longest Order choice 210 px
  against 198 (2026-12-11). A probe reads its result after a timer: in
  headless Edge the page has no focus, and the focus event `focus()` fires
  comes after it returns - about 4 ms, before a 0 ms timer - so read at
  once, it looked as if none came (#493).
  And a style a probe adds is not read at once on an element with a
  `transition`: every probe of `.mm-page-num`, which has `transition: all`,
  said its margin was still 4 px, one of them 600 ms after the rule went in.
  With `transition: none` beside it, the margin read 0 (#275).
- **A dialog's markup comes from its module, not by hand.** A Node script
  beside the suite, using the suite's harness and fetch stand-ins, opens the
  dialog and writes `modal().closest('dialog').outerHTML` to a file - run once
  on the tree, once with HEAD's module copied in (`>|`, then `cmp` back):
  HEAD's stylesheet over HEAD's markup is the "before" to measure against
  (`javascript/AGENTS.md`, "Seen in both modes"). #378's round probed four states this way, light
  and dark, at four window sizes. `--dump-dom` prints the page's script too:
  read the result from its element (`id="out">RESULT...`) - grepping for
  `RESULT` alone matched the script's own text in all 48 runs of the first
  try. Markup captured from an open dialog carries `open`: remove it before
  `showModal()`, which throws on an open dialog and left #406's result empty.
- **A whole tab module over HTTP.** From `file://`, `queue.mjs` never finished
  loading: `shared/send.mjs` stayed pending, even alone, though each of its
  imports loaded. Served by Windows' `python -m http.server 8765 --bind
  127.0.0.1` from the repository, under `timeout`, it loaded, with `fetch`
  stubbed in a classic script before the import. Stop the server after, by its
  PID from `netstat.exe -ano`, its command line checked first. So did
  `shared/notices.mjs` once it imported both `calls.mjs` and `ui_options.mjs`
  (#357); with either alone it loaded. `shared/jobs.mjs` did too, so the Sync
  dialog was pressed, measured and pictured with no WebUI, and the README's
  picture of it is drawn so (#466). `--screenshot` lays the page out at
  another size than `--dump-dom`: what is cropped is pinned to a corner. Over
  HTTP, Edge keeps the stylesheet
  in its `--user-data-dir`: a re-measure after a CSS change read the old
  16 px until a fresh profile read 14.4.
- **A Node probe exits by itself, or never.** One that loads the shared modules
  or a tab keeps their timers alive - the update notice's, the downloads
  poll's. End it with `process.exit(0)`, run it under `timeout 30`, in a call
  of its own: one chained before a full run hung for seven minutes, and the
  run then overlapped a second one. If one hangs, find it by its command line
  and stop only that process - other programs run `node.exe` too.
- **A narrow window is an `<iframe>` of that width.** A `@media (max-width)`
  rule reads the window, not the box the markup sits in: in a 420 px box on a
  wide page it never applies. An iframe 420 px wide is a 420 px window, and one
  page holds several, old markup beside new. Measure a row a change adds to at
  a phone's width too: #501's second button left a model's name 27 px in a
  420 px panel, one letter a line, where nothing was wrong at 700 or 1,200.
  A dialog of ours is drawn with both its classes, `mm-window` and `mm-layer`,
  which `dialog.mjs` adds as it opens it: without the second, #268's probe had
  the Resources dialog 449 px wide at every window from 892 to 1,912 px, where
  it is 688 px at 900.
- **One iframe is every window width, in one run.** Its width set from the
  page around it, #510's probe laid the grid out at 721 widths, 1200 to 1920
  px, and the fault showed at 60 of them: at a few widths picked by hand it
  may not show at all. A place is compared on the screen, not inside the box
  measured, which can slide whole. `--headless=new` draws a scrollbar, 15 px.
  `--force-device-scale-factor=1.1` shows what whole pixels hide: `innerWidth
  - clientWidth` was part of a pixel off there, and 3 of the 721 widths still
  failed.
- **A probe that times something runs on the real clock.** Under
  `--virtual-time-budget` every time read 0.0 ms, and without it `--dump-dom`
  prints as the page loads, before the probe is done. A picture the probe's
  own server answers only after 11 s (`<img src="/slow">`) held the load until
  the times were in (#510).
- **Radios on one page share their pressed state by name.** A probe that draws
  several copies of one radio group shows only the last copy pressed: #363's
  bar, drawn once per tab and mode, measured right as each copy was added,
  and the screenshot showed Safe unpressed in light mode. Name each copy's
  radios apart.
- **`--screenshot` resizes the window.** A menu that closes on `resize`
  (`menu.mjs`) was closed in each of #443's shots, though open in the page;
  with that listener off in the probe's copy it showed. Measure an open menu
  with `--dump-dom`, or take its resize listener out of the probe's copy.
