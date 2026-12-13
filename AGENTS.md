## reverse-ponytail

If your session-start text already holds the reverse-ponytail core (Claude Code imports it, and Codex's plugin hook hands it), skip this block.

Otherwise, before any task, and again after a compaction, read these whole, in this order:

1. `.reverse-ponytail/core/WORKFLOW.md`: the core's rules. The cases each rule was learned from are in `.reverse-ponytail/core/WORKFLOW-BACKGROUND.md`: read a rule's background there when its edge is unclear, not at the start.
2. Each file in `.reverse-ponytail/core/adapters/`: the procedures this project chose.
3. `.reverse-ponytail/WORKFLOW.md`: this project's local workflow.
4. `.reverse-ponytail/settings.json`, and `.reverse-ponytail/settings.local.json` if it exists: the values the adapters use.

# Working on this extension

**Every change goes through reverse-ponytail's loop: its core,
`.reverse-ponytail/core/WORKFLOW.md`, and this project's local workflow,
`.reverse-ponytail/WORKFLOW.md`, both imported by the root `CLAUDE.md`.**
They hold the steps from taking an issue to committing, each with its rules;
their backgrounds are in the `WORKFLOW-BACKGROUND.md` beside each, which
nothing loads.

**A numbered rule's background, where it has one - the case it came from,
its numbers, the owner's words - is in `BACKGROUND.md`, under the rule's
number.** Nothing loads that file: read it when a
rule's edge is unclear, and before changing the rule.

A model manager for SD WebUI Forge: it lists what is on disk, enriches it with
Civitai metadata, and lets you browse and download more.

This file, the loop's files and the AGENTS.md in each folder are everything
an agent needs here: how to work with the owner, the shape of the codebase -
what each part is *for*, and which of its rules were learned the hard way.
The loop's files hold the loop every change goes through; this file the rest
of the working agreement and what spans the whole repository; each folder's
holds the rules for its own code ("Folder files", under "Layout"). None is a
file listing; `ls` does that better. A `CLAUDE.md` only imports the AGENTS.md
beside it - the root's ends with reverse-ponytail's block, as its setup
writes it, which imports the loop's files - and holds nothing of its own:
the root's once described the architecture as well, drifted, and named three
modules that no longer existed.

**Every item added to an AGENTS.md or the local workflow is checked first, on
four counts.**
Verified: its facts and numbers read from the source - the diff, a
read-only query, a run - not remembered. Required: an agent working here
would get something wrong without it. Adding value: the code, its comments
and git history do not already say it. Not a duplicate: searched for in
every AGENTS.md, the core (`.reverse-ponytail/core/WORKFLOW.md`), the local
workflow, `BACKGROUND.md`, `.reverse-ponytail/WORKFLOW-BACKGROUND.md` and
`tests/README.md`; an
entry that covers it is updated instead. A proposed item says how it passed
each. Of the #287
round's six proposed lessons, three failed when the owner asked: one was in
`tests/README.md` already, one in the suite's own comment, one readable from
the code (2026-10-16).

**In the root AGENTS.md an item is a numbered rule line**: the instruction,
its edge and the facts needed to act on it, under its section's next number
(`live.9` after `live.8`). What it was learned from - the case, the numbers,
the owner's words, the date - goes into `BACKGROUND.md` under the same
number; a rule that is only a rule needs no entry.

## How to work here

### Asking, and changing

- **ask.1** Understand the question before answering it. If the ask is ambiguous, say
  which reading you took.
- **ask.2** **Public text - an issue, a comment, a commit message, a changelog line,
  test data - holds nothing of the owner's library**: the core's
  rule.publictext, and the local workflow's localrule.6.library.
- **ask.3** **User data is deleted only where the user decides.** A fix of
  rows an earlier version wrote wrong never runs as a migration or a startup
  tidy: it is a window the user opens, removing only what they tick. A guard
  against bad rows marks them, never deletes.
- **ask.4** Honour the existing structure rather than reorganising in passing.
- **ask.5** Keep everything generic. No module exists to serve one workflow.
- **ask.6** **Stop guessing after the second try.** Ask for a screenshot, a
  console line, a number.
- **ask.7** When showing an edit, name the enclosing method or class so it can be found.
- **ask.8** **"mm" means the Model Manager tab**, not the `model_manager/` package.
- **ask.9** **"dev" on its own is GitHub's `dev`**, not the local branch,
  which may hold commits not yet pushed.

### Getting it right

- **right.1** **A log line is not a version, and nor is memory.** Before
  saying what code a WebUI runs, check that the new code cannot print what it
  shows, and read when its listening process started (PowerShell's
  `Get-NetTCPConnection -LocalPort <port> -State Listen` and that process's
  `StartTime`) against the commits' times.
- **right.2** **Never guess at an import or a function name.** Read the
  module. Nor a name in an issue's text, nor where it says something is built
  - "is built here" can mean in that issue's own change, not in the code it
  names - nor a CSS class - grep `style.css` and the markup for a new class
  first - or what a column means, from its name: read every writer and its
  history (`git log -S`), and grep the AGENTS.md files for the pattern.
- **right.3** **Verify before asserting, especially about your own effects.**
  If you have not checked, say you have not checked. So for what a turn's own
  calls did - written from their results, read before the summary; code a plan
  leans on for a case it never ran; what a route takes, against what reaches
  the outside; what a reporter wrote - quote it; and what a plan says another
  system does - WSL's Python stands in for Linux, and a probe there costs a
  minute.
- **right.4** **A number a reporter is asked to compare is checked against the
  page's own**: the same filters, counted the way the page counts.

### The live data, and the WebUI running

- **live.1** **The live database is read in place, read-only** (`sqlite3` with
  `mode=ro`), never opened through `ModelsDatabase` - its migrations and
  writes would run - and never copied to a file. An in-memory copy of the
  columns a measurement needs is fine when agreed.
- **live.2** **`mode=ro` writes beside the file.** On a database in WAL mode
  it makes `-shm` and an empty `-wal` beside it where they are missing. A file
  that must stay as it is - a backup, a closed copy - is read with
  `immutable=1`, or copied first, and what `mode=ro` made beside a file is
  deleted after; the live database, which the WebUI holds open with its own
  `-wal`, is still read with `mode=ro`: `immutable=1` would skip what the WAL
  holds.
- **live.3** **`config.json` holds the Civitai API key.** Read it by key,
  never its first lines.
- **live.4** **The owner restarts the WebUI on the working tree, mid-task.**
  Neo loads this folder and the live database, so a migration not yet
  committed runs on it at the next restart: say so before a schema change.
  Once it has run, a further change to that migration reaches the live
  database only from its backup - delete the `-wal` and `-shm` beside it
  first, or the old log is replayed into the restored file. Before saying a
  restore is needed, read the live schema (`mode=ro`).
- **live.5** **Explicit words are masked** in anything shown in the conversation - word
  lists, prompts, sample data. Put the raw data in a git-ignored file under
  `tests/work/` for the person to open.
- **live.6** **This library is one of many, and this machine too.** A count
  from the live database says how this library is, not how much a bug matters:
  weigh a bug by what it does where the case exists, and fix what it has
  already written into those databases, not only what it would write next: a
  user does not read the issue, or know to Force sync. A default is chosen for
  a hard disk or a network drive as well as this machine: the hash threads
  stay at 4, though 8 ran faster on its NVMe - a hard disk or a network drive
  gets slower with more. A fallback this library never needs is reordered, not
  removed: the BLAKE3 and CRC32 lookups stay, last.
- **live.7** **Leave nothing running.** Kill any server, watcher or background
  job you start, in the turn you use it.
- **live.8** **Ask before every Playwright test.** No exceptions - a read-only
  one, and the side-by-side checks under "Proving a change", included - unless
  the owner asked for that test first, and a yes covers only the test it
  answered.

## Layout

```
scripts/model_manager_ui.py   the entry point Forge loads
scripts/model_manager_generations.py
                              the always-on script that records your generations
model_manager/                the extension proper
javascript/loader.mjs         the one script the WebUI loads: the version, then the loading module
javascript/tabs/              the four tabs' scripts, loaded only while on (shared/loading.mjs)
javascript/shared/            what they share
javascript/repairs/           one-off repairs' scripts, loaded only when the server names one
                              (model_manager/repairs/, #241)
style.css                     picked up by filename; see "The WebUI's rules"
tests/                        see tests/README.md
tools/train_nsfw_model.py     trains the NSFW prompt model from a library, read-only
tools/train_nsfw_from_civitai.py, run_nsfw_training.sh
                              the same, from a pull of Civitai itself, paced at 5 req/s
tools/measure_generations.py  times the Generations tab's requests at scale, v36 against
                              today's, on a throwaway synthetic library - by hand
tools/civitai_image_dates.py  measures when Civitai's images were posted, by id, for Civitai
                              mode's Uploaded menu - by hand, before a release (#485)
tools/measure_classic_grid.mjs
                              measures which suites grid_classic_test leaves out: those that run
                              no page code under the Classic grid that they do not run under Fast
                              - by hand
tests/v36_generations.py, generation_fixture.py
                              the v36 reads, frozen, and v36 libraries to migrate, for #231's suites
```

### Folder files

Each folder below has an AGENTS.md of its own: the rules for the code in it.
A one-line `CLAUDE.md` beside each holds `@AGENTS.md`. Claude Code reads a
folder's AGENTS.md only through it, because the root has a CLAUDE.md; it
loads both, and every parent folder's, once a file in that folder is read,
written or edited. A recursive grep, or a piped or chained read, loads
nothing (probed on Claude Code 2.1.296).

**Before planning work in a folder, read its AGENTS.md, and its parents'
files.** A plan drafted from greps alone would miss them.

A rule lives in the folder that holds most of the code it governs. Another
folder it governs gets a line in its own file, under "Kept elsewhere, and
true here too". A rule for the whole repository, or for files at its top,
stays here; a rule of the loop goes to the local workflow, never to memory
(rule.loopchange).

| File | What it holds | Sections from here |
| --- | --- | --- |
| `.reverse-ponytail/`, at the root | reverse-ponytail's loop, every change's steps from an issue to a commit: the copy of its core under `core/`, never edited, which the plugin replaces whole; this project's local workflow, `WORKFLOW.md`, its own rules and the settings' values; and its backgrounds, `WORKFLOW-BACKGROUND.md`, which nothing loads. Not a folder's file: the root `CLAUDE.md` imports the core and the local workflow. Until 2026-12-09 the loop was the root `WORKFLOW.md` | How to work here: Asking, and changing; Commits, pushes and issues; two of Getting it right. Conventions: the commit message. Learned the hard way: one of Proving a change |
| `model_manager/AGENTS.md` | The Python package: what each module is for, and what its parts assume | Layout: `model_manager/`; Where each rule lives; The library: files, versions and rows; Civitai: sync and downloads; The page; Your generations; Two WebUIs: everything has to work in both; Known gaps; The data; The code; The environment |
| `model_manager/db/AGENTS.md` | Everything that touches SQLite: tables, migrations, queries | Where each rule lives; The library: files, versions and rows; Civitai's images; Your generations; Proving a change; The data; The code |
| `model_manager/civitai/AGENTS.md` | What Civitai's API does that its documentation does not say | Civitai: sync and downloads; The data |
| `model_manager/api/AGENTS.md` | Lessons from the HTTP endpoints | The code |
| `javascript/AGENTS.md` | How the WebUI loads the page's scripts, and what the tabs' scripts assume | The page; The WebUI's rules, which are not obvious; Proving a change |
| `javascript/shared/AGENTS.md` | What the tabs share: each module, and the page parts they draw | Layout: `javascript/shared/`; The page; Two WebUIs: everything has to work in both |
| `tests/AGENTS.md` | How a check is written so that it proves something | Proving a change; The code; The environment; Testing |
| `BACKGROUND.md`, at the root | Where the root AGENTS.md's numbered rules come from, under each rule's number: the bullets as they stood until 2026-11-26, word for word, and later the case each new rule line was learned from. Until 2026-12-09 it also held the root `WORKFLOW.md`'s backgrounds, which the core's and the local workflow's backgrounds files now hold. Not a folder's file, and nothing loads it | Every section's background |

## The WebUI's rules, which are not obvious

- **webui.1** `style.css` is found by name, and linked after the WebUI's own, one
  `<link>` per extension.
- **webui.2** Both are stamped with the file's mtime **each time the UI is built** - at
  startup, and at Settings -> Reload UI - so a change needs a Reload UI to
  reach the browser, not just a page reload. `javascript/shared/` and
  `javascript/tabs/` need only a page reload (`javascript/AGENTS.md`,
  "Nothing in the WebUI versions").
- **webui.3** **Settings -> Reload UI runs the scripts again in the same
  process**, with the extension already imported, after clearing every
  callback; Extensions -> Apply and restart UI is a new process. So every
  callback is registered by the script (`scripts/model_manager_ui.py`
  registers the API's `app_started` itself), never at import, and nothing
  deletes the extension's modules to "reload" them. Edited Python needs a real
  restart; the scripts and the stylesheet, a Reload UI - and a script that
  imports a name added since the start fails until a real restart. Its button
  interrupts a running generation first: `request_restart` calls
  `shared.state.interrupt()` (Neo's `modules/shared_state.py`).
- **webui.4** The rest are the page's: `javascript/AGENTS.md`, "The WebUI's rules, which
  are not obvious" - how the WebUI loads the page's scripts, and what Gradio
  does to them.

## Two WebUIs: everything has to work in both

The extension runs in **Forge Neo** and in **the original Forge**
(lllyasviel's, installed at `F:\webui_forge_cu121_torch231`: Python 3.10.6,
Gradio 4.40.0, torch 2.3.1). Everything should work in both. A feature one of
them lacks - Neo's newer presets, Wan video - is skipped there, never an
error, and never a wrong answer written to the database.

Where they differ, and what the extension does about it - on the server in
`forge_host.py`, the one module that asks Forge anything; in the page in
`send.mjs`:

- **two.1** **Python 3.10 in the original Forge.** Nothing newer than 3.10
  syntax or library. Check with that install's `system\python\python.exe`,
  compiling each file's source with `compile(open(p).read(), p, 'exec')`, not
  `py_compile`. `datetime.fromisoformat` in 3.10 refuses `Z`, a zone
  without its colon (`+0200`) and a fraction of a second of other than 3 or
  6 digits, each of which Neo's 3.13 reads: a date read with it is put in
  one shape first (`version_order._iso`).
- **two.2** **SQLite 3.37.2 in the original Forge**, 3.50.4 in Neo's venv. An SQL
  feature is checked against the older: `WITH ... AS MATERIALIZED` needs 3.35,
  and 3.37.2 ignores the hint on a CTE it can flatten
  (`model_manager/db/AGENTS.md`);
  `json_each` and `json_extract` run there (#218, checked with that install's
  Python) - but `json_extract` refuses JSON holding `NaN`, which Python's
  `json.dumps` writes for a float NaN and a ComfyUI workflow can hand the
  sync: "malformed JSON" (`OperationalError`) under 3.37.2, read under 3.50.4,
  as NULL.
  An error in a release note's condition empties the tab's whole notes
  answer, so #232's condition matches the stored text with `instr`
  (2026-11-19).
  `julianday` is not exact in 3.37.2: it read 327 of 16,000 three-digit
  fractions of a second off (`…01.001Z` as `.000`), and past 3 digits 3.50.4
  rounds where 3.37.2 cuts (`.0009`): a moment compared to the millisecond
  is read to the whole second, the milliseconds added as a whole number
  (`newer_versions._order_key_sql`). And 3.37.2's parser runs out of stack
  ("parser stack overflow") on a deeply nested expression 3.50.4 parses:
  each step a subquery of its own.
- **two.3** **PIL 9.5.0 in the original Forge**, 12.3.0 in Neo's venv. Under 9.5, a
  value set in `Image.Exif().get_ifd(0x8769)` is not written out by
  `tobytes()`: `image_sync_test`'s JPEG fixture comes out with no text there
  (#370). Forge's own `piexif` way reads back under both.
- **two.4** **Python's limit on long integers.** Neo's 3.13 refuses to turn
  more than 4,300 digits into an int (`ValueError`); the original Forge's
  3.10.6 has no limit, so one file can read two ways. Text from a file is
  parsed with `parse_int` left unconverted where the number is not wanted.
- **two.5** **Python's limit on nesting.** JSON nested 1,000 deep raises
  `RecursionError` in the original Forge's 3.10.6 and loads in Neo's 3.13 -
  1,500 too; 3,000 fails in both: a record Neo stored that deep fails its
  reader there. #232's Fill passes such a record over (`fill_stored`); the
  restamp's `json.loads` does not.
- **two.6** The other differences sit beside their code: `model_manager/AGENTS.md`, "Two
  WebUIs: everything has to work in both" - no `blake3`, the detector's helpers
  moved, the other WebUI's files; and `javascript/shared/AGENTS.md`, "Two
  WebUIs: everything has to work in both" - the UI preset and the VAE / Text
  Encoder controls.

- **two.7** **They can share one database** (Settings -> Model Manager ->
  database path), and do here: Neo's setting points at the file in the
  original Forge's copy of the extension. The two copies must then be at the
  same version - an older copy does not migrate a newer database, but runs its
  old queries and writes against the newer schema: update both before starting
  either. From v32 a copy refuses a database newer than it knows (`_init_db`),
  and v33 is a fence for a copy that still has Scan Disk. Since 0.82.3 the
  first to migrate holds `models.db.migrating` beside the database for the
  whole migration; the other waits on it, up to an hour, then reads the
  version again and runs only what is left (#428).

- **two.8** **To see the original Forge's behaviour without starting it**, run
  the code under its Python with its packages on `sys.path` (`webui`,
  `webui\repositories\huggingface_guess`, `webui\packages_3rdparty`). Import
  nothing that reaches its `modules` - `forge_host.available()`, with its
  `webui` on `sys.path`, imports its `modules.shared`, CUDA and all: check
  which files exist instead.

## One stylesheet, one definition

All three tabs share `style.css`, and draw the same things: a filter bar, a
grid of cards, a details panel, a pagination strip, buttons. They were built
separately, each with its own class prefix, so for a long time each of those
had two definitions.

So:

- **css.1** **A component is defined once.** If both tabs draw it, one rule
  names both classes: `.mm-btn, .cb-btn { ... }`. Do not scope a copy to a
  tab: a copy at the same weight, later in the file, overrides the shared rule
  unseen - when a fix to the shared rule changes nothing in one tab, look for
  one.
- **css.2** **A `cb-`, `mm-` or `gen-` class is for something only that tab has** — the
  manager's sync dialog and its log. Not for a variation on
  something shared, nor for a state both have: a disabled filter is
  `.filter-disabled` in either (#84).
- **css.3** **A tab that needs a variation extends the shared rule**, with a modifier
  class and a variable where there is one (`--mm-btn-height`, `--mm-btn-bg`),
  rather than restating the box.
- **css.4** **State what decides a box; never let it be derived.** A
  `<select>`, an `<input>` and a `<div>` compute three different heights from
  the same padding, and Gradio's preflight resets `margin`, `background` and
  `padding` on every button inside a `gr.HTML` block, and its font, at a
  specificity one class cannot beat: each needs `!important`.

`tests/py/css_test.py` fails when a `cb-` rule and an `mm-` rule say the same
thing, so the next component that would have been copied has to be shared. It
does not yet look at `gen-` rules.

### Light and dark, every style

- **theme.1** **Every style covers light mode and dark mode. No exceptions.**
  A colour, a background, a border, a shade, a shadow: each is decided for
  both, and seen in both before it is done.

- **theme.2** **Take the theme's colour where there is one** - `--body-text-color`,
  `--background-fill-primary`, `--border-color-primary`,
  `--checkbox-background-color-selected` - with a fallback. Where it does
  not do in one mode, give that mode its own rule. This theme leaves
  `--input-background-fill` white even in dark mode, which is why the dark
  was once set outright, for both.
- **theme.3** **A colour of its own for one mode goes under `.dark`**: the light rule
  first, `.dark .x { ... }` after it. A `.dark` rule outweighs a later
  `:hover`, `.active` or `[data-state]` rule of the same weight, so it goes
  before them, or names the state itself (`.dark .x:hover`).
- **theme.4** **A shade is not a colour.** `rgba(0, 0, 0, 0.2)` darkens a dark page and
  greys a light one: a light mode gets a lighter shade (0.03-0.06), and the
  dark one moves under `.dark`.
- **theme.5** **Text on a dark badge over an image** - a date, a count, a button on a
  tile - is dark in both modes, and says its own text colour.
- **theme.6** **A grey is weighed on white.** `--body-text-color-subdued`, the
  version's grey (`#9ca3af`), is 2.54:1 on white: under 4.5:1 for text and
  3:1 for an icon. A control always shown takes `--neutral-500` (`#6b7280`,
  4.83:1) in light mode and the subdued grey under `.dark`, as the gear and
  Feedback do since 0.85.0. #443's plan gave them the version's grey; its
  fresh review found it. A colour is weighed on the darkest background it is
  drawn on too: an image card is 0.03 black, and 0.06 hovered.

**What the WebUI does to our markup, and what wins against it:**

- **theme.7** **Gradio colours every element in an HTML block** -
  `.gradio-container-4-40-0 .prose * { color: var(--body-text-color) }` - at a
  weight one class cannot beat. A colour of ours is set with `!important`, and
  so is every state rule that sets a colour on the same element, so their
  order among themselves holds. It reaches an icon's `<path>` too: an icon
  takes the button's colour with `svg, svg * { color: inherit !important }`.
- **theme.8** **Gradio's form reset draws every checkbox in its container itself**
  (`appearance: none`, and once ticked a white tick) with no fill: a ticked
  box is filled in our tabs (`#model_manager_app [type="checkbox"]:checked`
  and the other two roots). The settings window and the dialogs are added to
  the page's body, outside the container, and keep native controls.
- **theme.9** **It resets a `<button>`'s font, and not a link's**, so a button
  that opens a page is a `<button data-open-url>` (`core.mjs`), not an `<a>`:
  `link_buttons_test.py` fails on any `<a>` with `mm-btn` or `cb-btn`. A
  button opens on a click alone: no middle click, no "Copy link".
- **theme.10** **It gives an input a bottom margin**
  (`.gradio-container-4-40-0 .prose input`, 4px), which only a last child
  escapes (`.prose :last-child`): a box with something after it says `margin:
  0` (`.queue-select-switch > input[type="checkbox"]`).
- **theme.11** **It sizes a text input itself** (`.gradio-container-4-40-0
  [type="text"]`: 16px text, 8px 12px padding, a white box), beating one
  class: its type and element name under a parent class win (`.gen-sync-add >
  input.mm-settings-input[type="text"]`). A `<select>` inside a tab loses the
  same way (#243).

- **theme.12** **Seen in both modes, in a real browser, before it is done.**
  linkedom has no layout: probe in headless Edge (`tests/README.md`, "Probes")
  on a page that loads what the WebUI loads - Gradio's `assets/index-*.css`,
  the running theme (Windows' `curl.exe http://127.0.0.1:<port>/theme.css`),
  the WebUI's `style.css` and every extension's, in the page's order (its own
  `<link>`s list them) - one copy of the markup in light mode and one under
  `.dark`. Measure what the change is about with `getComputedStyle`, against
  the stylesheet before it (`git show HEAD:style.css`): what should not move,
  in either mode, must come out the same. And measure a new control against
  the same control elsewhere in the window; what it does to the box it sits
  in; a box placed against one the change resizes - a menu's list, absolute
  in its button's anchor - measured as well as the box itself; a row's fit at the width the live tab gives it; a window's fit in its
  own placement at a short window's height (headless Edge's
  `--window-size=1280,720` gives a 628 px page, a 720 px page needs
  `1280,812`), and "unchanged where it fit" at more than one height; a change
  inside Forge's own markup on the running test WebUI, not on copied markup; a
  control that switches a layout while open, switching, both ways; a list's
  room with more rows than the room holds; and alignment where the text ends,
  with a Range over the text
  (`document.createRange().selectNodeContents(el)`). The probe sets the
  page's font as the page computes it: the dialog's controls compute Arial at
  13.6 px, inside a 16 px dialog, where a 9em cell is 144 px. A line count
  from a Range's rects is taken per element: over a cell holding a button,
  the button's box and its text give two tops. And a mark drawn outside its
  box - a ring, a shadow, an outline - is seen in a screenshot of each
  container it is drawn in: `getComputedStyle` reports it whole where a
  parent's `overflow` cuts it off. The probe's markup is the change's own,
  as staged, never a mock-up's, which may hold a later commit's controls.

## Conventions

- **conv.1** Comments explain **why**, not what. If a line needs saying twice, the second
  one is not a comment.
- **conv.2** Tests assert what the code does, never what someone's library
  happens to contain.
- **conv.3** **A stop needs a way back.** A dialog that blocks an action
  offers that action again once its cause is fixed.
- **conv.4** **The prompt is the user's.** The extension changes it only where
  the person pressed for that; any other change sits behind a switch, named
  for what it does to the prompt. **A substitute is shown, and named, before
  the press**: a version or file used in place of the one named - the newest
  version for a deleted one - is shown and named before the press, never only
  reported after it.
- **conv.5** **A window opening reads no disk and scans nothing whole** - nor
  a scan of the whole database in its place. A figure that only previews a job
  is dropped, and the job says it as it finds it.
- **conv.6** **Text that tells the user what another part does is read against
  that part's code.** So is a setting's own text, in both places that draw it:
  a setting with `switch` is an on/off box in the settings window and a
  dropdown of its choices on Forge's Settings page.
- **conv.7** **What the user reads is whole sentences, each with a start, an
  end and a meaning**, not notes ("On: ... Off: ...", "0: as many as the
  machine has processors"). A rule worth stating comes with an example: the
  base model SDXL 1.0 becoming the folder SDXL_1.0.
- **conv.8** **A notice says what happened, whole, and never points at
  another** ("as the next notice says"): it names what it is about itself.

## Versions

`MAJOR.MINOR.PATCH.BUILD`, as `model_manager/version.py` explains. The build
is the commit's place in the history and is never written down; the rest is.

**Before each commit**, decide which it is:

- **ver.1** **A minor version**: a feature that means something on its own,
  even inside an existing tab - the settings window, the trained NSFW model.
  Bump MINOR, PATCH to 0. A change to what a core action does - Send, Sync, a
  download - is one too. Unsure, propose a minor and say why.
- **ver.2** **A patch**: any other change a user can see - a fix, an improvement, an
  addition to the latest feature or to any other. Bump PATCH. A patch belongs
  to no feature; it only comes after the latest minor version.
- **ver.3** **A bug fix is always a version**, whether a user can see it or
  not: a patch by default, a minor when the owner calls it one, and a
  changelog line saying what was wrong.
- **ver.4** **Neither**: tests, docs, refactoring - nothing a user sees, and no bug
  fixed. No bump; the build moves on by itself, and the changelog does not
  list it.
- **ver.5** **A change of several commits**: the first and the last carry a
  version; one between may, when it has functional content. A commit between
  that only moves code carries none; the first carries one even when it only
  moves code. A change that is a minor starts at 0.x.0 with its first commit,
  then 0.x.1, 0.x.2: decide minor or patch for the whole change before
  numbering any. Quote the owner's words, not a note of them.
- **ver.6** **A major version** is the owner's call, when the extension is ready.
- **ver.7** **A merge commit carries no version.** Its build counts the
  merged branch's commits too - 886 where HEAD's count plus one was 882 -
  and `version_test` holds the newest changelog build to HEAD's count or the
  next: the version goes on its own commit right after the merge.

Then, in the same commit:

1. `VERSION` in `model_manager/version.py`, and the same in `version.json` at
   the root: installs read that file from GitHub to learn a newer version is
   out (`model_manager/update_check.py`), so it has to say the version the
   branch now holds - and its `build`, the same number as the changelog line
   below, which the header's notice shows. Its `note` is kept for later and
   shown nowhere yet. `tests/py/version_test.py` fails when any of them
   differ.
2. `CHANGELOG.md`: a line under the latest minor version's heading, newest
   first - `- **0.20.3** (build 203) - What changed.` - where the build is
   the commit's count once committed (`git rev-list --count HEAD`, plus one).
   A minor version starts a new heading, with two or three sentences on what
   it gives the user.
3. `README.md`, for a minor or major version only: its "What's new" holds five
   of the biggest features, a short paragraph each, picked by the owner (#471) -
   a minor version's paragraph is proposed, and goes in only on the owner's
   pick, the least of the five going out.
4. `model_manager/data/release_notes.json`, when a user needs to know or do
   something: a note, shown at the top of the tab it concerns (see
   `model_manager/release_notes.py`). A feature worth finding is
   `"audience": "everyone"`; something to do after updating - a sync with every header read again,
   update the other copy before a migration - is `"update"`, which a fresh
   install skips; a tab's introduction is `"new"`, for a first install
   alone. A note that concerns some installs only names a condition
   (`"when"`, one of `CONDITIONS` - `custom_database` for two WebUIs sharing
   one database), so everyone else is not told it. What everyone should read
   is `"important": true` - first in the pile, headed [Important]. A note
   asking again for what an earlier one asked - another sync like it - names
   it in `"replaces"`, so it is asked once. A button, if one helps,
   names an action the page knows (`NOTE_ACTIONS` in
   `javascript/shared/notes.mjs`). Most releases need none.

After committing, tag it `vMAJOR.MINOR.PATCH`. Tags, like commits, are pushed
only when the owner asks - and every push to `dev` and `main` takes them all
(see "Branches").

## Learned the hard way

What earlier sessions got wrong, or took too long to find. Each of these cost
real time once. The working agreement's own lessons are in the loop's files
and under "How to work here"; a suite's traps - what linkedom lacks, a test
something else rescues, waits - are in `tests/README.md`.

Lessons about Civitai's data and the files sit beside their code:
`model_manager/AGENTS.md`, "The data"; `model_manager/db/AGENTS.md`, "The
data"; `model_manager/civitai/AGENTS.md`, "The data".

### Proving a change

- **prove.1** **Measure at the sizes the page asks**: a page holds 5 to 50
  cards, not 100.
- **prove.2** **"No case is slower" is measured on a small library too** -
  short texts, a search whose first word is found nowhere - not only on the
  live one.
- **prove.3** **Drive the page's own control, not its endpoint, nor the page's
  own function**: a POST to a route, or a call of the function a button calls,
  skips what the page does around it - a download's poll, Forge's lists
  refreshed, what a dialog lists and hands on.
- **prove.4** **A live check uses a case only the new code handles**: the
  image, the file, the setting the old code gets wrong, as a suite's check has
  to fail on the old code. A live check that does not reproduce the failure
  shows the change runs, not that it fixes: say so in the commit, and ask for
  the observation that would settle it.
- **prove.5** **A live check reads that what it tests ran, and ends with the
  query that found the bug**, over the whole library, not only the new rows. A
  fix of a race says in the console when it acted, and a run counts only with
  that line.
- **prove.6** **A fault behind another is seen with the first one fixed
  alone**: a scratch build holding only the first fix, put on the test WebUI
  and never committed, shows what the first fault hid.
- **prove.7** **An extension's error does not stop a run.** Forge's script
  runner catches it (`*** Error running process`, `modules/scripts.py`) and
  goes on without the extension: the run ends Completed, and the infotext
  still carries the extension's line. Only the console shows it, and 7860's
  console is the owner's window: ask for it.
- **prove.8** **A file Civitai should not know has a byte changed inside
  AutoV1's window.** AutoV1 hashes the 64 KB at 1 MB (`hashing.py`), and
  Civitai is asked with it when the SHA-256 misses, so a byte appended is
  still found: flip one at `0x100010`, in a file over 1.1 MB.
- **prove.9** **Reproduce the slow case.** A check of a load limit holds the
  answers - each Civitai answer held 2 s in the test browser (`page.route`) -
  as a run with copies ready shows no load; the count in flight is weighed
  before the times.
- **prove.10** **An empty grid: read what it asked the server.** The Model
  Manager's grid draws nothing until Load Models, and its filters are kept in
  the browser; the NSFW maximum "Unknown" hides nothing.
- **prove.11** **Measure; do not estimate.** Time each part of a query rather
  than reading it, and check what a timed call returned, not only how long it
  took.
- **prove.12** **A disk cost is measured cold.** Warm, Windows holds the
  folder listings. Sysinternals RAMMap empties the cache without a restart,
  from an admin prompt: `-Ew`, `-Es`, `-Et`. A second run straight after shows
  whether the first was cold.
- **prove.13** **A prototype times the whole answer**, not the query that
  picks a part: what is built on top of it can be most of the time.
  `tools/measure_generations.py` times the Generations tab's requests at
  scale.
- **prove.14** **Synthetic data takes the real data's shape: read it first,
  read-only** - how often a value repeats, as the live data has it.
- **prove.15** **A refactor is checked on real data, before and after.** Run
  every real sidecar through the old code and the new, read-only, and compare
  every field; then make one deliberate change and see the comparison catch it
  - a comparison that cannot fail proves nothing. A schema change the same
  way: HEAD's package beside the tree's, on an in-memory copy of the live
  tables, the migration's backup pointed at memory (a local script, under the
  git-ignored `tests/work/r133/`; what it once found:
  `model_manager/db/AGENTS.md`, "Saying nothing is not a value").
- **prove.16** **A visual claim is measured, not eyeballed** - the owner's
  screenshot, pixel by pixel.
- **prove.17** **Old code and new, side by side on the live page, with nothing
  written.** Playwright's `page.route` serves a file of our own to the test
  browser alone - HEAD's from `git archive HEAD javascript`, or the working
  tree's past a stale copy - while the WebUI, its database and the owner's
  browser stay as they are; no Reload UI. With `page.addInitScript`, a probe
  runs before the page's scripts. Run each side several times: a race shows in
  some loads only. A fresh test browser already gets the working tree's
  scripts; a route is needed for HEAD's files, and for what the server's
  Python - the old code until a restart - answers. Near a destructive button,
  route its endpoint to abort as a net, the POST alone: a glob nets more than
  the button.
- **prove.18** **Two pages side by side share one Forge and one browser.**
  Each page is brought to the front before it sends - Chromium slows a
  background tab's timers - the first page alternates, times are compared only
  between sends in the same place, and a picture is waited for until it
  changes. Where the old code's clock stopped early, its times are not
  compared.
- **prove.19** **A paired check sends from every place the code is reached
  from** - each gallery, and each extra it adds (an upscaler, a video's
  frames, img2img for an image-to-video model, a LoRA renamed) - and picks its
  targets as the tab shows them: the tabs hide what is rated above PG by
  default, and a batch has no ⋯ menu.
- **prove.20** **A live check runs in the WebUI the bug was seen in**: for the
  original Forge, its Python 3.10 and detector on 7860, not only Neo's 7880.
- **prove.21** **Scripted edits anchor on whole top-level lines.** A substring
  match can land in an indented copy, and a cut from one `def` to the next
  takes the next one's decorator: after any scripted edit, parse every changed
  file and compare its function count. A rename by regex: grep for the old
  name afterwards, in every quoting. A template's end is not its first
  backtick: a nested `${`...`}` ends there. A hand-formatted JSON file is
  edited as text, never loaded and dumped. A substitution over a whole file
  changes every copy of its line: count a pattern's matches before replacing
  it.
- **prove.22** **Compare a round of changes as a whole, after it**: the code
  before the round against the code after it, as well as each change's suites.
- **prove.23** **A finding is a claim until it is surveyed** - the code, a
  count from the real data - and goes to the owner with a recommendation. One
  success does not clear a race: measure it over several loads, and again
  after the change. A difference against data is checked against what this
  machine has, and a copy of the code's rule, run over the library to count,
  is first checked against what the page showed.
- **prove.24** **A stress test compares the page with the source data, never
  with the code's own plan**, with Forge's own paste of the file's infotext as
  a second witness. A difference the code makes on purpose is listed as an
  outcome of its own, "on purpose", counted toward the stop rule and never
  marked "same". A check after the Resources dialog reads the file the dialog
  offered. Such a test cannot see data that contradicts itself.
- **prove.25** **A sample drawn through a lookup cannot measure what the
  lookup misses**, nor a sample picked by a failure measure that failure: draw
  it from the whole set.
- **prove.26** **A live check says what it did not press.** A check of a
  refusal needs something refused, and a refusal is tried in each order.
- **prove.27** **Opening a model's gallery can write to the database**: its
  page is fetched from Civitai and stored first when fewer than a page of
  images are stored and Civitai has more (`gallery_page`, `api/images.py`). A
  read-only live check opens a version with a page stored, and presses no Load
  More.
- **prove.28** **So can opening a Resources dialog**: its hash lookups go
  through `/model-manager/resolve-hashes`, which keeps each answer in
  `resource_hashes`. A live check that must write nothing opens dialogs whose
  hashes are already answered, or says it wrote them.
- **prove.29** **A generation recorded with its press is replayed, not
  pasted**: a live check of what Send pastes uses a Civitai image, or a
  generation Sync images added.
- **prove.30** **A slowdown in a long session: the same action in a fresh tab
  first**, and the machine's load, before the page is blamed.
- **prove.31** Writing a check: `tests/AGENTS.md`, "Proving a change". Timing SQL:
  `model_manager/db/AGENTS.md`, "Proving a change". A delay on the page:
  `javascript/AGENTS.md`, "Proving a change".

- **prove.32** **A live Send changes Forge's saved state:** the checkpoint,
  the UI preset, the VAE / Text Encoder selection (`forge_additional_modules`
  and its per-preset copy) and the checkpoint each preset last loaded
  (`forge_checkpoint_sd`, `forge_checkpoint_xl`), in `config.json`; so does
  loading a fresh page. Read `config.json` before a live check and after it,
  key by key against a copy, and put back what it leaves through Forge's own
  control, pressed as Send presses it - a checkpoint put back by Send waits
  for the search's own answer, and the tile is checked first. A fresh page
  opens on the preset the WebUI started with, and draws Forge's controls as
  the UI was built, not as Forge holds them: read
  `/model-manager/forge-modules/current` and `config.json`, not the page. A
  Send of an image of another preset switches preset first and draws that
  preset's saved list, so a Send landing on a freshly opened page of its own
  preset is never met by itself: to meet it, route every page of the run in
  the test browser (`page.route` on `/`, the UI Preset's `"value"` replaced) -
  a page left unrouted moves Forge's preset back as it loads. A second Send to
  the same preset finds the modules the first left there ("already as
  needed"): clear them with Forge's own remove buttons first. A check that
  only reads, on fresh pages, routes them the same way, to the preset
  `config.json` holds; and the copy is kept until each key that changed is
  read from it and put back. The copy holds each key's value, kept in
  git-ignored `tests/work/`: a hash of each shows that a key changed, not
  what to put back.
- **prove.33** **A whole-tab fingerprint is not stable across a restart**:
  ADetailer's checkpoint box takes a value per process, and ForgeCanvas names
  its elements with a uuid per process. Compare control by control, against a
  second process of the same code.

- **prove.34** **A shortened text is read against its source for meaning, not
  only for survival.** A proof that every word of the source is still
  somewhere shows nothing was lost from the files, not that the short version
  kept what a reader acts on: each short line is read against its source for a
  dropped instruction, edge or fact.
- **prove.35** **A script that rewrites a whole file from an older copy undoes
  every edit made since.** It records a checksum of what it last wrote,
  refuses to write when the file differs, and the outside edit is folded in
  first.
- **prove.36** **Sync images saves its dialog's folder ticks at Start, and
  only then** (`api/generations.py`, `model_manager_image_folders_off`): a
  live check that ticks only its own folder leaves every other folder
  unticked in `config.json` until a later Start; ticking them back and
  pressing Cancel saves nothing. The ask names that write, or the check ends
  with a Start over the folders as they were.
- **prove.37** **A live check's Generate writes an image per batch item and
  the recorder's generation row with them** (`generations`,
  `generation_images`): the ask names both, counted from the batch size.

### The code

- **code.1** **Search the page too before saying the extension does not do
  something**: a search of the Python alone misses what the page does -
  `downloads.mjs` presses Forge's own refresh once a batch of downloads lands,
  and after a delete or a sync that changed files (`refreshWebUiModelLists`).
- **code.2** The other lessons sit beside their code: `model_manager/AGENTS.md`, "The
  code"; `model_manager/db/AGENTS.md`, "The code";
  `model_manager/api/AGENTS.md`, "The code"; `tests/AGENTS.md`, "The code".

### The environment

- **env.1** **Windows Python's printed lines end in `\r`.** A `while read` loop handed
  them to `curl.exe` with it, and the request broke: `tr -d '\r'` first
  (#230).
- **env.2** **This is Windows: paths are case-insensitive.** `claude.md` and
  `CLAUDE.md` are one file, and deleting the "duplicate" deletes the
  original - which is how `CLAUDE.md` once had to be written twice. And
  Python's `os.path.isfile('changelog.md')` answers True for `CHANGELOG.md`,
  where GitHub, which tells capitals apart, serves a 404: a check of a path
  GitHub serves matches each name against its folder's listing
  (`readme_links_test.there`).
- **env.3** The WebUI may not be on the default port. From WSL it cannot be reached
  directly; Windows' own `curl.exe` can. So is a script that asks it: WSL's
  `node` got ECONNREFUSED from 7870, Windows' `node.exe` reached it.
- **env.4** The project's hook ("Testing") reads the text of every Bash command, so it
  also refuses one that ends in the runner's path - a `cat`, a `grep`, a line
  of a commit message. Put the path in a variable (`F=tests/ru; F=${F}n.py`),
  or run a script file.
- **env.5** **WSL's shell here is zsh.** `noclobber` is on: a refused `>`
  leaves the old file in place to be read, and `>>` onto a file not there yet
  is refused too - write `>|` and `>>|`. `cp` asks before overwriting and `rm`
  before deleting: write `command cp -f` and `command rm -f`, though not
  inside `find -exec`, where `command` is zsh's own - write `-exec /bin/rm -rf
  {} +`. `echo` turns a Windows path's backslashes into escapes: keep a path
  in a variable, or use `printf`. A word starting with `=` is looked up as a
  command: use `printf -- '-----\n'`, not `echo ======`. A colon after a
  variable is a modifier: write `${t}:`. A glob that matches nothing is an
  error, not a word: quote it (`--include='*.md'`). A word of the form
  `${h:+-H "$h"}` is one argument: pass a flag and its value as two words. A
  function named as an alias is a parse error: a runner goes in a file, run
  with `bash`. (`tests/AGENTS.md`, "Make sure the old code is what ran".)
- **env.6** **7880's copy of the extension is its own**: a git clone with
  files copied over it, not a link to this working tree. A change reaches it
  by copying there every tracked file that differs from the staged tree
  (`git checkout-index -a --prefix=` into `tests/work/`, compared with line
  endings ignored), not only the change's own files - its copy can be
  versions behind, and the change's files alone mix versions - then a
  restart (`POST /model-manager/restart`); when its port does not listen, a live check waits
  for the owner to start it. After a restart, wait for the port's PID to
  change, then for `/model-manager/asset-version` to answer - a 404 until the
  extension's routes are added. An extension that fails to load cannot restart
  itself; Forge's Extensions -> Apply and restart UI can. Debug code goes in
  from a file, parsed before the restart. Started from its `webui-user.bat`,
  it shares the original Forge's model folders: before a live check's sync,
  ui-options' `path_roots` must list only 7880's own folder: a sync from the
  dialog walks every folder it was given and identifies any file never asked
  about, whatever its scope (`sync_metadata`), writing `.civitai.info` beside
  the other WebUI's files. Nor does `path_roots` limit the metadata sync: it
  takes every row of 7880's database whose file exists (`sync_metadata`), and
  380 of its 393 rows name the original Forge's files, so a metadata sync
  there, over everything or a search, rewrites their `.civitai.info`. A live
  check's metadata sync uses a search whose rows are read first to be its own
  files alone; the ask names any other row the search catches. No route counts what a sync will read: its log says
  it as it starts. A sync there also forgets every library row whose file is
  gone, and stores the identified files' galleries: a live check's ask
  names both writes.
- **env.7** **The extension's Restart keeps the arguments the WebUI started
  with**: Neo's restart writes `tmp/restart` and exits (`modules/restart.py`),
  and `webui.bat` launches again from its own `:launch`, without reading
  `webui-user.bat`. A change to the arguments needs a real stop and start, and
  `path_roots` read after it.
- **env.8** **`git stash push -- <paths>` records the whole index, not only
  those paths.** Set files aside with `cp` into `tests/work/`, as "only for
  me" changes are.
- **env.9** WSL's git reads a Windows checkout's line endings as changes: 7880's clone
  showed 318 files modified, and 0 with `-c core.autocrlf=true` or Windows'
  `git.exe`. Ask the latter before calling a clone dirty.
- **env.10** `gh` is Windows' `gh.exe`, and cannot tell the repository from `origin`,
  which goes through an SSH host alias: pass `--repo
  therestlesscat/sd-webui-forge-model-manager`.
- **env.11** **Neo's `webui.bat` calls `webui.settings.bat` first, when there is one**,
  and 7870's arguments are there: `webui-user.bat`'s are overridden, and were
  once read as the real ones. What a running WebUI was given: ui-options'
  `path_roots`.
- **env.12** **A start file's `COMMANDLINE_ARGS` is split as a shell splits
  it** (`shlex.split`, Neo's `modules/paths_internal.py`), so a backslash
  escapes the next character: double every backslash, as `webui-user.bat` does
  (`X:\\`).
- **env.13** **A WebUI that dies without a traceback: read Windows' event
  log** - System's Resource-Exhaustion-Detector (id 2004) and Application's
  crash (id 1000); neither reaches the console.
- **env.14** **A script named after a standard module shadows it** for every
  script in its folder: name a probe after what it does.
- **env.15** **OpenCV cannot open a non-ASCII path on Windows**: the original
  Forge's ControlNet reads Batch Upload pictures with `cv2.imread`, so a live
  check through ControlNet uses ASCII file names.
- **env.16** **The WebUIs' databases are read with Windows' Python.** WSL has no
  `sqlite3` command ("command not found"), and WSL Python's `sqlite3`
  answered "disk I/O error" on 7880's database, `mode=ro`; Neo's venv Python
  opened it read-only at once (#396).
- **env.17** Running the tests: `tests/AGENTS.md`, "The environment". Running Neo's
  detector outside the WebUI: `model_manager/AGENTS.md`, "The environment".
- **env.18** **A live check that needs a library of its own starts 7880 with
  `--model-ref <folder>`**, Neo's base path for every kind of model
  (`modules/paths_internal.py`), which the extension reads as the models
  path: every kind's default folder moves there at once. `--ckpt-dirs` and
  the like only add folders, and the library still walks each kind's
  default folder (`model_dirs._named_dirs`), where 7880 keeps a ControlNet,
  an upscaler and ADetailer models. What Neo or ADetailer fetches into an
  empty folder at the start lands in that folder too. The start file
  changes to the WebUI's folder first: `webui.bat` runs `launch.py` from
  there.
- **env.19** **On 7880, Delete reaches other WebUIs' files.** Its usual
  start file (`webui-user.bat`) loads 7870's `models\Lora` and the original
  Forge's LoRA folder, so its database holds rows for files there, and a
  version's or a model's Delete removes every file the library holds for it,
  whatever its folder (#482). A live check's cleanup there removes its own
  files by path, never with Delete; a download for a check is picked by
  version, after reading every file row of that version in 7880's database
  and in the live one (`mode=ro`), not by one file id.

## Branches

- **branch.1** **`main`** is the default branch: what "Install from URL" clones, where a
  commit's "Fixes #N" closes the issue, and whose `version.json` installs of
  `main` read for a new version.
- **branch.2** **`dev`** is where the work is committed, and what every install from
  before `main` existed follows - Forge updates a copy from its own branch
  (`origin/<branch>`), so they stay on `dev`.
- **branch.3** **`rc`** is for trying a release before it goes out; it is
  pushed first. GitHub acts on "Fixes #N" only on `main`, so a push to `rc`
  labels each open issue a commit there fixes `fixed-in-rc`, with a comment
  naming the commit (`.github/workflows/fixed-in-rc.yml`): an open issue with
  the label is done and waiting for a release, and closes when it reaches
  `main`. "Refs #N" names an issue without either. Each issue needs its own
  word - `Fixes #84, fixes #85` - and a fix for two issues names both.
- **branch.4** **Whenever `main` is updated, `dev` is updated at the same
  time, to the same commit** - one push, never one without the other, and
  every tag with it: `git push origin dev dev:main --tags`.
- **branch.5** **"Push to dev/main" means everything: both branches and every
  tag.** The tags are lightweight, so `--follow-tags` leaves them behind.
- **branch.6** **The history was rewritten on 2026-10-08**, without its
  attribution lines, and every hash changed: hashes from before - the
  `fixed-in-rc` comments, older notes - name the old history, kept in the
  private `sd-webui-forge-model-manager-old`.

## Testing

Test what a change needs, not everything.

- **test.1** **`python` below is the WebUI's venv Python** - Neo's
  `venv\Scripts\python.exe` - never WSL's `python3`, which has no FastAPI;
  under it `--all` fails `api_common_test` ("No module named 'fastapi'"). From
  WSL here, a bare `python` is pyenv-win's shim, which does not start.
  `tests/AGENTS.md`, "The environment", says why.
- **test.2** **While working:** `python tests/run.py --changed` runs only the suites the
  uncommitted changes need, chosen from a record of which files each suite
  uses, and says why it chose each. Add words to narrow it further
  (`python tests/run.py --changed chips`), or name suites alone.
- **test.3** **Before a commit:** `python tests/run.py --all` - everything, which also
  records afresh which files each suite uses. Run it in its own call, and
  read its last line before committing.
- **test.4** A hook in this project's Claude Code settings (`.claude/`, local and
  git-ignored) refuses the runner with no `--changed`, `--all` or suite name
  after it - `--online` or `--tools` alone included - so a full run is always
  one asked for with `--all`.
- **test.5** What runs as a check, and where a tool run by hand lives: `tests/AGENTS.md`,
  "Testing".

`--all` runs every suite, twenty at a time and the slowest first, in about
40 s; `tests/README.md` says why no wider, what each suite covers, how the
choice is made, and how to write one.

- **test.6** **A test run takes a minute at most; one that needs longer is
  asked for first.** That is the owner's rule. Start every run under a time
  limit (`timeout 60`), and if it would need more, ask before running it.
  After a run that was stopped, look for what it left running and stop only
  that. A break runner counts as a run, and so does a run of the old code:
  each wait a fix answers runs to its end there, and a suite can pass the
  minute - asked for first, as any run. A break runner's length is estimated
  before it starts - its breaks times the suites' times; past a minute it
  runs one break per call, or is asked for with the estimate.
