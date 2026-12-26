# `tests/`: proving a change with a check

How a check is written so that it proves something, and how the tests are
run here. `tests/README.md` says what each suite covers and how to write
one; the root `AGENTS.md` says how a change is proven beyond a check.

## Learned the hard way

### Proving a change

- **Read a failing suite's own output, not only the runner's list.** #220's
  run left two FAIL lines out of its list, "off: no video in the card"
  among them, and that check looked passed on the old code; `node.exe
  tests/js/<suite>` showed both.
- **A live check of a carried-over setting needs a saved value the new
  default does not equal.** 7880's saved 100 was the new default too: set
  to 30 before the restart, all four new settings read 30 (#230).
- **A guard is a claim too.** #213's plan named "every gallery's suite" as
  the guard that images still load. In those suites the harness's watcher
  never says an image came into view, so no image had ever loaded there; a
  side agent's review found it. Two suites now load a gallery through each
  tab (`mm_gallery_queue_test`, `cb_gallery_queue_test`). A guard row names
  its check, and the check is seen to fail on a break. And a guard is run on
  the old code before a plan calls it one: #291's plan listed its 416
  situation as a guard the old code passes, and run there half of it failed
  - the old code never set `started_over` on that path. So is a break's
  target: #373's plan said removing the owner's release would fail its
  situation 4; run, it failed situation 2's "nothing held after the press",
  and situation 4 needed a fifth break of its own ("one owner at a time").
  Its guard failed on the old code too: the press it ran held a face pass,
  the bug's own trigger, so it became a press with none. A plan's break
  list and guards are run on the old code and the new before it goes out.
  So is a row marked "there already": #435's plan gave "no `onUiTabChange`" to
  `queue_tab_test`, and with the helper's check removed three suites still
  passed, two printing a `ReferenceError`: the look was set before the helper
  ran.
  And a guard meets the state the old code's own bug left behind it in the
  suite: #397's guard at the suite's end pressed Remove on a key the old
  code had already removed, at an earlier save of the same suite - written
  `.click()` it crashed the old-code run and hid its 11 FAIL lines; written
  `?.click()` it passed without pressing. The precondition is set on the
  stand-in and checked first, so a missing one fails a line (2026-11-13).
  And a guard reads what it guards, not through a read that hides it:
  #168's "each start took its place" read Run next's order through
  `run_next_order`, which lists only pending tasks, so it passed on code
  that never cleared the place. Read from the column, it failed on its
  break (2026-12-06).
  And a check that something is drawn at start reads it before the suite
  delivers the saved search, with the markup's own text taken off first. With
  both of #497's startup draws in the Model Manager removed, 13 suites
  passed, as the saved search drew the buttons right after (a build review's
  break, 2026-12-15).
- **A switch every check sends the same way is not checked.** #257's first
  server checks all sent `hide_promptless_images=false`, from the checkpoint's
  gallery, which holds every image of the generation: breaks that ignored the
  prompt switch, or the gallery's files, passed them all (its build review). A
  check sends each switch both ways, on data where the two differ, and asks
  from a gallery that holds a part: a LoRA's.
  Nor is a field a route only hands on. #502's route passes 11 on by position,
  and its first suite noticed only some of them gone: with `base_models`,
  `commercial`, `types` and `model_ids`, or `in_subgroup`, or `mine_hidden`
  dropped, every check passed (a build review's breaks, 2026-12-17). One check
  for each field, on data only that field leaves out.
- **A check of a race holds the step before the lock it races for.** #168's
  check of two Run next writes landing out of order first held the first
  write inside its write lock. The second press then waited on the lock,
  the hold gave up after 5 s, the writes landed in order, and the check
  passed without the race: the suite ran 19.2 s against 14.2 s. Held after
  the order was numbered but before the lock, the older write landed last,
  and with the drop of an older write removed, the check failed
  (2026-12-06).
- **A new check has to fail on the old code.** A check that has never failed
  has not been shown to check anything: three separate attempts at one fix
  passed a suite that could not have caught the bug. Swap the file for
  `git show HEAD:<file>`, run the check, restore it. One check - "the page
  query never scans the images table" - passed on the old code too: the old
  query read every image through an index, so the plan looked innocent. What
  told them apart was work: SQLite's virtual machine steps before and after
  adding images the page does not show. And each check fails on its own:
  #461's border and ring checks ran inside a loop over the rule they read,
  which the old stylesheet did not have, so on the old code only the rule's
  own check failed and theirs never ran. Each now reads the rule both
  stylesheets have (2026-12-01). And each half of a check of two things
  fails on its own: #459's "the website route not asked" halves in
  `civitai_pull_test` and `sync_test` passed a break that put the lookup
  back, as every stand-in image already had a prompt; run on the old code,
  they failed only on their other half. One prompt-less image in each made
  the half fail (2026-12-05). And a check that something is not drawn reads
  what the old code draws it as: #495's two checks that the paste parser's
  Hires defaults are left out read the new panel's `mm-info-*` classes,
  which HEAD's panel lacked, so they found nothing there and passed; read
  from the panel's text, both failed on HEAD (2026-12-13).
- **A place found with `findIndex` or `indexOf` is -1 when the thing is
  gone, and -1 is before everything.** #494 moved Base Model out of the
  Civitai Browser's Advanced row, and `size_filter_test`'s
  `at('cb_base_model') < at('cb_min_size')` held true with it gone: it
  passed with the change's markup and with HEAD's alike (a build review's
  break). A check of an order requires each place found first (`>= 0`);
  `toolbar_test`'s `ids_in_order` does (2026-12-12).
- **A rewritten check keeps every direction the old one proved.** #459
  rewrote the Force-sync check to start from Images unticked, and lost "a
  ticked Images comes back ticked", which the old test proved: two breaks -
  always untick on leaving, remember nothing - passed it until the ticked
  trip went back (2026-12-05).
- **Make sure the old code is what ran.** In WSL's zsh a swap failed without a
  word - `noclobber` refused `git show HEAD:<file> > <file>`, and an
  interactive `cp` waited for an answer that never came - and the "old code"
  run passed, on the new code. Write with `>|` and `command cp -f`, and see
  `git diff --stat` show the file back at HEAD before reading the run. An
  unquoted variable holding a list is one word in zsh: a loop over `$FILES`
  ran once, on all nineteen names as one, and the "old code" run passed on the
  new. Read a list line by line (`while IFS= read -r f`). And Windows' Python
  writes `\r\n` in text mode: a break script that rewrote two files with
  `open(path, 'w')` left them in CRLF. Read and write with `newline=''`, and
  `cmp` against a backup after. A swapped tracked file is what this working
  tree's Neo serves at the next page load: page modules need no restart.
  Old-code and break runs of page code go in a scratch tree (`git archive
  HEAD | tar -x`), the edited suite copied in, the swap checked with `cmp` against
  `git show <commit>:<file>` - `git diff --stat` shows only a difference from
  HEAD (2026-11-13, #397's checks). Neither Windows' Python nor Windows'
  `node.exe` can run a script under WSL's `/tmp`: put one under
  `tests/work/`. `node.exe` starts there, from `\\wsl.localhost\...`, and a
  suite throws at its first `fileURLToPath(import.meta.url)`
  (`ERR_INVALID_FILE_URL_PATH`, 2026-12-12). Nor a WSL path: handed
  `/mnt/f/...`, Windows' Python looks for `F:\mnt\f\...`, exits 2 and prints nothing on
  stdout, and #385's break runner read that as "no check failed" for all 15
  breaks. A runner passes paths relative to its working folder, and counts a
  suite that prints no result line as a failure. A tree for breaks is built from `git
  diff HEAD --name-only` and `git ls-files -o --exclude-standard`, never `cp -r
  tests`: `git ls-files -m`, like `git diff --name-only`, leaves out a file
  whose change is staged, and the tree gets HEAD's copy (#458, a commit staged
  before its breaks). A copy of `tests`
  into `tests/work/...` copied itself, 3.6 GB, before it was stopped (#299).
  Nor does it hold `tests/node_modules`, git-ignored (5.3 MB): a page suite
  in such a tree cannot import linkedom until the folder is copied in
  (#232's page breaks).
  A break runner puts each file back in a `finally`: #321's, stopped at its
  time limit, left a break in the copy's `forge.mjs` - `cmp` showed it - and
  the next run would have taken the break for the fix. A `finally` is not
  enough: the time limit's signal ends Python before it runs. After a stopped
  run the copy is restored first; left as it was, six of #466's next
  results named a wrong check. From WSL, `timeout`
  stops neither a Windows `node.exe` nor a `python.exe`. A break runner
  reads a Windows Python's output as UTF-8 with `errors='replace'`: S3's
  crashed on a byte a suite printed (0xe9), and the break's result was lost
  until a rerun.
  A break whose anchor no longer matches the code stops a runner that
  asserts it, and the breaks after it never run: #485's commit-3 runner
  logged 1 result for 7 breaks, after a review fix rewrote a line a break
  anchored on (`lowest=self.lowest` became `lowest=self.lowest or 1`).
  Count the results against the breaks listed before reading a log
  (2026-12-09).
  And a comparison written while planning still names the tree as its old
  side: #435's imported the tree's `ran_with` as the old code, so run again on
  the built code it would have compared the new with itself, "0 different",
  its broken-version line still counting thousands. A plan reviewer found it;
  the old side is a `git archive` from the start (2026-11-24).
- **Two kinds of id equal in a fixture cannot tell which one the code
  reads.** Before #374 the download suites gave every test version file id
  1; once downloads were found by file, their downloads merged. Giving each
  file its version's number would pass whether the code read the file or the
  version. Each file now has an id of its own (`download_test`'s `F(v)`,
  100000 + the version). A side agent's note made it so.
  So with two spellings of one thing. Civitai names an image two ways: a
  version's showcase as `.../<key>/original=true/<its number>.jpeg`, with no
  `id`, and its gallery record as `.../<key>/original=true/<key>.jpeg`.
  Until 0.87.4 `cover_test` gave an image one address for both, and every
  suite passed a cover rule that, compared whole, matched none of a test
  library's 56 covers (27 by the key); the live check on 7880 found it
  (#361). And 0.87.5's `browser_api_test` gave each image an id equal to the
  number its address ends with: a break that read the address before the
  id passed every suite, until one image's two differed (a build review).
  A fixture of Civitai's data takes each shape the real data has, read from
  a stored record, and two values only equal by chance are made to differ.
  So with an order: #456's check of a version list beside a size filter
  typed `version:7001,8001`, 8001 the one expected, and a break that put the
  list's values before the size bound still bound 8001 into the `IN` and
  passed; typed `8001,7001`, it failed. And a version list stored without
  `index` is stored newest first (`_civitai_order`): #463's check that
  `other_versions` follows dates passed on the old code until each fixture
  version had its `index` (2026-12-01). So with boxes: #444's toolbar menus
  (0.92.5) were placed in a tab 0 px from the window's left, so a placement
  read from the window passed every suite; a tab 200 px in failed it (a
  build review's break). And a list as wide as its button opens at the same
  place under either side's rule: the check's stand-in list is 240 px
  against the 200 px button. So with a list of one: #495's
  `image_card_test` held one image in each gallery, and three breaks that
  drew the first image's panel in the Model Manager's and the Civitai
  Browser's viewers, or handed `cardSource` the first card, passed every
  suite (its build review). With a second image, opened on and stepped to,
  each failed (2026-12-13).
- **The checker compares values as JSON.** `check()` (`harness.mjs`) compares
  `JSON.stringify` of both, and a function becomes nothing: `check(label,
  globalThis.fetch, standIn)` passes whatever `fetch` is. #321's two such
  checks passed a break that left the watcher on; compared as booleans
  (`globalThis.fetch === standIn`), the break failed one. And `undefined` as
  the expected value checks for `true`: `check(what, got, want = true)` takes
  an `undefined` third argument as its default. #378's check that an unticked
  Send's source has no `usual`, written `check(label, source.usual,
  undefined)`, demanded `true`; it is `check(label, 'usual' in source,
  false)`. And `a?.closest(x) !== null` passes when `a` is missing, as
  `undefined !== null`: compare `Boolean(...)`. `cb_send_test`'s check of
  Previous Position's place passed that way until #497 (2026-12-15).
- **A Python suite's `check` compares with `!=`, and `0 == False`.** A
  value the page reads with `=== true` / `=== false` passes as a 0 or a 1:
  #490's `licence_test` passed a break that handed the stored 0 or 1 on as
  it is, which would have shown every known permission as Unknown. Such a
  check compares `repr(value)`, and holds an allowed case as well as a
  refused one (2026-12-10).
  A `repr` holds the order too: a dict or list built from a set comes in
  another order at each run, so it is sorted first. A new check of
  `sent_from_test` passed alone and failed in the next `--all` (2026-12-25).
- **A break of the settings registry reaches the browser suites only
  through a regenerated `settings_answer.json`.** `settings_window_test.mjs`
  reads that file (line 23), not the registry; left as it was, a registry
  break fails only `settings_registry_test.py`'s "the stand-in answer is
  current", which every registry break fails alike. #427's first plan named
  window checks two of its breaks would fail; a plan review found they could
  not. Its break runner regenerates the file inside the break tree for each
  break (`tools/settings_answer.py`) (2026-11-21).
- **A new suite runs on the old code from a copy of HEAD.** `git archive HEAD
  | tar -x -C tests/work/<x>/head`, the suite copied into that tree: its
  paths come from its own place, so HEAD's package runs and the working tree
  is not touched - #285's server suite failed 12 of 19 checks there. A fake
  that calls through to the real function calls it as HEAD's is called:
  #285's passed a third argument HEAD's v42 did not take, and its thread
  crashed instead of failing a check. A page suite that stops at its markup
  checks where the old markup lacks the control (`if (!$(id)) done()`) shows
  only those failing there: run HEAD's page script over the new markup, and
  its other checks fail on what they read. #228's box suite failed 3 checks
  on HEAD's tree and 15, with one wait timing out, on HEAD's script over the
  new markup. And a stand-in that takes a method the change adds to the real
  class (`no_rate_waiting = CivitaiClient.no_rate_waiting`) crashes the
  suite on HEAD at import: `getattr(CivitaiClient, 'no_rate_waiting', None)`
  lets its checks run and fail.
- **A break must fail a check, not crash the suite.** `ORDER BY 0` is an
  SQLite error, not an order, and a check that sliced a list by what it
  assumed raised a `ValueError`: both "failed" without showing which check the
  break reached. Compare whole values, and break with a valid alternative -
  `(1 = 1)` for the order. Nor hang: the checker prints FAIL lines only at
  `done()`, so a break that leaves an awaited promise pending ends the suite
  silently, every failure hidden - two of #292's did, awaiting a close that
  waited on a check never answered. Await nothing a break could leave
  pending, and answer every question asked. And a helper that holds an
  answer back returns nothing it awaits: #368's `openHeld` was async and
  returned the window's opening, an async function hands a returned promise
  on unresolved, and `await openHeld()` waited for the very answer it held.
  The suite hung, three `node.exe` copies running on until stopped by hand.
  Nor run out of time: each `waitFor` gives up and records a failure, but a
  break that leaves a window unusable makes every later wait run its full
  length - #392's Select-all break summed past the runner's 55 s and ended
  with no FAIL line. After a check whose failure would stall what follows,
  the suite puts the state back itself (the boxes ticked by hand), or ends
  with `done()` when it cannot (a window Esc closed).
  A break tree's copy of the suite may shorten its waits to stay inside the
  minute - #206's "no record" break ran past 55 s at 25 tries a wait and in
  15 s at 6 - but only once the unbroken code passes with them: at 6 tries
  #206's guard 7, whose Forge answer is held 300 ms, failed on the unbroken
  code in 3 runs of 3 (2026-12-19).
  A break of a step every earlier check goes through - #315's `sendImage`
  not calling `sendInfotext` - stalls the suite's waits before the guard it
  is meant for: past 60 s, no FAIL line, the guard never reached. It is
  scoped to the guard's own press, by a flag the scratch copy of the suite
  sets just before it; scoped so, it failed the guard alone (2026-11-30).
  And a break runner that lists FAIL lines alone reads a crash as nothing
  failing: #433's showed 0 for a break that had crashed its suite with a
  `TypeError`. It says also where a suite did not end with "All checks
  passed" - or, for the twelve Python suites that end with a line of their
  own ("ok", "image_sync: 0 failure(s)", "thumbnails_test: all checks
  passed"), with that line: #379's runner called image_sync_test "not
  passed" on a break that failed none of its checks (2026-12-21) - and gives
  each the runner's own time: its 22 s cut short two suites that fail in 24
  and 34 s, and they were reported as hangs.
  And FastAPI's TestClient raises a route's own exception
  (`raise_server_exceptions=True`): a break that made #456's lookup route
  fail crashed `browser_api_test`, its FAIL lines lost. A check of a route's
  failure asks through `TestClient(app, raise_server_exceptions=False)`.
  And a stand-in takes every argument the real function can be handed:
  #464's `family_pick` stand-ins took no `named`, and the plan's break "the
  window judging needs from a row not read" crashed
  `queue_several_runs_test` with a `TypeError` ("takes from 2 to 3
  positional arguments but 4 were given"), hiding the check it was meant
  for; widened to `*named`, the break failed that check alone (a build
  review's run, 2026-12-05).
- **A suite's leftover state picks the path its checks take.** #206's suite
  left three downloads running from earlier checks, so every later landing
  went through #504's "tell Forge at once" branch (`busy()` true) and none
  through the batch's end, which is how a lone download lands: a break that
  kept records made from the list out of the batch's end passed. With those
  downloads cancelled before check 8, the later landings went alone and the
  break failed check 8 and guards 4 and 7 (a build review, 2026-12-19). A
  check names the state its path needs, and sets it.
  And on the old code it can make a guard look like a check that fails first.
  #275's "a search refused leaves the drawn page" failed there only because
  the step before it had left the grid empty, and the plan was posted calling
  it "fails first"; with that step rewritten, it passed. A check's kind is
  read from its own steps on the old code, not from its line in a whole
  suite's list (2026-12-25).
- **A suite that puts back by hand what the code changed hides it.** #275's
  suite jumped to a model from another tab, unticked Include NSFW models, drew
  again, and passed its check that the pages drawn before were still there.
  The jump ticks that box itself, so a user's next draw is under other filters
  and starts afresh: a plan review left the box alone and saw it. Before a
  suite resets a control after a press, ask whether the press set it; where it
  did, the state as the press leaves it gets a check of its own (2026-12-25).
- **A download's check reads the finished file.** Its SHA-256 is of the bytes
  as they came: a resume that wrote over what was kept, and a new download
  added after a leftover's bytes, both had the right SHA-256 and a wrong file
  (#492).
- **A break that fails nothing is a finding.** Of 0.58.3's breaks, two failed
  nothing: one removed a line that turned out redundant - the line went -
  and one hit a guard a second layer covers (the walk never hands a recorded
  file to the write); breaking that layer failed the check. Find out which
  before calling a check proven.
  And a check can sit where the break draws the same thing: #240's hidden-tab
  check hid the grid while it was at the top, where a wrong redraw draws the
  same rows. Scrolled 20,000 px first, it failed on the break.
  And another path can draw what the break drops: #206's `settle` ends by
  redrawing the chips, and a break that removed that redraw passed while any
  Resources dialog had opened earlier in the suite - a closed dialog's rows
  are asked about again at a landing (`resourcesRows` outlives the dialog),
  and that redraws the chips too. Moved before the suite's first dialog, the
  check failed on the break (a build review's break, 2026-12-19).
  So do its kept answers: #379's break that asked Civitai with the image's
  hash alone passed, as a dialog earlier in the same check had stored that
  file's size (`civitaiSizes`); with that dialog's question to Civitai
  failing, the break failed the check (2026-12-21).
  And an answer still out can wipe what the break adds: #268's check that a
  row on its way has no MM yet pressed Download before the library had
  answered. The answer redrew the row, and a break that listed the version at
  the press passed the whole suite. With the answer in first, it failed five
  checks (a build review's break, 2026-12-26).
  So is one an existing check already fails: it shows nothing the new check
  adds. #397's "no trim" break failed the old "nor is a box of spaces alone"
  too; a break in Test's request failed the new check alone. A break for a
  new check fails that check and is named with every other it fails
  (2026-11-13).
  And a guard's odd value sits where the code reads it: #435's "control in two
  scripts" put the second script after the one read first, so two wrong builds
  passed it, until it was put first. A check that something is not copied
  names what is copied: "nothing copied holds the prompt" passed a build that
  kept the whole cost, and passes on an empty record.
  And a choice the code never makes for a file that is not there hides a
  break: #453's "not picked to begin with" passed a build that picked the
  file first, as its example files were not on disk and the list never
  picks one that is not there (#418). Made on disk, it failed (2026-11-27).
  And a break that puts a value back after an async call returns can come
  too late: #485's "drawPlace not set back" restored the place after
  `toTop()` returned, but `reload()` had read it before its first `await`,
  so the draw still went from place 0, and the break failed nothing.
  Written as a pick that draws on with no reload, it failed 6 checks
  (2026-12-09).
- **A check that one rule wins reads the rule it must win against.** #461's
  checks named the selected card's three selectors and read its colours,
  and passed three breaks that made the Owned rule win instead: `!important`
  on its border, its grid selector one class heavier, and one id heavier
  (the build review's breaks). The check now reads every rule that gives
  `.model-card.owned` a border and requires each of its selectors, with
  `.selected`, in the selected rule; each break fails it. A separate later
  rule naming the selected Owned card still passes (2026-12-01).
- **A check that reads a style rule compares the whole value.** #510's check
  that two parts add a room to their `right` asked whether the value held
  `var(--mm-page-bar, 0px)`, and passed with the `+` turned into a `-`. Its
  list of every part with `position: fixed` missed one written `fixed
  !important` (both a build review's breaks), and read `.gen-menu,
  .gen-menu-panel` as one name. A value is read with its `!important`, and a
  list of selectors is split (2026-12-25).
- **A failure report the console cannot print hides the failure.** A check
  expecting the settings' ⚙ failed on HEAD, and printing it crashed the
  suite on Windows' console (cp1252) before any FAIL line; `download_test`
  writes with `sys.stdout.reconfigure(errors='backslashreplace')` (#224).
- **A suite HEAD cannot import is proven by breaks.** #229's server suite
  imports what HEAD lacks: 11 deliberate breaks of the new code each failed a
  check instead, and 3 of the page's. The late-answer check passed its break
  until it opened the panel - a redraw the break needed to show.
- **A work check takes the real request's shape.** At the suite's page of 4
  tiles, a part read 4 of 14 base-model groups, and Classic grew 5.3 steps
  per image and group - under the bound meant to catch it. At the tab's 100
  it grew 87.8, against Single pass's 0.7 (#259).
- **Clear `__pycache__` after swapping files.** Python reuses bytecode when the
  source's mtime (to the second) and size match. `SCHEMA_VERSION = 23` to `24`
  is the same size, a swap reproduced the timestamp, and the stale bytecode
  kept version 23: the v24 migration silently never ran, through two restarts.
  If a change "does not take effect", compare the cached `.pyc` with a fresh
  compile before suspecting anything else. A break runner gives each run a
  fresh bytecode folder (`PYTHONPYCACHEPREFIX`): two of #408's breaks, the
  same size and written within a second, ran the one before's bytecode, and
  the runner reported 5 failures for a break that fails 1. A runner in WSL's
  Python names it in `WSLENV` too (`tests/README.md`, `MM_ROOT`): #385's set
  it alone, Windows' Python never saw it, and every break wrote its bytecode
  into the copy's own `__pycache__`; one swap of two lines, the same size,
  left its break there, and a build review's run of the copy failed on it.
- **A check that fails once is run twenty times on HEAD before it is blamed
  on the change.** One download test asserted which of two threads started at
  once recorded itself last: the scheduler's choice, 1 run in 20.
- **A swallowed error looks like an unrelated failure.** A test's own helper
  named `usable` shadowed the imported `usable`; the paging code caught the
  recursion and reported "no models kept".
- **Look at what a run leaves behind.** Node's coverage reports were never
  removed: 9,429 of them, 4.6 GB. Every `--all` parsed them all, and two
  modules deleted long ago stayed "used" in `test_map.json` (92 entries). With
  a tracer that hooked every call, `--all` had grown to 72-83 s; it took 31
  s once both were fixed. Time a run plain and traced before guessing why
  it is slow.
- **A slow run: wall time against CPU first.** The browser suites ran 95 s
  summed against 31 s of CPU: they waited, mostly on timers. More at once,
  4 to 12, took `--all` from 61.3 s to 27.6 s, and tracing for `--changed`
  cost nothing (#270). A probe charging each idle gap to the timer that ended
  it found which waits were the harness's own (#271) and which the suites'
  (#272). A saving across suites is the sum over the number at once
  (twelve then, twenty since 2026-12-11): 13 s summed was about 1 s - a
  side agent caught a table that gave the sums.
- **Importing `model_manager/ui/settings.py` loads Gradio**, 2.6 s: a
  setting's `onchange` check in `download_test.py` took that suite from 0.9 s
  to 3.2 s. Such checks go in `settings_api_test.py`, which loads it already,
  and whose saves run `onchange` through Forge's own `opts.set` (#279).
- **A live check of a limit needs work slow enough to watch.** LoRAs
  downloaded in 2 to 6 s, and the settings window took longer than that to
  save: lowering 3 at once to 1 found one download still running, and showed
  nothing. Lowered through the window's own save route the moment 3 ran, none
  stopped and the next started only once none ran (#279).
- **cProfile inflates Python-level work.** `copy.deepcopy` profiled at 4.7 s
  of `generations_scale_test`, and took 0.74 s timed directly. Time a suspect
  on its own before planning around it.
- **A comparison of two ways cannot catch a wait too short.**
  `generations_grid_test` compared Classic with Fast after each control; with
  no wait at all both read 200 tiles of 250, alike, and it passed. Its waits
  now count to the whole level (#272): a wait is for what the check reads,
  never for a time that usually covers it. And a wait for words both states
  hold is met before the change: "Group by" is inside "Group by (Model ›
  Day)", so a wait for the button to hold it passed before the click back to
  Nothing (#444, a plan review); it waits for the exact text.
- **A check that reads a prompt box after a press does not see whether Gradio
  was told.** The stand-in's box shows any text written to it; Gradio takes it
  from the box's `input` event alone. With #294's event taken out, or sent to
  the positive box alone, every check passed (its build review, 2026-12-26). A
  check listens for `input` on each box the press changes.
- **Text moved into a child is checked on the child, after a change.**
  `setText` writes only what differs (`core.mjs`), so at page load a write
  to the parent wipes nothing, and a check of the parent's `textContent`
  reads the same words with the child gone. #444's 0.92.5 moved each toolbar
  button's words into a span the stylesheet cuts; the break that wrote over
  the button failed only the checks reading the span after a pick, a tick and
  an order (5 of them), and none of those reading the button's own text (19
  lines in four suites).
- **An answer held to arrive late says something the newer one does not.**
  #406's suite held a request and released it after a newer one; its
  stand-in built the held answer at release, from the same data, and for the
  names both shared it said what the newer said: a build that kept the older
  answer passed (a break run). And a wait for "settled" was met by the answer
  before the one awaited, which still held the names. The held answer is
  built when asked, with a value of its own, and the wait names a value only
  the awaited answer has.
- **A dropped request's stand-in also goes on talking.** #502's stand-in
  failed its stream as the page aborted it, as a browser does, and a break
  that took out the page's own guard against a late line passed every check:
  no line could come late. One case now keeps the stream open after the abort
  and sends on it, and the break fails.
- **A check around a change made in a thread first sees that the change
  told.** #434's compared a grouping's answers after a change with a fresh
  one; an exception in the thread changed nothing, the two agreed, and it
  passed. It now also requires the first answer to differ. And a check of
  which tables a statement reads cannot see a join to a table it reads
  anyway: the words' and the opened prompt's checks passed with #434's own
  join put back. The plan (`EXPLAIN QUERY PLAN`) shows it. And a check of the
  plan names the table's index and the column it is searched by, and refuses
  a SCAN: #506's first one passed on any line naming `image_galleries`, a
  scan of it included. Two breaks that read a table whole now fail it.
- **A break can be made in memory.** A module hook (`module.registerHooks`,
  or an `--import` preload) rewrites a page module as Node loads it: no file
  is touched, and suites can be proven side by side - #272's five were, at
  once.
  It is also the quick way: #502's runner, a copy of the tree for each break,
  did not finish 8 in 59 s; with `node.exe --import ./<hook>.mjs <suite>`,
  eight at a time, 12 took 14 s. The hook says at the end whether its text was
  found, or a break that never applied passes for one no check notices.
- **A stand-in puts a control where the WebUI does.** #328's suite put
  ADetailer's detector dropdowns among Generate's inputs, where the first
  build looked, and passed; the WebUI has them only among the paste's
  fields, and the build did nothing live. Read the extension's own `ui()`
  before standing in for it. And it answers as the server does at each
  stage: #365's suites ended a sync with `folder` still set; the server's
  thumbnails stage empties it, and the page drew an empty end line, seen live
  on 7880. Read the job's real `/progress` answer at its end before writing
  the stand-in's. And it answers only what it is asked: `forge_preset_test`'s
  library stand-in returned every version whatever the page asked, so #205's
  break - the substitute left out of the lookup - failed 1 check; answering
  the ids asked, it failed 7. And a guard against an answer the real
  service does not give today is held only by a stand-in that gives it:
  `models_of_versions` keeps only the versions asked, and with a stand-in
  listing only those, as Civitai does, a break mapping every version listed
  passed; listing one not asked, it failed (#456). And a Civitai stand-in
  answers each route as Civitai does: #375's gave one payload to every
  route, so the metadata
  sync's batch named files as the one-model answer does. The suite passed;
  on 7880 the note's Sync left the wrong id, because the batch names a file
  otherwise (`model_manager/civitai/AGENTS.md`). And it never hands the page
  a verdict the server works out: `resources_other_versions_test.mjs`
  answered the plan route with `pick: 'same'`, so the suite passed while
  `pick_kind` could never answer `same` for an image named by version alone
  (#377). A review reading the code found it; a check on the server's own
  path (`other_versions_test.py`) now covers it. And its first answer is the
  server's too: `send.your_checkpoints` picks the image's own checkpoint and
  suggests the one Forge has loaded. Two #400 suites answered neither, so
  Change's window opening on Suggested (6a) and the dialog's pre-ticked first
  tick (6b) went unchecked until each commit's review. #418 again:
  `send_absent_test`'s `/send/checkpoints` stand-in answered `picked: null`,
  and every suite and five reviews passed a dialog that pre-picked a
  checkpoint whose drive was away; the live check on 7880 found it (0.78.8).
  And it judges what it is handed: `queue_several_test`'s `family_pick` gave
  picks by path, whatever family it was handed, and its file with no library
  row was of the selected one's family, so the press's bug for such a file
  of another family - no VAE or text encoder, no refusal - never showed from
  #400 to #406 (0.76.17). And with the attributes Gradio gives it: the
  original Forge's top-bar blocks have no `elem_id`, yet carry Gradio's
  `component-<n>`; #489's stand-in left the id out and passed 0.100.1's
  lookup of a block with no id (`javascript/shared/AGENTS.md`, "The
  Checkpoint box").
  And it changes the page as the real one does: `generations_tab_test`'s
  paste button counted its presses and left the prompt as written, and Send
  waits until Forge's paste rewrites it (`pasteWithButton`, up to 20 s). Its
  img2img notice check passed only because a later Send wrote other text
  into the same box, which ended an earlier Send's wait; once both Sends
  pasted the same image's text (#236), it timed out. The stand-in now takes
  the settings line out, as Forge's paste does; `forge_preset_test`'s does
  so when asked (`pasteRewrites`); `generations_send_test`'s and
  `generations_view_test`'s do not, and the other suites with a paste
  button hand the paste to a stand-in loader or cut the wait (`pasteMax`)
  (2026-12-21).
- **A stand-in for a failure fails as the system does.** #388's check of a
  move failing partway raised before anything moved. A file another program
  holds does not fail that way on Windows: `shutil.move`'s rename is
  refused, it copies the file, then cannot remove the original, and the
  file is in both places. A reviewer's probe on a really held file, under
  Neo's 3.13.15 and the original Forge's 3.10.6, found it: the fix's first
  version left that copy in the new folder. The stand-in now copies, then
  raises. Holding the file for real does it with no stand-in: Python's
  `open()` shares reading and writing but not deleting, so a file the suite
  keeps open is refused its rename and deletion as for another program;
  `_winapi.CreateFile(path, 0x80000000, 0, 0, 3, 0x80, 0)`, sharing nothing,
  refuses even reading. The hold is taken where the code meets it - a
  scripted reply's step, a stand-in for a call the code makes (`identify`),
  a wrapper around a method (`_join_parts`) - and let go in a `finally`, or
  the next check meets a held file (#390). And a part of a check can pass on
  any code inside a tuple that fails on the old: #422's "added to the
  library" read `synced[-1:]`, which an earlier check had left at that path.
  Count from the length before. And a stand-in that never reads what the fault
  is in cannot fail: the infotext reader of `generation_replay_test` did not
  look at the selected checkpoint, so #441's "fails first" checks on a None
  would have passed on the old code. It raises on None now, as Neo's does.
- **A wait's check counts its looks and times both ends.** Asserting the
  constants' values says nothing of their use: with #441's limit and step
  asserted, removing the sleep, sleeping 1 s and a fixed 12 s limit all
  passed. A count of 4 to 12 looks and a ceiling on the time caught them.
- **A suite's subject is in its docstring, not its name.** #363's plan put
  NSFW checks in `generations_switch_test` (the Your generations on/off
  switch, #27) and `gallery_count_test` (a refresh's size, #103), going by
  their names; they went into `generations_test` and `api_test`. #168's
  plan put the runner's checks of tasks of several checkpoints in
  `queue_several_runs_test` - #406's preview window, with no stand-in for
  Forge's Generate. They went into `queue_runner_test` (2026-12-06).
- **prove.14** **Synthetic data takes the real data's shape: read it first,
  read-only** - how often a value repeats, as the live data has it.

### The code

- **In a suite, `database_path()` names the repository's own stale
  `models.db`.** Suites hand the fixture library in as `_db_instance`, so a
  helper that reads the path - `migration_state()`, `database_state()` -
  looks at another file: #241's repairs route answered nothing in its suite,
  as `migration_state()` read schema 21 there and reported a migration.
- **Page sizes in a suite:** one paging fewer items than the settings allow
  lowers `gallery.MIN_PAGE_SIZE`; one shrinking the two scrolling tabs' part
  sets `gallery.TILE_PART`. Both are read when asked; `page_sizes_test`
  holds the real range (#230).
- **`check_python_references.py` does not model `@staticmethod`** called on an
  instance; make such a helper a plain method rather than leave a red check.
- **A text search for names sees only what it was written for.**
  `check_js_references.mjs` looked for "word(": it took `/\b(error)/` for a
  call to `b`, and passed a name only read - #115's `[...currentImages]`,
  caught only because a browser suite ran that line. It parses the modules
  now (acorn, #116), and a name has to be created where it is used: its
  function, a block around it, or the file. Its other checks still read the
  text. And a pattern that forbids a comparison by hand cannot see another
  spelling of it: #480's check of no type compared with 'checkpoint' or
  'model' passed a break that narrowed `names_checkpoint` with
  `in ("model",)`; only a behaviour check of that half failed it, added after
  the build review (2026-12-09).
- **A client method made of the client's own calls is given to the fakes as
  it is** (`get_models_or_gone = CivitaiClient.get_models_or_gone`), so
  suites run the real logic over the fake's answers. 11 fakes needed it for
  #262; a stub per fake would copy the rule 11 times.

### The environment

- Run the tests with the WebUI's own Python - it has FastAPI and torch - and
  Windows `node.exe` for the browser suites. Neo's venv is Python 3.13
  (`sys.monitoring`; comprehensions inlined, no frame of their own); the
  original Forge's is 3.10, so the tracer keeps a profile-hook fallback.
- Windows' Python cannot lock a SQLite file on a WSL path: a throwaway
  database goes under `tests/work/`, on the Windows drive.
- **The suites run under Neo's SQLite alone.** What only the original
  Forge's 3.37.2 needs passes without it: with `DISTINCT` taken out of
  #434's scan, the two search suites passed. A check stands in for the other
  SQLite - there, `MATERIALIZED` taken out of the SQL.
- **Hundreds of TestClient requests in one suite can use up Windows'
  ports.** At 959, break runs of two suites close together hung in
  `client.get`, with about 10,000 of 16,384 ports in TIME_WAIT; the cause
  was inferred, not traced (#434). A big loop calls the endpoint's function.
- **`timeout` from WSL does not stop the suites.** It ends the WSL side and
  the runner; a suite the runner had started, a `python.exe` or a `node.exe`,
  runs on, for seconds or until it is stopped. Three hung copies of one suite
  kept running after their runs timed out. Find them by command line -
  `Get-CimInstance Win32_Process` with the suite's name in `CommandLine`, from
  `powershell.exe` - and stop only those (`taskkill.exe /F /PID`) before the
  next run: `download_test`, started while a cut run's copy of it still ran,
  failed at once with `FileExistsError` on its own folder (2026-12-25).
- **An `--all` that shows a few lines is slow, not stuck.** Its results print
  in the list's order, and the slowest suites start first: a run cut at 60 s
  showed 7 lines, and some 90 had written their file in `tests/work/trace`.
  Read those files' times, and look for another session's tests in WSL
  (`ps -eo args`): beside them, runs of 48 s passed the minute (2026-12-25).
- **A full run in a scratch tree needs `tests/work/test_times.json` copied
  in.** Without it the slowest suites do not start first: the same tree was cut
  at 60 s with 262 suites passed, and with the file passed whole in 46.8 s
  (2026-12-26).
- **Suites run in groups by name are listed once, first.** Each run rewrites
  `tests/work/test_times.json`: five groups sorted by it, one run after
  another, each passed, and together had run 248 of 362 suites. Compare what
  ran with the whole list (2026-12-25).
- **Windows' Node wakes an idle timer on its clock's tick, 15.5 ms apart.**
  Measured with `node.exe`: 0, 1 or 10 ms take 15.2-15.5 ms, 16 ms takes
  29.7, 50 ms takes 62.2. A look every 50 ms slept 62; a 20 ms sleep, 31.
  Linux Node in WSL reads `/mnt/f` over 9p and is slower still: measure with
  `node.exe`.

## Testing

- Every `.py` in `tests/tools/` runs as a check in `--all`. A tool run by
  hand - a measurement, a trainer - lives in `tools/`.

## Kept elsewhere, and true here too

Rules whose main code is in another folder, which this folder's code must
keep as well:

- `javascript/shared/AGENTS.md`, "Send sets a field through Forge's paste
  wherever the paste has one".
