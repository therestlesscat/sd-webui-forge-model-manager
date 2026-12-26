# Where the root AGENTS.md's rules come from

Each entry is under the number of the rule line it backs in the root
`AGENTS.md`, or in the folder's `AGENTS.md` a rule moved into with its
number (2026-12-13). Entries made by 2026-11-26 are that file's bullets as they
stood, word for word but for a reference renamed since; later ones are the
case a new rule line was learned from. "This file" in one of the first is
that file, and a section named in quotes with no file is one of its
sections, as it stood then. Until 2026-12-09 this file also held the root `WORKFLOW.md`'s
backgrounds; the loop's backgrounds are now in
`.assent/core/WORKFLOW-BACKGROUND.md` and
`.assent/WORKFLOW-BACKGROUND.md`. Nothing loads this file: a
rule's number leads here. It is long: find an entry by its label, then read
from there.

## How to work here

### Asking, and changing

**ask.3**

- **User data is deleted only where the user decides.** A fix of rows an
  earlier version wrote wrong never runs as a migration or a startup tidy:
  #241's plan removed 13 early copies (104 image rows) in a migration to
  v47, and the owner: "deleting rows as migration without user intervention
  is never a good idea even if it is the most optimal path. user data
  deletion must be done through an interface which user gets to decide what
  to do with data." It became a review window the user opens, removing only
  what is ticked. A guard against bad rows marks, never deletes: "generation
  is not just set of images, its set of metadata" (#366, 2026-10-29).

**ask.6**

- **Stop guessing after the second try.** Ask for a screenshot, a console
  line, a number. Every long detour in this repository ended with one
  observation that reasoning had not produced.

**ask.9**

- **"dev" on its own is GitHub's `dev`.** Asked for a copy of it, `main` was
  made from the local `dev`, which held commits not yet pushed, and had to be
  put back.

### Getting it right

**right.1**

- **A log line is not a version.** "4534 of 4496" was read as 7870 still
  running the code before a fix; the new code printed it too - a second
  bug - and the owner had restarted (#229). Before saying what code a WebUI
  runs, check that the new code cannot print what it shows. Nor is memory a
  version: the rc test plan said 7870's Python was last restarted at 0.76.4,
  and its listening process had started at 12:06:58, after 0.76.14 - no
  restart needed. Read it: PowerShell's `Get-NetTCPConnection -LocalPort
  <port> -State Listen` and that process's `StartTime`, against the commits'
  times.

**right.2**

- **Never guess at an import or a function name.** Read the module. A name
  that looks obvious is how `get_max_nsfw_level` returned `UNKNOWN` without
  importing it. The console's trace helper was first named `failed` - the
  name `api/common.py` already exports, 41 uses - and inside `common.py` its
  own call recursed; it is `say_failure` (#143). Nor in an issue's text:
  #274 first named `scope.timeout` for the scope's timer, which does not
  exist; it is `scope.later`. Nor "decided" for "built": #302 says the 3%
  size rule "is built here", meaning in #302; the 2026-10-19 plan read it as
  in Send and planned a proving check on it, and 5 images came out with the
  data's size. Nor a CSS class: #217's Search modifier was
  first `filter-group-half`, already the Tag group's (`max-width: 50%`), and
  Search stopped at half the row until a headless probe measured it. Grep
  `style.css` and the markup for a new class first. Nor what a column
  means, from its name: #262's plan read `files.civitai_lookup_failed_at` on
  a linked file as "its model is deleted". It is set on any failed lookup by
  hash, and before 0.48.3 Scan Disk linked files from their sidecars alone:
  3 of the 13 models linked to such files exist on Civitai. Read every
  writer and its history (`git log -S`) first, and grep the AGENTS.md files
  for the pattern: #434 said the level's `INDEXED BY` had "no reason written
  beside it", read from `git log -S`; the reason was
  `model_manager/db/AGENTS.md`'s covering-index bullet (#231), followed
  where it did not apply.

**right.3**

- **Verify before asserting, especially about your own effects.** "I only work
  on copies" was said in this repository while a test was overwriting 747 real
  sidecars and applying migrations to the live database. If you have not
  checked, say you have not checked. Proving a change has lessons of its own
  ("Proving a change"). So is what a turn's own calls did: in the #41 round,
  12 replies said a step was still to come that a call earlier in the same
  turn had done - the test browser closed, a memory note written, the change
  staged, the issue opened. Write what a turn did from its results, read
  before the summary. So is code a plan leans on for a case it never ran:
  #34 chose keeping the press's inputs because Load to UI "already" set
  canvases back, never tried for img2img; a side agent flagged it, and a
  check on 7880 saw it work - and found Load to UI showing img2img's plain
  mode while the mode Forge reads said Inpaint. So is what a route takes,
  against what reaches the outside: #341's survey said the Civitai Browser
  could already search several types, read from its route's comma split; the
  client joined them with commas, which Civitai refuses (a `ZodError`), and
  answers two base models with no model at all. A request to Civitai settled
  it. So is what a reporter wrote: #364 said opening "that screen triggers a
  count of all images and that takes 15 minutes or more" and "I haven't
  tried syncing images". It was relayed as their Sync images being unusable
  and kept closed, until the owner asked "where does user said they had to
  wait 15mins?" (2026-10-29). Quote it. So is what a plan says another
  system does: #428's plan said removing the lock file left two WebUIs on
  Linux unaffected, read from the docs, never run. A build reviewer ran it
  under WSL's Python (3.12.3, SQLite 3.45.1): Linux removes a file another
  process holds open, the waiting WebUI's lock then answered `disk I/O
  error`, and it stopped, 3 runs of 3. WSL's Python stands in for Linux; a
  probe there costs a minute.

**right.4**

- **A number a reporter is asked to compare is checked against the page's
  own.** #340's reply set the grid's total, every filter cleared, beside a
  query of the Lora folder's cards. The grid counts every type (1,703
  against 991 on one library), so a shortfall could never show. A side agent
  caught it after posting. With Type set to the six LoRA kinds, the grid and
  a query by each file's own type agree (986 against 986), and a follow-up
  corrected it (2026-11-02).

### The live data, and the WebUI running

**live.2**

- **`mode=ro` writes beside the file.** On a database in WAL mode it makes
  `-shm` and an empty `-wal` beside it where they are missing: reading the
  test WebUI's backups so for #391 touched six `-shm` files and made three
  `-wal`, deleted after. A file that must stay as it is - a backup, a closed
  copy - is read with `immutable=1` (journal mode read as delete, nothing
  written), or copied first. The live database, which the WebUI holds open
  with its own `-wal`, is still read with `mode=ro`: `immutable=1` would skip
  what the WAL holds.

**live.3**

- **`config.json` holds the Civitai API key.** Read it by key, never its
  first lines: a `head` of it printed the key into a session (#441).
- A filter for the settings whose names held "mode" matched every
  `model_manager_*` key, the API key's among them, and printed it into a
  session, where it was masked afterwards (#505's investigation, 2026-12-22).

**live.4**

- **The owner restarts the WebUI on the working tree, mid-task.** Neo loads
  this folder, and the database is the live one, shared: a migration not yet
  committed runs on it at the next restart (v32 did, three times, in #133).
  Say so before a schema change; once it has run, a further change to that
  migration reaches the live database only from its backup - delete the
  `-wal` and `-shm` beside it first, or the old log is replayed into the
  restored file. Before saying a restore is needed, read the live schema
  (`mode=ro`): one was asked for after the owner had already done it.

**live.6**

- **This library is one of many.** The repository is public and has users.
  A count from the live database says how this library is, not how much a
  bug matters: #131 was ranked down for touching 0 of 1,196 sidecars here,
  and is a bug in every library where another tool wrote stubs. Weigh a bug
  by what it does where the case exists, and fix what it has already written
  into those databases, not only what it would write next - a user does not
  read the issue, or know to Force sync. So is this machine one of many: on
  its NVMe and 32 cores 8 hash threads ran 3.58 GB/s against 2.02 at 4, but a
  hard disk or a network drive gets slower with more, and the default stayed
  4. A fallback this library never needs is reordered, not removed: BLAKE3
  and CRC32 lookups stayed, last.

**live.7**

- **Leave nothing running.** Kill any server, watcher or background job you
  start, in the turn you use it. Two test servers were once left running for
  twenty-three hours.

**live.8**

- **Ask before every Playwright test.** No exceptions - a read-only one,
  and the side-by-side checks under "Proving a change", included - unless
  the owner asked for that test first, and a yes covers only the test it
  answered. 0.55.2's live check ran on 7870 unasked (2026-10-09).

## The WebUI's rules, which are not obvious

**webui.3**

- **Settings -> Reload UI runs the scripts again in the same process**, with
  the extension already imported, after clearing every callback; Extensions
  -> Apply and restart UI is a new process. So every callback is registered
  by the script (`scripts/model_manager_ui.py` registers the API's
  `app_started` itself), never at import - and nothing deletes the extension's
  modules to "reload" them: that once left two copies running, the recording
  script and the settings on one, the API on the other. Edited Python needs a
  real restart; the scripts and the stylesheet, a Reload UI. A Reload UI
  keeps the package imported, so a script that imports a name added since the
  start fails: 0.50.8 added `queue_enabled` to `scheduler/__init__.py` at
  15:42, and 7870, started at 15:23 and reloaded, failed with an ImportError
  in `model_manager_ui.py`. A real restart cleared it. Its button interrupts
  a running generation first: `request_restart` calls
  `shared.state.interrupt()` (Neo's `modules/shared_state.py`).
- 0.106.3 moved part of the Sync dialog in `tab_model_manager.py`, and the
  owner was told that a Reload UI would show it. It would have kept the old
  markup: the notice's element would not have been there (2026-12-16).

## Two WebUIs: everything has to work in both

**two.1**

- **Python 3.10 in the original Forge.** Nothing newer than 3.10 syntax or
  library. Check with that install's `system\python\python.exe`, compiling
  every file - each file's source with `compile(open(p).read(), p, 'exec')`:
  `py_compile` with `cfile='NUL'` raised on all 16 files of #34, the fault
  the command's, not the code's.
- **`fromisoformat`** (#463, 2026-12-01): `…T10:00:00Z`, `…+0200`,
  `….12+00:00` and `….1234567+00:00` each raised `ValueError` under 3.10.6
  and were read under 3.13.15 (a probe under both installs' Python): a
  version undated in one WebUI would sort apart in the other. The first fix
  handled only `Z` and long fractions; a build review found the `+0000` and
  short-fraction cases.

**two.2**

- **`julianday` and the parser** (#463, 2026-12-01): the Newer Version
  filter's date rule, first written as one expression of nested CASE and
  substr, raised `OperationalError: parser stack overflow` under 3.37.2 and
  passed under 3.50.4; rewritten as nested subqueries, it passed both. Its
  build review then found that a list of `…:01.000Z` and `…:01.001Z`, the
  first held, read the second as not newer under 3.37.2 alone. A probe of
  16,000 timestamps (seconds 0 to 15, every millisecond) read 327 off under
  3.37.2 and 0 under 3.50.4.

**two.4**

- **Python's limit on long integers.** Neo's 3.13 refuses to turn more than
  4,300 digits into an int; the original Forge's 3.10.6 predates the limit.
  A JSON number of 5,001 digits raised `ValueError` in Neo and parsed in the
  original Forge, so one file read two ways (#408). Text from a file is
  parsed with `parse_int` left unconverted where the number is not wanted.

**two.5**

- **Python's limit on nesting.** JSON nested 1,000 deep raises
  `RecursionError` in the original Forge's 3.10.6 and loads in Neo's
  3.13.15 (1,500 too; 3,000 fails in both, measured 2026-11-19): a record
  Neo stored that deep fails its reader there. #232's Fill passes such a
  record over (`fill_stored`); the restamp's `json.loads` does not.

**two.7**

**They can share one database** (Settings -> Model Manager -> database
path), and do here: Neo's setting points at the file in the original Forge's
copy of the extension. The two copies of the extension must then be at the
same version. An older copy does not migrate a newer database - it ran its
old queries and writes against the newer schema, without the fixes since. From
v32 a copy refuses a database newer than it knows (`_init_db`), and v32
dropped `model_versions` and renamed `civitai_models` to `models`, so a copy
from before it fails rather than writes the old shape. v33 is a fence too: a
copy that still has Scan Disk refuses the database. Update both before
starting either. Since 0.82.3 the first to migrate holds
`models.db.migrating` beside the database for the whole migration; the
other waits on it, up to an hour, then reads the version again and runs
only what is left (#428).

**two.8**

To see the original Forge's behaviour without starting it, run the code under
its Python with its packages on `sys.path` (`webui`,
`webui\repositories\huggingface_guess`, `webui\packages_3rdparty`): that is
how the detector break was reproduced, and the fix shown to work on real SDXL,
Flux and SD 1.5 files. Import nothing that reaches its `modules`:
`forge_host.available()`, with its `webui` on `sys.path`, imports its
`modules.shared`, CUDA and all. Check which files exist instead.

## One stylesheet, one definition

**css.1**

They drifted, and the drift was expensive. The Civitai Browser carried a
parallel filter bar scoped to `.cb-filters` — the row, the group, the label,
the bordered box, the control box — at the same specificity as the shared
rules and later in the file, so every one of them won. Fixing the shared rule
changed nothing in that tab, twice in a row, and the cause was invisible from
the rule being edited.

- **A component is defined once.** If both tabs draw it, one rule names both
  classes: `.mm-btn, .cb-btn { ... }`. Do not scope a copy to a tab.

**css.4**

- **State what decides a box; never let it be derived.** A `<select>`, an
  `<input>` and a `<div>` compute three different heights from the same
  padding, and Gradio's preflight resets `margin`, `background` and `padding`
  on every button inside a `gr.HTML` block, and its font, at a specificity
  one class cannot beat: one class's `padding: 0 12px 0 10px` computed 0 px a
  side, and its 13 px at 600 came out 14 px at 400 (#443's probe). Each
  needs `!important`.

### Light and dark, every style

**theme.1**

**Every style covers light mode and dark mode. No exceptions.** A colour, a
background, a border, a shade, a shadow: each is decided for both, and seen
in both before it is done. Until 0.45.7 the tabs were drawn for dark mode
alone, and light mode had black text boxes, grey cards, dark dropdowns, and
ticked checkboxes that looked empty.

**theme.6**

#495's plan gave Hires fix `#2e7d32` and the VAE chip `#1565c0`, both over
4.5:1 on the panel's white; on a hovered card they read 4.49 and 4.47 to 1
(its build review's probe), and became `#1b5e20` and `#0d47a1`
(2026-12-13).

**theme.7**

- **Gradio colours every element in an HTML block** -
  `.gradio-container-4-40-0 .prose * { color: var(--body-text-color) }` -
  at a weight one class cannot beat. A colour of ours is set with
  `!important`, and so is every state rule that sets a colour on the same
  element, so their order among themselves holds. Without it, a white date
  on a dark badge was black in light mode, and a blue type badge showed the
  theme's text colour in both. It reaches an icon's `<path>` too:
  `stroke="currentColor"` reads the path's own colour, which that rule sets,
  so the settings gear drew in the theme's full text colour (`rgb(31, 41,
  55)` light, `rgb(243, 244, 246)` dark) until 0.85.0, and its hover
  changed no colour. An icon takes the button's
  colour with `svg, svg * { color: inherit !important }` (#443).

**theme.9**

- **It resets a `<button>`'s font, and not a link's.** A link dressed as a
  button did not look like the buttons beside it, and two CSS fixes did not
  make it: a button that opens a page is a `<button data-open-url>`
  (`core.mjs`), not an `<a>`. Five were links until #144: the two inside a
  tab drew 12.6 px text at weight 500 beside buttons at 14 px and 400, and
  the three in dialogs matched - outside Gradio's container, its reset does
  not reach. `link_buttons_test.py` fails on any `<a>` with `mm-btn` or
  `cb-btn`. A button opens on a click alone: no middle click, no "Copy link".

**theme.10**

- **It gives an input a bottom margin**
  (`.gradio-container-4-40-0 .prose input`, 4px), which only a last child
  escapes (`.prose :last-child`): Show hidden's box, its count in a `<span>`
  after it, sat 2px above Select's on 7870. A switch's box says `margin: 0`
  (`.queue-select-switch > input[type="checkbox"]`).
- In the prototype of 0.106.3, the notice under More options touched the
  border of the buttons' row, its own 16px margin dropped. `.mm-sync-every`
  has 12px of padding instead (2026-12-16).
- The page strip's last number sat 2px under the others, in the Model Manager
  and the Civitai Browser, until 0.113.5 (#275).

**theme.11**

- **It sizes a text input itself** (`.gradio-container-4-40-0 [type="text"]`):
  16px text, 8px 12px padding, a white box - Sync images' path box stood
  42px tall beside a 28px Add on 7880, its one class beaten. Its type and
  element name under a parent class win
  (`.gen-sync-add > input.mm-settings-input[type="text"]`). A `<select>`
  inside a tab loses the same way (#243).

**theme.12**

**Seen in both modes, in a real browser, before it is done.** linkedom has
no layout and no cascade worth the name: headless Edge (`tests/README.md`,
"Probes") on a page that loads what the WebUI
loads - Gradio's `assets/index-*.css`, **the running theme** (Windows'
`curl.exe http://127.0.0.1:<port>/theme.css`), the WebUI's `style.css` and
**every extension's**, in the page's order (the page's own `<link>`s list
them) - with one copy of the markup in light mode and one under `.dark`.
Measure what the change is about with `getComputedStyle`, against the
stylesheet before it (`git show HEAD:style.css`): what should not move, in
either mode, must come out the same. A probe without the theme or the other
extensions' styles measured buttons the same that were not. And measure a new
control against the same control elsewhere in the window: #287's probe found
every existing element unchanged, and missed that its own buttons were 10.2
px beside the window's 13.6 - `mm-btn-small` is 0.85em, and the new block
set 12px on itself rather than on its text. The owner saw it. And measure
what it does to the box it sits in: #218's New version badge measured the
type badge's size in both modes and both tabs, while on a card of fixed
height it pushed the badge row to a second line, 39 px against 18, and cut
the stats off on most cards that had it. The owner's screenshot found it.
And a probe of a row's fit gives the row the width the live tab does: #377's
toolbar probe measured one line at 1280 px on a 1,236 px toolbar, while Neo's
tab gives it 1,170, and live it was two (59 px against 48).
And a probe of a window's fit keeps the window's own placement, at a short
window's height: #378's laid the Resources dialog out as plain markup
(`position: static`), which skips its 80% cap, and measured it "taller by
the block alone"; live at 720 px the dialog's foot held 575 px of 576, and
the tick sat off the window. Headless Edge's `--window-size=1280,720` gives a
628 px page; a 720 px page needs `1280,812`. And "unchanged where it fit" is
measured at more than one height: the fix that let the foot scroll was told
as changing nothing on a tall window, and at a 908 px page the resource list
above it went from 60 to 155 px, the foot scrolling 95.
And a change inside Forge's own markup is measured on the running test WebUI,
not on copied markup: #400's Queue for N checkpoints passed every suite and a
review, and live on 7880 stood below Queue (y 228 against 140 after the fix) -
it is made after Queue in Forge's flex box, and only Generate was hidden.
`order: -1` fixed it (0.76.2). And a control that switches a layout while it
is open is measured switching, both ways, not each state on its own: 0.76.5
kept two lines of room under the Resources dialog's list while its rows were
tick boxes, measured with the dialog opened in each mode; 0.76.7's Select
several then switched them in an open dialog, each tick added 44 px to the
foot (494 against 450), the dialog grew and shrank, and on a window it had
just fitted the foot took a scrollbar. The owner saw it; 0.76.13 moved the
note into the usual settings block. And a probe of a list's room gives the list
more rows than the room holds: #405's probe captured the Resources dialog with
6 checkpoints, which always fit, and passed a build whose rows grew to their
content - live, a tab of 17 drew them in full, the whole foot scrolled, and the
settings block kept a scrollbar of its own. The owner's screenshot found it.
With 46 checkpoints the probe showed it on that build: rows 2,024 px tall, the
foot scrolling 1,616 to 2,156 px.
And alignment is measured where the text ends, not where its box does: a
grid cell stretches across its column, so #415's base model, left-aligned
in a column a longer value had widened, ended at the row's edge by its box
(8 px) while its text ended 49 to 68 px short. The probe read "aligned";
the owner's screenshot found it. A Range over the text
(`document.createRange().selectNodeContents(el)`) measures what is seen.

On #451 (2026-11-26) the first probe drew in a font the WebUI does not use;
the live check then read "Arial, Helvetica, sans-serif" at 13.6 px. A probe
whose body was set to 13.6 px made the 9em cell 122 px, not 144. Counted
over the whole cell, "Failed" with its Download button gave 3 lines and
"Retry" 2; per element, each was 1, and a changelog draft was nearly
written from the 3.

On #461 (2026-12-01) the probe read the selected card's new solid 2px ring
in the Civitai Browser grid, the Model Manager and the settings window's
card preview, in both modes. The build review read from the CSS that the
preview row (`overflow: hidden`, no padding) cut it, and a screenshot
showed the ring on the card's right side only. The row now clips with a
2px margin (`overflow-clip-margin`).

#481's 0.98.5 (2026-12-08): its message said Apply alone made Civitai
mode's toolbar take a second row at 900 px. The page measured was built
from the follow-up's mock-up, which already held 0.98.6's save icon; on
0.98.5's own markup the toolbar was one row (44 px), and Apply with the
icon took two (88 px). The local commit's message was reworded before it
was pushed.

On #486 (2026-12-11) the plan decided the toolbar menus' lists keep their
width while their buttons grow, and its probe measured the rows, the
toolbar's height and the buttons, not the lists. A list is absolute in its
button's anchor and sized against it: the build review's probe read the
Civitai Images Order list 200 px wide before and 300 px after at a 2000 px
tab, 277 px tall before and 258 after. One `max-width` rule put it back;
measured at six tab widths from 700 to 2400 px, both tabs' lists matched
the previous stylesheet.

## Conventions

**conv.2**

- Tests assert what the code does, never what someone's library happens to
  contain. Four suites had to be fixed for exactly this.

**conv.3**

- **A stop needs a way back.** A dialog that blocks an action offers that
  action again once its cause is fixed: the Resources dialog's Send works once
  the server says the checkpoint is there (0.47.3).

**conv.4**

- **The prompt is the user's.** The extension changes it only where the
  person pressed for that; any other change sits behind a switch, named for
  what it does to the prompt. #205's first name, "Rename LoRA tags to your
  files", drew "this is about changing their prompt. So, it should be clear
  on name", and became "Update LoRA tags in the prompt to your file names".
  **A substitute is shown, and named, before the press:** the Resources
  dialog fetched a model's newest version in a deleted version's place and
  said so only after - "these should not be shown same way" (#372).

**conv.5**

- **A window opening reads no disk and scans nothing whole.** Sync images
  walked every result folder and asked each image's size before it showed a
  count or let Start be pressed: 78,611 images on a hard disk took 346.6 s
  cold and 1.3 s warm, and a user reported 15 minutes or more (#365). Moving
  those figures into a scan of the whole database was sent back too: "it
  seems like this also awfully close to that" (2026-10-29). A figure that only
  previews a job is dropped, and the job says it as it finds it. #368 and #369
  are the same kind.

**conv.6**

- **Text that tells the user what another part does is read against that
  part's code.** The restart popup said downloads "pause, and resume after";
  `restore()` brought them back paused, and forgot one never started (#187).
  A side agent's review found it after the commit, and two patches (0.51.7,
  0.51.8) followed - the first one's wording unclear in turn. So is a
  setting's own text, in both places that draw it: a setting with `switch`
  is an on/off box in the settings window and a dropdown of its choices on
  Forge's Settings page. #346's agreed description of Read tiles in one pass
  told the user to choose "Per tile", which the window never shows; found
  while building, it became on/off before the commit.

**conv.7**

- **What the user reads is whole sentences, each with a start, an end and a
  meaning.** #320's settings were written as notes - "On: ... Off: ...",
  "Empty: a folder named ...", "0: as many as the machine has processors",
  one opening "Its full path." - and the owner asked for text "human
  readable, not machine": 48 of 62 descriptions and 17 names were rewritten
  (#346, 0.68.8). A rule worth stating comes with an example: "Spaces and
  characters a folder name cannot hold become underscores" drew "what does
  this mean"; it became the base model SDXL 1.0 becoming the folder
  SDXL_1.0.

**conv.8**

- **A notice says what happened, whole, and never points at another.**
  #404's fix proposed a first notice ending "as the next notice says"; the
  owner: "one notice cant say to user that check other notice for some
  info. notices are atomic information, it can tell things happening in
  webui/extension, but it cant tell what other notice said, will say or
  expected to say." The first notice now names the files selected, or says
  none are (2026-11-15).

**conv.9**

- **What a job counts as it runs is what its end counts.** #108's search
  counted Civitai's prompts as it ran and generations at its end, "8,365 of
  13,103 older generations"; the owner: "both should be same". It counts
  images throughout now. Its button said Find and also wrote what it found.
  And 93,092 images searched beside 105,969 in the tab read as a fault until
  the window said that the other 12,877 have no prompt (2026-12-25).

## Versions

**ver.1**

- **A minor version**: a feature that means something on its own, even inside
  an existing tab - the settings window, the trained NSFW model. Bump MINOR,
  PATCH to 0. A change to what a core action does - Send, Sync, a download -
  is one too: #134's Send change was retagged from 0.46.1 to 0.47.0. Unsure,
  propose a minor and say why.

**ver.3**

- **A bug fix is always a version**, whether a user can see it or not: a
  patch by default, a minor when the owner calls it one, and a changelog
  line saying what was wrong. #141 - a flag nothing reads, written wrong -
  was proposed with no bump, as nothing visible changed (2026-10-07).

**ver.5**

- **A change of several commits**: the first and the last carry a version;
  one between may. The owner: "there can be versions in between if those have
  functional content" (2026-11-24). A commit between that only moves code
  carries none; the first carries one even when it only moves code (#357).
  #433's plan said "those between none", from a note that had paraphrased
  "doesnt have to be": "i didnt say such thing ever". Quote the owner's
  words, not a note of them. A change that is a minor starts at 0.x.0 with
  its first commit, then 0.x.1, 0.x.2: decide minor or patch for the whole
  change before numbering any. #441's plan gave 0.83.2, 0.83.3 and 0.84.0;
  commit 1 was remade as 0.84.0: "you missed the rule where new minior
  version commit sets start with 0.x.0 and then go from there" (2026-11-24).

**ver.7**

- **A merge commit carries no version.** #469's merge (4fa804b) first had
  0.92.6 staged in it at build 886, and `version_test` failed "the newest
  changelog entry's build is this commit, or the one being made": it allows
  HEAD's count, 881, or the next. The version went on its own commit after
  the merge, 57fb281 at build 887 (2026-12-04).

## Learned the hard way

### Proving a change

**prove.1**

- **Measure at the sizes the page asks.** #229's issue costed a page of 100
  cards; a page holds 5 to 50. "this seems to be the worst case scenario",
  the owner said - measured again, 20 cards took 0.3 to 0.4 s and 0.3 to 1 MB.

**prove.2**

- **"No case is slower" is measured on a small library too.** #434's plan
  said four words a scan beat the old search in every case, from one library
  of 406,763 texts averaging 627 characters. A fresh reviewer's made-up
  libraries were slower for a search of eight words whose first is found
  nowhere: 60,000 texts of 100 characters, 39 ms to 62, and of 627
  characters, 114 to 155 (2026-11-24).

**prove.3**

- **Drive the page's own control, not its endpoint.** A download started by
  a POST to `/model-manager/civitai/download` was never followed by the
  page: its poll starts from the page's own Download. So Forge's lists were
  not refreshed, and the first live check of #193 tested nothing. Nor the
  page's own function: #404's plan sent from the Resources dialog's All
  tab, and the first live run called `sendInfotext` and `sendGalleryImage`
  with the pick, as the dialog's Send does; a side agent flagged it after
  the report. Pressed through the dialog, the run also showed what the call
  had skipped - the All tab listing the unrecorded file ("Not read by a sync
  yet") and the pick reaching Send (2026-11-15).

**prove.4**

- **A live check uses a case only the new code handles.** #179's first
  LoRA check sent an image whose `<lora:>` tag named the gallery's own
  LoRA: its chip merged into the gallery's, which the old code drew too, so
  the check showed nothing new - "what was purpose of your last tests for
  lora?", the owner asked. Pick the image, the file, the setting the old
  code gets wrong, as a suite's check has to fail on the old code. And a
  live check that does not reproduce the failure shows the change runs, not
  that it fixes: #213's uncapped run loaded 763 images of 763. Say so in
  the commit, and ask for the observation that would settle it.

**prove.5**

- **A live check reads that what it tests ran, and ends with the query that
  found the bug.** #241's first "ADetailer on" press on 7880 had ADetailer
  ticked with its detector at "None", which runs nothing: its infotext had no
  ADetailer lines, and it was a control by accident. After the fix only the
  new rows were read, until the owner asked "did you verify that bug not
  happens in 7880"; the whole library's count of files held twice (0) came
  then. A fix of a race says in the console when it acted, and a run counts
  only with that line: #441's first live-check plan would have passed on the
  old code whenever the checkpoint came first, and set the preset's saved
  checkpoint "empty", where an empty name does not fail and null does. The
  plan's reviewer found both (2026-11-25).

**prove.6**

- **A fault behind another is seen with the first one fixed alone.** #396's
  renamed copies could reach a queued run's prompt only once the run stopped
  failing on `.name`: Generate's prompt set beside the copy's name showed the
  inputs, not the fault. A scratch `values.py` holding part 1 alone, put on
  7880 and never committed, showed it - prompts `my_photo_1` and `caf`
  against Generate's `my photo 1` and `café` - and the full fix then matched
  Generate. The owner asked for that run: "do we want to run repro after
  this fix?" (2026-11-18).

**prove.7**

- **An extension's error does not stop a run.** Forge's script runner
  catches it (`*** Error running process`, `modules/scripts.py`) and goes on
  without the extension: #396's queued ControlNet tasks 2 to 4 on 7860 each
  ended Completed with one image while ControlNet had failed in every one.
  The infotext still carried its ControlNet line, written from the unit's
  settings, and the images' colours told nothing. Only the console showed
  it, and 7860's console is the owner's window: ask for it.

**prove.8**

- **A file Civitai should not know has a byte changed inside AutoV1's
  window.** AutoV1 hashes the 64 KB at 1 MB (`hashing.py`), and Civitai is
  asked with it when the SHA-256 misses. #350's live check appended a byte
  to a copy of a LoRA, and the sync still found the original "via AUTOV1";
  a byte flipped at `0x100010`, in a file over 1.1 MB, made the copy
  unknown.

**prove.9**

- **Reproduce the slow case.** Fast's break of the 64-at-once cap did not
  show while Civitai had its copies ready: 3 in flight at most. Each Civitai
  answer held 2 s in the test browser (`page.route`) showed 214. A check of a
  load limit holds the answers. Runs that scroll the same images get copies
  the run before had made: a fixed hold outweighs that, and the count in
  flight is weighed before the times.

**prove.10**

- **An empty grid: read what it asked the server.** The Model Manager's
  grid draws nothing until Load Models, and its filters are kept in the
  browser. On 7880 a LoRA was missing because Type was saved as
  Checkpoint; it was blamed on the NSFW maximum "Unknown", which hides
  nothing - the server answered 391 models with it.

**prove.11**

- **Measure; do not estimate.** A restamp guessed at 10-20 s took 3-6. The grid
  was 1.3 s because one step ranked 100,651 images to pick 20 previews - found
  by timing each part of the query, not by reading it. And check what a timed
  call returned, not only how long it took.

**prove.12**

- **A disk cost is measured cold.** Warm, Windows holds the folder listings:
  Sync images' count over 78,611 images took 1.3 s warm and 346.6 s cold, the
  same walk (#365). Sysinternals RAMMap empties the cache without a restart,
  from an admin prompt: `-Ew`, `-Es`, `-Et`. A second run straight after shows
  whether the first was cold.

**prove.13**

- **A prototype times the whole answer.** #231's prototype timed the query
  that picks a part, 7 to 82 ms - the plan said the tiles came on top. They
  were most of it: a group's tile reads every image of the group for its
  previews, its shared checkpoint and its LoRAs, and the real requests took
  0.4 to 2.8 s at 76,000 images. `tools/measure_generations.py` found it
  before the commit.

**prove.14**

- **Synthetic data takes the real data's shape: read it first, read-only.**
  #231's made-up library had one distinct prompt per 13 images, the live one
  one per 3; with the real mix, search went from 43 ms to 164.
- **#438, 2026-12-01.** The plan, and the changelog line first written,
  said a tall video's still was cut at the bottom and a wide one left a
  band: read from a probe of two made-up stills, 720×1280 and 1280×720. On
  7880 the eight real video tiles went both ways - of the one-column tiles,
  three left a 21 px band and one was cut by 34 px; of the wider ones,
  three were cut by 28 to 35 px and one left a 6 px band - the still's own
  shape against the tile's box deciding. A side agent's note caught it; the
  changelog was reworded before the commit, the posted plan corrected in a
  second comment.

**prove.15**

- **A refactor is checked on real data, before and after.** Run every real
  sidecar (about 1,160 here) through the old code and the new, read-only, and
  compare every field: R13 found the enum it removed had been wrong for 25 of
  25 models; R18 found nothing changed. Then make one deliberate change and
  see the comparison catch it (a rating rounded differently: 395 differ) - a
  comparison that cannot fail proves nothing. A schema change the same way:
  HEAD's package beside the tree's, on an in-memory copy of the live tables,
  the migration's backup pointed at memory (a script kept locally, under the
  git-ignored `tests/work/r133/`). It found what every suite passed (see
  `model_manager/db/AGENTS.md`, "Saying nothing is not a value").

**prove.16**

- **A visual claim is measured, not eyeballed** - the owner's screenshot, pixel
  by pixel. "Cancel looks taller" measured 36 px against 36 px: the disabled
  Sync beside it, at opacity 0.6, read as the smaller.

**prove.17**

- **Old code and new, side by side on the live page, with nothing written.**
  Playwright's `page.route` serves a file of our own to the test browser
  alone - HEAD's from `git archive HEAD javascript`, or the working tree's
  past a stale copy - while the WebUI, its database and the owner's browser
  stay as they are; no Reload UI. With `page.addInitScript`, a probe runs
  before the page's scripts and watches what they cannot: #128's click
  reaching the document from a detached button, its markup drawn after
  `init()`. Run each side several times: a race shows in some loads only.
  A fresh test browser already gets the working tree's scripts: Gradio's
  file route reads the disk, and `asset-version` is their newest mtime. A
  route is needed for HEAD's files, and for what the server's Python - the
  old code until a restart - answers: 0.55.2's live check added its new
  setting to ui-options in the test browser alone. Near a destructive
  button, route its endpoint to abort as a net: each delete question was
  opened and cancelled, 100 tiles before and after. A glob nets more than
  the button: `**/model-manager/civitai/download**` also aborted the
  downloads panel's poll (`download/progress`), and each #217 live check
  logged two console errors, "Download poll error". Route the POST alone.

**prove.18**

- **Two pages side by side share one Forge and one browser.** In #302's
  paired checks the page left in the background took 3.2 s a Send against
  the other's 0.7: Chromium slows a background tab's timers. The page that
  sent first paid for the checkpoint and preset change, and the other found
  it done; it also fetched a Civitai original the other then found in the
  shared cache, and one start frame was read before it came. So each page is
  brought to the front before it sends, the first page alternates, times are
  compared only between sends in the same place, and a picture is waited for
  until it changes. Where the old code's clock stopped early - a replay that
  ran outside `sendSettled` - its times are not compared.

**prove.19**

- **A paired check sends from every place the code is reached from.**
  0.67.0's check 2 sent its 52 images from the Civitai Images tab alone,
  whose Send adds nothing of a gallery's own - an upscaler, a video's
  frames, img2img for an image-to-video model, a LoRA renamed; a side agent
  caught it after the commit, and check 1b over each extra and 45 sends from
  the Model Manager's galleries followed. Targets are picked as the tab shows
  them: 17 of check 2's first 80 were rated above PG, which the tabs hide by
  default, and a batch has no ⋯ menu.

**prove.20**

- **A live check runs in the WebUI the bug was seen in.** #404 was seen in
  the original Forge; its plan, its suites and both live runs used Neo's
  7880, so the header read it adds had never run under Python 3.10 or the
  original Forge's detector. A side agent noted it after the commit. A
  compile and a run of `picked_model` under that Python, then one dialog
  Send on 7860, showed it fixed there (2026-11-15).

**prove.21**

- **Scripted edits anchor on whole top-level lines.** A substring match put an
  import inside a function, twice (the match was an indented copy); a "cut
  to the next method" took a module's tail with the last method, and a cut
  from one `def` to the next takes the next one's decorator: restoring three
  methods from HEAD dropped `@contextmanager` from `scope_level`, 7 suites
  failed, and a comparison of method bodies by AST had passed - the decorator
  lies outside the body's lines (#259). After any
  scripted edit, parse every changed file and compare its function count.
  A rename by regex: grep for the old name afterwards, in every quoting - one
  that kept off a JSON key of the same name skipped `_upsert("civitai_versions")`,
  and 45 suites failed. A template's end is not its first backtick: a nested
  `${`...`}` ends there. #292's script, turning three windows' outer `<div>`
  into `<dialog>`, took the first backtick for the end and changed an inner
  `</div>` in 2 of 3; Resources drew only its header, until the suites caught it.
  A hand-formatted JSON file is edited as text, never loaded and dumped:
  adding two notes to `release_notes.json` through `json.dump` changed 199
  lines for 39. A substitution over a whole file changes every copy of its
  line: a `sed -i` meant for one new rule's fallback colour changed four
  other rules' too (#400, 6a), and only the commit's review saw it. Count a
  pattern's matches before replacing it, as the edit scripts here assert one.

**prove.22**

- **Compare a round of changes as a whole, after it.** Every refactor of the
  0.44 round passed its suites. Comparing the code before the round (57ae3c0)
  with after it (b529f30), with seven reviewers in parallel, found nine
  regressions none had caught - a ControlNet filed as a checkpoint, a
  resource's Download refused as "already downloading", a reloaded page
  running two copies of its shared modules (#118-#126).

**prove.23**

- **A finding is a claim until it is surveyed.** Of those nine, six were
  fixed; three were closed once read against the code and the library: a
  re-download that could not happen (#124), a click that now closes a dropdown
  as every other click did (#123), and a level that concerned no file of 1,196
  sidecars and was not hidden by the default filter (#125). Survey each - the
  code, a count from the real data - and put it to the owner with a
  recommendation. #128's cause, read from Gradio's Tabs bundle (the clicked
  button replaced before the click reaches the document), was set aside when
  a click on the tab ran the saved search (2026-10-04) - and was right: a
  probe on the live page saw the click reach the document from a detached
  button, 3 loads of 3 (2026-10-06). One success does not clear a race;
  measure it over several loads. #144 said five links dressed as buttons
  looked wrong; measured on 7870, two did - the ones inside Gradio's
  container. And measure again after the change: the owner asks for it, and
  the second run is what confirmed all five. A difference against data is
  checked against what this machine has: 21 of 25 "VAE not selected" named
  files this WebUI lacks, and a side agent caught it before the issue was
  filed. A copy of the code's rule, run over the library to count, is first
  checked against what the page showed: Send's sampler matching, copied to
  count 104,204 images, agreed on 276 of 279 Sends - the 3 it missed were
  Neo's own `Undefined` fix.

**prove.24**

- **A stress test compares the page with the source data, never with the
  code's own plan.** The Send test of 2026-10-18 checked Forge against
  Send's plan: 488 Sends passed, #303's Flux VAE on three Illustrious images
  among them, found only by reading the log. The test of 2026-10-19 read 14
  fields against the image's stored data, with Forge's own paste of the
  file's infotext as a second witness (156 of 200 originals carry one): 406
  tries, eight kinds of difference, #306-#313. A difference the code makes on
  purpose is listed too, to be judged - as an outcome of its own, "on
  purpose", counted toward the stop rule and never marked "same": marked
  "same", eight such kinds dropped out of the 2026-10-21 run's new-kind count
  until a side agent caught it. A check after the Resources dialog reads the
  file the dialog offered, not any checkpoint. And such a test cannot see data that
  contradicts itself: #303's images name both the Illustrious checkpoint and
  the Flux VAE.

**prove.25**

- **A sample drawn through a lookup cannot measure what the lookup
  misses.** #262's 100 random models entered only if a batch returned them,
  so a model every batch leaves out could never enter, and 99 of 100
  overstated it. A side agent caught it. Nor a sample picked by a failure:
  #205's "10 of 10" deleted versions whose files Civitai's lookup by hash
  never answers were the 10 files picked because that lookup had already
  failed, so it could not have come out otherwise. It reached the plan, an
  issue draft and an answer of the owner's before a side agent caught it.
  Looked for fairly, one library had no case: 0 of 1,517 linked files and 0
  of 400 cached hash answers named a deleted version.
- **#503's counts of two LoRA chips of one name** (2026-12-17). They were
  first counted over the images picked because they name an embedding: 146;
  over every stored image, 1,493. And 70 of 81 pairs were called "of another
  model" because their version was missing from the stored version lists, and
  nothing compares equal to a missing value; Civitai calls that version's file
  `SLD.safetensors`, so it never makes a pair. Both reached the owner, the
  second through the posted plan, which a second comment corrected.

**prove.26**

- **A live check says what it did not press.** #263's clicked the tab's
  button, not Send, which writes; the owner then hit a Send crash and asked
  "did you test this". It was old (#266), but the report had not said Send
  went untested.
  And a check of a refusal needs something refused: #407's on 7870
  ticked 366 checkpoints, none of which the press refuses, and compared
  settings and marks alone; a side agent caught it after the report. 7880
  lacks one checkpoint's files: the refusal showed there, and went away with
  that checkpoint ticked first. A refusal is tried in each order.

**prove.27**

- **Opening a model's gallery can write to the database.** Its page is
  fetched from Civitai and stored first when fewer than a page of images are
  stored and Civitai has more (`gallery_page`, `api/images.py`). A read-only
  live check opens a version with a page stored: #363's opened one with 784
  at a page of 100, and pressed no Load More.
- #479's follow-up (2026-12-17): the live check on 7880 opened a LoRA's
  gallery whose version a read-only query found with 30 images stored, taken
  for a page; that WebUI's page was 100, and the opening stored 100 more from
  Civitai (30 to 130), after the ask had said the check would write nothing
  there.

**prove.28**

- **So can opening a Resources dialog.** Its hash lookups ask Civitai
  through `/model-manager/resolve-hashes`, which keeps each answer in
  `resource_hashes`: #377's live run on 7870 opened six dialogs and wrote 4
  rows. A live check that must write nothing opens dialogs whose hashes are
  already answered, or says it wrote them.

**prove.29**

- **A generation recorded with its press is replayed, not pasted.** #328's
  plan sent, in the original Forge, a generation its Neo check had made, to
  see the paste read Neo's names; the generation had kept its press, so Send
  replayed it - ADetailer's tabs left as on screen (#297) - and the paste
  never ran. A live check of what Send pastes uses a Civitai image, or a
  generation Sync images added.

**prove.30**

- **A slowdown in a long session: the same action in a fresh tab first.**
  In 2026-10-18's Send test, sends that kept the preset went from 520 ms to
  about 880 ms over some 460 sends in one page. A freshly loaded tab took
  about 800 ms too, with the machine at 36% CPU from another VM, and later
  rounds came back to about 610 ms: the load, not the page.

**prove.32**

- **A live Send changes Forge's saved state:** the checkpoint, the UI preset,
  and the VAE / Text Encoder selection (`forge_additional_modules` and its
  per-preset copy), in `config.json`. #303's old-code run left the Flux VAE
  selected for SDXL; the reloaded page showed none while Forge held it, and
  only #3's notice said so. Read `config.json` before a live check, and put
  back what it leaves through Forge's own control, pressed as Send presses it.
  So does loading a fresh page (#322): Forge's saved preset went from `xl` to
  `krea`, the one the process started with, after 3 of the 5 runs that loaded
  fresh pages on 2026-10-20, and the page showed `krea`. Read `config.json`
  after a check that loads pages, too. And a fresh page opens on the preset
  the WebUI started with, the one Forge had saved at its start. An image of
  another preset makes Send switch first, and the switch draws that preset's
  saved list, so the fresh-page case is never met: #3's 0.84.6 check on
  7870, restarted on `flux`, met it 0 of 4 times with SDXL images. The test
  browser alone gets the page opening on the image's preset by routing the
  page's HTML (`page.route` on `/`, the UI Preset's `"value"` replaced): 3
  of 3 met. Every page of the run is routed: a second page, unrouted, moved
  Forge's preset back to `flux` as it loaded (2026-11-25). And the checkpoint each UI preset last
  loaded (`forge_checkpoint_sd`, `forge_checkpoint_xl`): #377's live run left
  `forge_checkpoint_sd` on another file, found only by comparing
  `config.json` key by key with a copy taken before. Putting it back by Send
  means sending an image of that checkpoint: wait for the search's own
  answer, and check the tile is that image, before pressing - two sends after
  a fixed 2.5 s wait sent the image the grid still showed. And a second Send
  to the same preset in one check finds the modules the first left there,
  kept by Forge per preset, and logs "already as needed": #404's second
  Civitai press on 7880 proved nothing until the flux preset's list was
  cleared with Forge's own remove buttons (2026-11-15). And a fresh page
  draws Forge's controls as the UI was built, not as Forge holds them: on
  7870 its Checkpoint box showed an SDXL file and its preset `xl` while
  Forge held `sd` and an SD 1.5 file, and a VAE picked there was saved as
  `forge_additional_modules_xl` (#430's set-up). Read
  `/model-manager/forge-modules/current` and `config.json`, not the page,
  before setting anything by hand.

#451's live check on 7870 (2026-11-26) loaded two fresh pages, unrouted,
and pressed nothing: `forge_preset` moved to `flux`, the preset the WebUI
started with, and `sd_checkpoint_hash` with it. The command that compared
the copy also deleted it, so the old value could not be read back; the
owner chose to leave the preset as it was.

#465's WebKit session on 7870 (2026-12-02) loaded one fresh page, unrouted,
and pressed nothing: `sd_model_checkpoint`, `forge_checkpoint_xl` and
`forge_additional_modules` changed. The snapshot taken before held a SHA-1
of each value, so what they had been could not be read back, and the owner
was asked to reselect them; the owner chose to leave them.

#202's live check on 7870 (2026-12-21) sent two stored images whose
checkpoint and VAE were the `xl` preset's saved ones, picked so that the
Sends would change nothing, while a queued task of 31 checkpoints had been
on its second for eight hours, Forge showing its call at 0%. `config.json`
read at the check's start held the selection the run had found; a copy taken
minutes later held the run's first checkpoint and its two modules, saved
meanwhile, and ui-options' `checkpoint_pick.checkpoint` named that
checkpoint too, and was passed over. The check's guard compared each Send's
plan with `forge-modules/current`, which answered the VAE the run had found,
and compared no checkpoint: the Sends set the SDXL checkpoint and its VAE in
Forge's settings, saved. Nothing reached the database. The runner's override
at each call keeps the run's images on the task's checkpoint, and its
put-back keeps what the Sends left, the selection it had found.

**prove.33**

- **A whole-tab fingerprint is not stable across a restart.** ADetailer's
  checkpoint box on each tab takes a value per process, and ForgeCanvas names
  its elements with a uuid per process. #307's old-against-new run differed
  in 4 of 722 controls; a second process of the same code, in the same 4.
  Compare control by control, against a second process of the same code.

**prove.34**

- The AGENTS.md split's script proved, every round, that each old bullet of
  the root AGENTS.md was in BACKGROUND.md byte for byte, or kept as its own
  numbered rule line: 127 rule lines. Agents load only the rule lines. A side
  agent noted that the proof could not tell whether a short rule line kept
  what an agent needs; one fresh review of the split's nine commits then found
  19 rule lines that had dropped something - prove.32 never said what "the
  fresh-page case" was, env.6 lost "whatever its scope" - fixed in the next
  commit (2026-11-26).

**prove.35**

- The AGENTS.md split's `tests/work/agents-split/build_split.py` rebuilt
  AGENTS.md and BACKGROUND.md from aae4211 every round. A side agent noted
  that an edit made meanwhile - another session's, a `/learnings` entry -
  would vanish with no error, and the proof would still pass, as it checks
  against aae4211. A stamp of what it last wrote was added: with a stray line
  added to AGENTS.md it refused, exit 1. `tests/work/workflow-split/gen.py`
  rebuilds WORKFLOW.md from 6476250 the same way and has no guard. Both are
  retired; WORKFLOW.md and AGENTS.md are edited directly (2026-11-26).

**prove.36**

- #315 commit 3's Sync images check on 7880 (2026-11-30) ticked only its
  test folder; after it, `config.json` differed from its copy in that key
  alone, a test folder the owner had ticked now unticked. The owner:
  "leave".

**prove.37**

- #493's timing check on 7880 (2026-12-12) asked for "one generated image",
  then generated an SD 1.5 batch of 4 to keep Forge busy: 4 images in its
  outputs, and generation 200 with 4 `generation_images` rows in its
  database, which the ask had not named. The owner: "keep".

**prove.38**

- #505's live check (2026-12-22) pressed four Sends with Choose checkpoint
  ticked, every POST to the extension stopped in the test browser. Between
  its snapshot and its comparison, the row counts of 20 tables moved and 5
  keys of `config.json` changed: generations recorded at 13:24:58, 13:25:56
  and 13:27:26, `config.json` written at 13:27:17 with another checkpoint,
  its preset and its modules, and downloads landing from 13:28:27, against
  presses at 13:28:08-09 and 13:28:29-30. With the added rows, and the
  versions of the 16 downloaded or recorded meanwhile and their models', left
  out, the files' read marks, `resource_hashes`, `versions` and
  `version_records` matched the snapshot.

### The code

**code.1**

- **Search the page too before saying the extension does not do something.**
  "Nothing refreshes Forge's checkpoint list after a download" was said from
  a search of the Python alone; `downloads.mjs` presses Forge's own refresh
  once a batch of downloads lands - since #193 its extra networks' hidden one
  too, and after a delete or a sync that changed files
  (`refreshWebUiModelLists`).

### The environment

**env.1**

#501's probe fetched the 7 stylesheets of 7870's page in a `while read` loop.
`curl.exe` took the rest of the list as its input: 1 came, and the page was
measured without the extension's own stylesheet. The buttons read 21 px high,
where they are 28. With `</dev/null`, all 7 came (2026-12-17).

**env.2**

*Learned on #471, 2026-12-03:*

- The README's link check first asked `os.path.isfile`. A build review found it passed a link to `changelog.md` and a picture under `docs/Images/` in this checkout, where GitHub would serve neither; on a copy on WSL's case-sensitive disk the same breaks failed. Run on the Windows drive, both passed the first version of the check and fail the one that matches each name against its folder's listing (`tests/work/readme-rewrite/breaks3.log`).

**env.5**

- WSL's shell here is zsh: `noclobber` is on - a refused `>` leaves the old
  file in place to be read: an issue listing read an earlier session's
  `issues.json` and gave 83 open issues for 65, and `>>` onto a file not
  there yet is refused too ("no such file or directory"): write `>>|` - `cp`
  asks before overwriting
  (see `tests/AGENTS.md`, "Make sure the old code is what ran") and `rm`
  before deleting - a chained `rm` waited for an answer that never came,
  until the task was stopped: write `command rm -f`, though not inside
  `find -exec`, where `command` is zsh's own and no program ("-exec command:
  No such file or directory"): #365's clearing of cached bytecode did
  nothing; write `-exec /bin/rm -rf {} +` - and `echo`
  turns a Windows
  path's backslashes into escapes - keep a path in a variable, or use
  `printf`. A word starting with `=` is looked up as a command: `echo ======`
  fails ("= not found"); use `printf -- '-----\n'`. A colon after a
  variable is a modifier: `"refs/tags/$t:refs/tags/$t"` read `$t:r`, mangled
  318 refspecs, and aborted a push - write `${t}:`. A glob that matches
  nothing is an error, not a word: `grep -r --include=*.md` fails with "no
  matches found" and runs nothing. Quote it: `--include='*.md'`. A word of
  the form `${h:+-H "$h"}` is one argument: S1's check 2 handed `curl.exe`
  `-H Origin: ...` as one word, no header was sent, and 0.77.2's "200"s
  tested nothing. Pass a flag and its value as two words. A function named
  as an alias is a parse error (`b()` and `get()` here: "defining function
  based on alias"), and nothing of the call runs: a runner goes in a file,
  run with `bash`.

**env.6**

- **7880's copy of the extension is its own**: a git clone with files copied
  over it - not a link to this working tree - so its version is the last
  copy's (0.61.0 on 2026-10-16, its database at v43). A change reaches it
  by copying the changed files there, then a restart (`POST
  /model-manager/restart`). It is not always running: when its port does not
  listen, a live check waits for the owner to start it. A restart's first answers can come from the old
  process: wait for the port's PID to change, then for
  `/model-manager/asset-version` to answer - a 404 until the extension's
  routes are added. 0.59.2's first live check restarted 7880 onto the old
  code. An extension that fails to load cannot restart itself -
  `/model-manager/restart` is its own route - but Forge's Extensions ->
  Apply and restart UI can. Debug code goes in from a file and is parsed
  before the restart: a heredoc turned a `\n` inside a string into a
  newline, and 7880's extension failed to load (#299). It is started with
  the original Forge's model folders shared (#348): a sync there writes
  `.civitai.info` beside its files in those folders - 51 of its identified
  files on 2026-10-26. A sync from the dialog walks every folder it was
  given and identifies any file never asked about, whatever its scope
  (`sync_metadata`), so before a live check's sync, ui-options'
  `path_roots` must list only 7880's own folder. Its `webui-user.bat` names
  the three shared folders, so that holds only after a start without them:
  restarted from that file for #323's check (2026-10-27), a sync would have
  read 6 files, 5 of them the original Forge's, 22.3 GB, and the owner
  started it again without them. `paths` is gone since 0.69.2 (#355), and
  the count of what a sync will read, `/model-manager/sync/new-files`,
  since 0.70.7 (#369): the sync's log says it as it starts reading them.
- **A sync there forgets the rows of files gone.** #402's live check
  (2026-11-27) hard-linked a checkpoint and a LoRA into 7880's empty
  folders and synced: it added the 2, removed 84 rows of checkpoints and
  LoRAs no longer on disk, and stored 100 Civitai images for the
  checkpoint. The ask had said the sync "writes only 7880's own
  database", true but not what it wrote; the report said it after.
- **A metadata sync there writes the original Forge's sidecars.** #460
  commit 2's live check (2026-12-02) ran a metadata sync over a search for
  a text encoder's file name, with `path_roots` 7880's own folder alone. It took the check's
  hard link and also 7880's row for the original Forge's file of that name,
  and that file's `.civitai.info` was rewritten twice, its earlier content
  not kept; the owner left it as it was. A read-only count that day: 380 of
  7880's 393 rows named the original Forge's files.
- **Every file that differs, not the change's own.** #387's look on 7880
  (2026-12-12) found its copy at 0.101.1, two versions behind dev: the
  staged tree differed from it in 55 tracked files, 28 outside `tests/`,
  among them 0.101.2's and 0.101.3's (`previous_position.mjs`, the tile
  tabs' scripts, `style.css`). Copying only #387's own files would have put
  0.102's files beside older ones they share the page with.

**env.7**

- **The extension's Restart keeps the arguments the WebUI started with.**
  Neo's restart writes `tmp/restart` and exits (`modules/restart.py`), and
  `webui.bat` launches again from its own `:launch`, in the same window:
  `webui-user.bat` is not read again. In #348, 7880's start arguments lost
  their three shared folders, and after a Restart the new process still
  listed `--vae-dirs`, `--text-encoder-dirs` and `--esrgan-models-path` in
  `path_roots`. A change to the arguments needs a real stop and start, and
  `path_roots` read after it.

**env.8**

- **`git stash push -- <paths>` records the whole index, not only those
  paths.** After a commit of the files that were staged, `stash pop` replayed
  their staged state over the commit and wrote conflict markers into 3 files
  (#408, commit 3). Set files aside with `cp` into `tests/work/`, as "only for
  me" changes are.

**env.12**

- **A start file's `COMMANDLINE_ARGS` is split as a shell splits it**
  (`shlex.split`, Neo's `modules/paths_internal.py`), so a backslash escapes
  the next character: `--lora-dirs X:\` at the end of the line died at launch
  with "ValueError: No escaped character", and a detached start showed
  nothing - twice, for #389's live check, until the owner ran it in a
  console. Double every backslash, as `webui-user.bat` does (`X:\\`).

**env.13**

- **A WebUI that dies without a traceback: read Windows' event log.** One Neo
  died in `c10.dll` (0xc0000005) five seconds after System's
  Resource-Exhaustion-Detector (id 2004) named it at 55.1 GB of commit,
  against a 110 GB limit, while another program held 61 GB. Application's id
  1000 has the crash; neither reaches the console.

**env.14**

- **A script named after a standard module shadows it** for every script in
  its folder: `tests/work/r313/inspect.py` broke another script there, whose
  imports reached Python's `inspect`. Name a probe after what it does.

**env.15**

- **OpenCV cannot open a non-ASCII path on Windows.** The original Forge's
  ControlNet reads Batch Upload pictures with `cv2.imread`, which returned
  nothing for `café.png` (its warning names it `caf├⌐.png`) in every run: #396's
  first repro lost its second picture so, in tasks 2 to 4. A live check
  through ControlNet uses ASCII file names.

**env.18**

- **#472's screenshots needed a library of PG models alone** (2026-12-03).
  Its first plan listed the shots folder with `--ckpt-dirs`, `--lora-dirs`,
  `--vae-dirs`, `--embeddings-dir` and `--esrgan-models-path`; the plan
  review found that the library walks each kind's default folder whatever
  the options say, so 7880's own ControlNet, `ESRGAN.pth` and 10 ADetailer
  models would have been synced, with sidecars written beside them. Started
  with `--model-ref` instead, the sync's 31 file rows were all inside the
  shots folder, and ADetailer fetched 3 face models into its `adetailer`
  folder at the start. `path_roots` then lists only the WebUI's own folder,
  as a folder inside it is named by that root.
- **#466's live check gave 7880 a settings file and a database too**
  (2026-12-16): `--model-ref`, `--ui-settings-file` and `--ui-config-file`,
  all in one git-ignored folder. The first start ended in Neo's
  `verify_version` (`modules/launch_utils.py`): "You are updating from an old
  version", then an `EOFError` at its `input()`, as the new settings file had
  no `VERSION_UID`. With that one value taken from 7880's `config.json` it
  started, its path roots naming the check's folders, and six files were
  synced with nothing of 7880's own written but its copy of the extension.

**env.19**

- **#470's live check reached a file of 7870's library** (2026-12-08). 7880
  was started with LoRA folders of its own for the check; a download for it
  was picked by one file id that 7880's database did not hold, but the
  version pressed was its sibling, which it did hold - in 7870's
  `models\Lora`, a row 7880's database keeps because its usual start file
  loads that folder. The cleanup's Delete of that version removed both of its
  files, 7870's and its `.civitai.info` included, as Delete takes every file
  of a version whatever its folder (#482). The file was restored by
  downloading it again: its SHA-256 matched the one the live library stored,
  and no database was written.
- **#503's live check needed an embedding downloaded on 7880** (2026-12-17).
  Its usual start file gives `--embeddings-dir` the original Forge's
  embeddings folder (ui-options' `path_roots`), and a memory note called
  7880's embeddings its own. The check ran on a library of its own instead
  (env.18).

**env.20**

- **7880's downloads went to the original Forge's folder** (#492,
  2026-12-16). The ask for the live check said that 7870 and its library
  would not be touched, and the owner said yes. Read before the first press,
  7880's Model folders sent checkpoints to the original Forge's
  `Stable-diffusion`, which 7870 loads too: the 11.22 GB test file would have
  stood in the live checkpoint list. The owner gave 7880 folders of its own on
  another drive, and the check ran there.

## Branches

**branch.3**

- **`rc`** is for trying a release before it goes out; it is pushed first.
  GitHub acts on "Fixes #N" only on `main`, so a push to `rc` labels each
  open issue a commit there fixes `fixed-in-rc`, with a comment naming the
  commit (`.github/workflows/fixed-in-rc.yml`): an open issue with the label
  is done and waiting for a release, and closes when it reaches `main`.
  "Refs #N" names an issue without either, and each issue needs its own
  word - `Fixes #84, fixes #85`: four refactor issues said "Refs", and an
  empty commit (1c22c0b) had to name them for `main` to close them. A fix
  for two issues names both: #129, fixed by 1ccc8e3 under "Fixes #11", needed
  an empty commit too (217e29d).

**branch.6**

- **The history was rewritten on 2026-10-08**, without its attribution lines,
  and every hash changed. Hashes from before - the `fixed-in-rc` comments,
  older notes - name the old history, kept in the private
  `sd-webui-forge-model-manager-old`. Forge installs followed unaided: an
  update runs `fetch --all`, then `reset --hard origin/<branch>` - tested on
  scratch clones, and seen on 7880.

## Testing

**test.1**

- **`python` below is the WebUI's venv Python** - Neo's
  `venv\Scripts\python.exe` - never WSL's `python3`, which has no FastAPI.
  Under it a docs change's `--changed` passed its 7 static checks, and
  `--all` failed `api_common_test` ("No module named 'fastapi'") and
  `architecture_test`, and was stopped at its 60 s limit with 12 suites
  run (#373's round). From WSL here, a bare `python` is pyenv-win's shim,
  which does not start. `tests/AGENTS.md`, "The environment", says why.

**test.6**

**A test run takes a minute at most; one that needs longer is asked for
first.** That is the owner's rule. Start every run under a time limit
(`timeout 60`), and if it would need more, ask before running it. After a run
that was stopped, look for what it left running and stop only that. A break
runner counts as a run: #232's ran 6 breaks against 2 suites, 12 runs under a
590 s limit, unasked (2026-11-19). So does a run of the old code: #437's
`cb_price_test`, run on 0.89.1 to prove its checks fail there, took 67 s -
16 FAIL lines and 14 waits run to their end - under a 200 s limit, unasked
(2026-11-30); on the new code it takes a few seconds. And #458's again
(2026-12-01): one call ran a break runner under a 590 s limit, unasked; its
Python buffered the output, and it was stopped at 590 s with nothing printed.
No `node.exe` was left. The breaks were run again one per call, each under a
minute. And #444's (2026-12-03): 0.92.5's runner, 16 runs of 6 suites under a
590 s limit, unasked, passed the 120 s call limit and went to the background;
the build review's four breaks were then run against the 3 suites that read
them alone.
And #108's (2026-12-25): a new search was first tried on the whole live
library, with `| tr -d '\r'` after it, under a 400 s limit. After 6 min 38 s
nothing had been printed, and the owner asked what was running. Every 40th
prompt, timed after that in under a minute, gave 994 s for the whole; compared
another way it took 132 s.
