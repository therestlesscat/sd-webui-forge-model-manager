# Where the root AGENTS.md's and WORKFLOW.md's rules come from

Up to "The loop, from WORKFLOW.md", each entry is under the number of the
rule line it backs in the root `AGENTS.md`. Entries made by 2026-11-26 are
that file's bullets as they stood, word for word but for a reference renamed
since; later ones are the case a new rule line was learned from. "This file"
in one of the first is that file, and a section named in quotes with no file
is one of its sections. From that heading on are `WORKFLOW.md`'s
backgrounds, each under its rule's label, with a note of their own. Nothing
loads this file: a rule's number, or a label `WORKFLOW.md` names, leads here.
It is long: find an entry by its label, then read from there.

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

### The code

**code.1**

- **Search the page too before saying the extension does not do something.**
  "Nothing refreshes Forge's checkpoint list after a download" was said from
  a search of the Python alone; `downloads.mjs` presses Forge's own refresh
  once a batch of downloads lands - since #193 its extra networks' hidden one
  too, and after a delete or a sync that changed files
  (`refreshWebUiModelLists`).

### The environment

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

**branch.4**

- **Whenever `main` is updated, `dev` is updated at the same time, to the
  same commit** - one push, never one without the other, and every tag with
  it: `git push origin dev dev:main --tags`. A release on `main` alone leaves
  every `dev` install behind and told of nothing; on `dev` alone, new installs
  miss it and its issues stay open.

**branch.5**

- **"Push to dev/main" means everything: both branches and every tag.** The
  tags are lightweight, so `--follow-tags` leaves them behind. Pushes of the
  branches alone left 52 tags local (v0.44.0-v0.48.6), pushed apart later.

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

## The loop, from WORKFLOW.md

Each rule of `WORKFLOW.md` has an entry here, under its step's heading and its
bold label, `**workflow.<step>.<name>.<rule>**` - `**workflow.2.writeplan.3**`
for 2.3. An entry holds the bullets that back the rule, each under the italic
line it stood under, then a See line naming the entries that hold any other
bullet backing it. Each rule in `WORKFLOW.md` ends with its label. Find an
entry by its bold label: a plain search for `workflow.2.writeplan.1` also
finds .10 to .19.

Until 2026-12-03 these were `WORKFLOW.md`'s "Where these come from" sections,
one after each step's rules. The bullets are as they stood there, word for
word but for one reference renamed (2.10's "item below", now "2.9's #438
entry"), regrouped by the rule each backs: a bullet backing several rules
sits under the first of them in the step it stood under. Each section opened
with this paragraph, which holds for every bullet under a "*Backs*" line:

*Each bullet below is as it stood in the root `AGENTS.md` until 2026-11-26. "This file" in one is that file. A section named in quotes with no file is one of its sections; "How to work here", "Asking, and changing", "Commits, pushes and issues", "Getting it right", "Conventions" and "Proving a change" are where these bullets stood there.*

"This file" in a bullet or the italic line above it, and "here" in an italic
line, mean `WORKFLOW.md`; "here" in a bullet means this repository. A bare
number - 5.4, A.2 - is a rule of `WORKFLOW.md`. A plan doc or a Claude Doc
means either, a ChatGPT Page when the work is in Codex, as `WORKFLOW.md`'s
opening says.

A new entry goes under the first rule it backs, after that rule's bullets and
before its See line, with its source line above it; each other rule it backs
gets a See line naming it. A new rule gets its label line, in order under its
step, even before it has a case.

### workflow.1.takeissue - 1. Take the issue

**workflow.1.takeissue.1**

*From the owner, on this file's plan, 2026-11-26:*

- **1.1 Repo maintenance needs no issue.** Asked to file an issue for moving this loop out of AGENTS.md, the owner: "no issue needed for this, this is repo maintenance" (2026-11-26).

*Learned on #444, 2026-12-03:*

- **1.1 A follow-up goes on its issue.** After #444's 0.92.4, asked to restyle the toolbar's Group by and Filters, the agent searched the issues to file one; the owner: "no issue, this is just a style change isnt it? it can go as comment on one we were working on" (2026-12-03). It became 0.92.5, its plan and its result two comments on #444.

See workflow.5.postbuild.1.

**workflow.1.takeissue.2**

*Backs 1.2.*

- **A finding goes on the issue that already holds it.** Before an issue is
  drafted, every issue's title and body is searched, and the history's
  "Fixes #N", unpushed commits included. Of the 2026-10-21 stress test's
  eight drafts, three belonged to existing issues (#297, #207, and a case
  #309 listed itself), and #309 had an unpushed "Fixes #309": a comment there
  would land on an issue about to close. The owner had to ask both times.

**workflow.1.takeissue.3**

*Backs 1.3.*

- **An issue whose gain another open issue takes is planned with it.**
  Before a plan's first draft, the open issues on the same path are read, the
  issue's own "Related issues" first. Each part's gain is weighed with the
  agreed follow-ups done, and the smallest change is tried on a prototype
  before a larger one is designed. #433's plan agreed #407 next in question
  1, and went 13 rounds, six reviews and 1,134,565 tokens on hash columns, an
  object for the image's side and a kept list that #407 mostly made
  unnecessary. A side agent said so, and the owner: "this has been a huge
  waste of time. i feel like we should have combined 433 and 407 together".
  One lookup wrapped around unchanged code took a press of 365 checkpoints
  from 7.6 s to 0.2 s (2026-11-24).

**workflow.1.takeissue.4**

*From the agent's notes, brought here on 2026-11-26:*

- **1.4 Issues grouped together still come one at a time.** On 2026-10-08 one plan covered #195 and #196, grouped as "handled together". The owner said a group only means the issues come one after another: each is planned, built and committed on its own. Two go in one plan only when doing them together is clearly faster, and the plan says why.

**workflow.1.takeissue.5**

*From the agent's notes, brought here on 2026-11-26:*

- **1.5 An issue asked for mid-task is filed at once.** During #434 (2026-11-24) the owner asked for issues mid-task - "two issues while waiting", then "only create issues" - and took each of #437 to #440 as filed, with no plan and no text shown first. The open issues are searched first and only the half that is new is filed, naming the one that holds the rest (#440's Hidden state beside #361's rating). A word with two meanings goes under "To decide" and is asked in the reply (#439's "checkpoint type": base model). The reply gives the link and the reading taken; then the work goes on.

**workflow.1.takeissue.6**

*Backs 1.6, 1.8.*

- **The backlog is GitHub's open issues, each with a type (`bug`,
  `enhancement` or `code-refactor`) and an area.** `next` marks the work
  planned for the next release, about ten issues mixing bug fixes with
  changes a user sees; `backlog` the shortlist for the weeks after; an open
  issue with neither waits for later. Issues planned together are
  sub-issues of one parent issue. A new issue gets a type and an area, and
  `next` or `backlog` only when the owner places it: until 2026-11-26
  `backlog` went on every issue the owner opened, 92 of 114 open issues
  carried it, and it said nothing. An issue that does not reproduce, or works again with no commit shown to fix it, is
  not closed: it gets a comment - what was tested, on which version, what
  would settle it - and the labels `investigate` and `low-priority`.

**workflow.1.takeissue.7**

*From the agent's notes, brought here on 2026-11-26:*

- **1.7 An issue lets someone take it up without redoing the work.** The first drafts of #306 to #313 listed findings and ids only, and the owner sent them back: "issue drafts meant to be short doesnt mean it can loose data" (2026-10-19). Gathering the missing parts changed three findings: Forge's DPM++ 2M fallback, the existing missing-file notice, and a 948-image case behind one odd image. An issue carries what the user sees; why, with the code by file, function and line, ours and Forge's; every case seen, by the shape of its data and the values on each side; how many cases one library has, counted read-only; how to see it, with a made-up example; what a fix touches; what is not yet known or was not tried. No image, model or version from the owner's library by id, name or file (5.4): an earlier note said "image ids as plain numbers", #309 and #331 carry ids, and the owner asked "why image ids are there?" of a 2026-11-02 draft. Before a draft is shown, each section is checked to be there, what was seen is told apart from what was counted or read from code, and the draft is searched for ids.

**workflow.1.takeissue.8**

See workflow.1.takeissue.6.

**workflow.1.takeissue.9**

- **1.9 An outside pull request goes in as theirs.** PR #469 fixed #468 (Esc
  reaching the WebUI's own handler) and was opened against `main`, the
  default branch, 89 commits behind local dev; it conflicted with dev's #444
  work in one file, two hunks. The first proposal rebuilt it on dev through
  the whole loop as the owner's commit. The owner: "this looks like me doing
  whole process, i thought idea is to get their change fairest way possible
  if it solves the issue. also, my rules for naming doesnt apply for prs. i
  cant take name for their commit. is it possible to accept their pr to rc
  branch, then i update local dev from rc and add (small) fixes needed to
  make it work", and "its not their fault, we will fix it for them". It
  merged into `rc` with no conflict and the 16 Esc suites passed there; it
  came into dev as 4fa804b, the conflict resolved and `group_place_test`
  fixed, and 0.92.6 followed as 57fb281 (2026-12-04).

### workflow.2.writeplan - 2. Write the plan

**workflow.2.writeplan.1**

*Backs 2.1.*

- **Do not make code changes unless asked.** Suggest improvements only when
  invited to. Ask before changing anything, and say what you are about to
  change.

**workflow.2.writeplan.2**

*Backs 2.2, 2.3, 2.4, 2.11, 4.4, 4.5.*

- **No change without an approved plan. This is a hard rule.** "Start on #N"
  asks for a plan, not for code, and an issue's own "What" is not one. A plan
  is not a list of steps. It says where each thing lives and how it is
  stored; what each change does, function by function, before and after; the
  alternatives, with their pros and cons side by side; what is old and what
  this work makes new; what it costs - a migration, the other WebUI, the live
  database; how it is tested, each check failing on the old code first; the
  commits it lands as, in build order ("Commits, pushes and issues"); and the
  version of each. A plan that adds a setting says what changing it does to work
  already under way - running, paused, queued: #282's added a connections
  setting with no answer, and the owner asked "what if user change either of
  settings during an download or during paused download?" (2026-10-17).
  Each choice goes to the owner as a numbered question with a
  recommendation. Code starts on an explicit yes to that plan, and anything
  found later that changes it goes back as a plan. Answered questions are not
  that yes: the answers go into the doc, in one write, then the owner is
  asked, in one message, to post the doc on its issue and to start
  building. #279 (0.59.3) was built the turn its answers came: "why didnt you
  ask to post before and ask to start building" (2026-10-15). #287's build
  changed a rule mid-way - a paused queue no longer stopped a compact - and
  said so only in the report after building; a side agent flagged it, and the
  owner was asked then (2026-10-16). #187 was implemented
  straight from a survey and undone; its next plan, seven steps, was sent back
  for having no storage, no alternatives and no pros and cons (2026-10-06).

**workflow.2.writeplan.3**

See workflow.2.writeplan.2.

**workflow.2.writeplan.4**

See workflow.2.writeplan.2.

**workflow.2.writeplan.5**

*Backs 2.5, 4.2.*

- **A plan is a Claude Doc, and the doc is the plan.** It is written there
  for the owner to read and comment on. Whenever the owner says they
  responded in it - in any words, "yes to all" included - read the doc and
  every comment thread since the last read before doing anything, and
  compare it with what they said in chat. Other sessions answer comments
  and edit sections. #136's Restart WebUI offer was added to its plan that
  way and approved; 0.54.1 was built from an older read without it, and
  0.54.2 followed (2026-10-08).

*From the agent's notes, brought here on 2026-11-26:*

- **2.5 Chat gets the link; the doc gets the comments.** Every plan goes into the doc, opened for the owner, and the owner's comments are taken there, each answered in its own thread; chat gets a short line and the link. The #195 plan, written in chat, "felt like information was missing in between"; plans have gone into a doc since (2026-10-08).

*From the owner, on this file's plan, 2026-11-26:*

- **2.5 A plan doc in Claude Code and in Codex.** Of "A plan is a Claude Doc", the owner, on this file's own plan: "specify, Claude Doc for Claude, ChatGPT Pages for Codex", and of its other rules: "make this stick throughout the doc" (2026-11-26). #439's 0.83.0 was planned and built in Codex, its plan in ChatGPT Pages (2026-11-24).

**workflow.2.writeplan.6**

*Backs 2.6.*

- **A plan doc says what before it says where.** Technical, but not
  overdone: what a part does in plain words first, its code name after - or
  in a closing "Code:" line. More than a few
  terms of the codebase get a "Words this plan uses" table at the top. An
  action is named as the page shows it ("Sync from the dialog, scope
  results"), not by the function it calls; a mechanism is told as a short
  story - what happens, the moment it goes wrong, how likely; tests are
  situations, each new or a guard. `file:line` stays only where it helps
  look something up. The #195 plan, in chat, read as if steps were missing;
  #200's doc, rewritten so, became the rule (2026-10-08). Each part opens
  with an italic "In short:" line or two, the part in plain words; the owner
  reads those first, and the full text where one is not enough. They are
  written in the same write as the part, and left out of the Final tab. A
  separate short tab drifts from the plan, and a margin comment comes loose
  when a round rewrites its part (#408, 2026-11-09).

**workflow.2.writeplan.7**

*From the agent's notes, brought here on 2026-11-26:*

- **2.7 Plans short, in the usual headings.** #311's plan had nine sections, a long words table and many tables of tables. Starting #326's plan, the owner: "please keep it short. your plans becoming exceedingly long. dont loose data, but stay in point." (2026-10-20). Of the stress test 2 doc, written as four short sections: "i didnt like the format of last doc, i like the format of ones we used before, just try to compress content under each heading." (2026-10-21); it was rewritten in the 2026-10-19 doc's headings. Each section leads with the change, one table per point where possible, a words table only for terms the reader would not know, questions last with a compact for and against each. Every number and case still goes in: repetition and restating are cut, not data.

**workflow.2.writeplan.8**

*From the agent's notes, brought here on 2026-11-26:*

- **2.8 A change to how something decides is drawn, old and new.** On #323 (2026-10-27), after reading the plan's before and after tables, the owner asked "can you add a digram for old and new way of logic?" The drawing goes in the doc at the top of "What changes", checked with a screenshot. GitHub cannot show it, so the Final tab carries the same as two mermaid flowcharts (labels in double quotes, `<br/>` for line breaks, single quotes inside). On #425 (2026-11-14) "should I draw a timeline?" went in as a plan question; the owner did not understand it (2.11). A race or a timing change counts too: #425's drew refreshes as bars and asks as dots, old against new.

**workflow.2.writeplan.9**

*Backs 2.9.*

- **A plan that adds a window says what it shows and what each control
  does.** #241's review window was named in passing; the owner: "you
  mentioned review window passing by, never explained how it will look, what
  its going to contain, what user interactions user going to get out of it."
  Its next round added a mock-up, what each row holds, what each control
  does, and what the window shows while it works and after (2026-10-29).

*From the agent's notes, brought here on 2026-11-26:*

- **2.9 A mock-up the owner can press.** #443's first mock-up was a headless Edge picture of four variants; the owner: "cant you creating interactable artifact?" They then picked from the artifact's switches, and asked for the next choice there too. Its stylesheets are the ones a running WebUI serves (7870's) - its `assets/index-*.css` from the page's links, `/theme.css`, the WebUI's and every extension's `style.css`, fetched with Windows' `curl.exe` - beside the working tree's `style.css`, published with the page. The kit is `tests/work/i443/build_artifact.py`. Links in the viewer are plain `<a target=_blank>`: `window.open` is blocked there, and the viewer resizes its frame, so a menu that closes on resize is kept open in the mock.

*Learned on #438, 2026-12-01:*

- **2.9 A choice about another place, shown nowhere.** #438's round-1 mock-up had tiles only; question 4 asked whether the Model Manager's and the Civitai Browser's gallery cards should carry the mark too, and its Against said "a third ▶ beside the browser's own". The owner answered "add mark"; the card section came into the mock-up in round 2, after the answer. Built, on 7880: "on mm, it shows 2 play icons, i guess one we added and one from player itself. that issue is not there for ci". The card's mark was dropped before the commit.

*Learned on #444, 2026-12-03:*

- **2.9 A mock-up publishes only what can be read.** The kit's stylesheets come with the WebUI's fonts (`webui-assets`, 14 `.woff2`) and five other extensions' `style.css`. A file published must first be read whole, and a font cannot be: the mock-up of 0.92.5's buttons went out with Gradio's, the theme's and the WebUI's stylesheets and the extension's own, read first, and a note that the text is in the system's font, so where a long label is cut can differ by a few letters.

**workflow.2.writeplan.10**

*Backs 2.10.*

- **A suggestion argues both sides, and says how big a change it is.**
  Every suggestion in a doc - an option recommended, an idea for scope, a
  question's recommendation - gets a table of its own: the points for it in
  one column, the points against it in the other. And, wherever it can be
  judged, how complex the change is. Lines of code are one measure, not the
  measure: the files and shared modules it touches, new state or storage (a
  setting, a column, a migration), new moving parts (a thread, a stream, a
  queue), what else runs through the code it changes, the tests it needs,
  both WebUIs. #214's on-site-only plan recommended remembering Civitai's
  answer for five minutes with neither, and the owner had to ask how
  complex it was (2026-10-10).

*From the agent's notes, brought here on 2026-11-26:*

- **2.10 A proposal says what a new thing is, before its costs.** On #231 (2026-10-11) the owner had to ask "temp table of what?" of a proposed per-request table, and of the group ids in a plan, "what does this mean? i need context on group id and what it does for this issue". The for-and-against tables themselves came from #214 (2026-10-10, the bullet above), after "how complex is this implementation?".

*Learned on #438, 2026-12-01:*

- **2.10 A cost not traced hid a choice.** #438's plan kept the new ▶ on a gallery card while its video played, a ▶ that then reads as paused, because "taking ours away would need a play and a pause listener on every card". One capture listener on the document does it, as `media.mjs` already takes every image's `load` and `error`. The choice was stated in the plan's text, never asked; a side agent's note raised it before the commit, and the one listener was built (the card's mark was dropped after, 2.9's #438 entry).

**workflow.2.writeplan.11**

*From the agent's notes, brought here on 2026-11-26:*

- **2.11 Questions are design decisions.** On #425 (2026-11-14) question 4 asked "A drawn timeline of the race, old against new, at the top of What and why?", recommending no. The owner: "i dont understand this", then "are you talking about adding picture to the document/issue?", and then: "this section of the document meant to answer design decisions, i am not saying questions like this shouldnt be asked, but i wonder if you could have just added the image less amount of time than i trying to figure out what it was about." Drawing it took a few calls. Before a question goes into a plan, ask whether it changes what is built or how; if not, and it costs minutes, it is done in the draft and the round's line says so. A question that stays stands on its own: what is asked about, and where it would go.

- **A yes-or-no question is worded once.** On #481's follow-up 2 (2026-12-08) a question's heading asked "Should the NSFW switch and the level picks also wait for Apply?" and its numbered line "leave them drawing at once?", recommending leaving them. The owner answered "3 no", which meant the opposite under each; it was asked again, and the owner: "no apply for nsfw switches".

See workflow.2.writeplan.2.

**workflow.2.writeplan.12**

*Backs 2.12.*

- **A recommendation that drops something the owner asked for is asked as
  a removal.** The question names it, says the owner asked for it, and asks
  keep or drop; a yes to the larger choice is not that answer. Size is shown
  as cost, never as the reason. #232's round 3 recommended filling Civitai
  images "only where shown and sent", which dropped the notice's Fill button
  the owner had chosen in round 2; the removal was said only in the round
  line and in a note on question 2. It was built, and the owner found it
  while testing: "at any point, i knowingly remove the notice" ... "number
  lines is guideline, not deciding factor for features" (2026-11-19).

**workflow.2.writeplan.13**

*Backs 2.13.*

- **Scope is the owner's.** Asked "what would the shared part be, and how
  would it be called?", show the code shape before changing anything; R29 was
  narrowed twice that way, to what is actually shared. A behaviour change
  found inside a refactor becomes its own issue unless the owner folds it in.

**workflow.2.writeplan.14**

*Backs 2.14, 5.9.*

- **A plan stays on its own finding.** Something a reviewer or a side agent
  raises beyond it goes to the owner as a question of its own, with its
  cost, before it enters the plan. S1 (cross-site requests) folded in DNS
  rebinding unasked in round 1; it became rounds 2 to 5 and 2 of its 4
  commits, each round finding a hole after building, and still only "made
  harder" - the owner: "feels like wild goose chase" (2026-11-10). Its
  other side: a case of the same fault found while building is this
  issue's, not a follow-up's. #393's build found two more cases of its
  bug - a Neo X/Y/Z cell naming the selected checkpoint, a Several row on
  it - and the ask proposed an issue for them; the owner: "working on an
  issue means fixing issues, not yeild 10 other issues. if what you are
  saying is related to content of this issue, it can be addressed in this
  issue." They became a plan round and a second commit, 0.80.3
  (2026-11-17).

**workflow.2.writeplan.15**

*Backs 2.15.*

- **"Unchanged" in a plan means byte for byte.** #259's plan kept Classic's
  reads unchanged: the fallback while Single pass is alpha. While building,
  three were moved into helpers Single pass shared; a side agent caught it,
  and the owner had them put back - a fault in shared code would have broken
  the fallback too (2026-10-14).

**workflow.2.writeplan.16**

*Backs 2.16.*

- **A plan that moves an existing function's steps into a shared helper
  names the checks that already cover each path it moves**, and adds a
  guard, run on the old code, for a path none covers. #357's commit 4 moved
  the settings window's Save into `postSettings`, and the owner asked "have
  you validated against existing tests ... are there existing tests which
  covers this logic?". A successful save had five checks and the re-judging
  notice four; a refused one had none. The guard written then found an
  older fault: the "Not saved:" line drawn over at once, since the window's
  first version (2026-11-17). #3's 0.84.6 moved the steps that put a file
  into the VAE / Text Encoder box into a helper its new branch shares, and
  the plan said neither. A side agent flagged it, and the owner: "asking not
  to change how do this, but explain, also make sure existing functionality
  not impacted". Reading the move found the box's input looked up before the
  removals, not after; it was put back, with a guard. Each moved step was
  broken against the suites as they stood before the change, not the
  change's own, whose new guards would mask a break: 3 of 16 breaks passed,
  and guards were added for the two that could matter. Old and new code,
  driven through 240 random Sends in the suite's stand-in, gave the same
  results. Where a person's change came at the same moment, two runs of the
  old code differed from each other as much (2026-11-25).

**workflow.2.writeplan.17**

*Backs 2.17.*

- **A plan that removes something - a route, a function, a setting -
  searches the AGENTS.md files and the memory notes for it too.** #369's
  plan removed `/model-manager/sync/new-files`, which the root's 7880 rule
  called before every live sync; it was found while building, and went back
  as a question (2026-10-30).
- **The suites too, the stand-ins with them.** #459's plan listed the suites
  that call Civitai's website route, not those that reach it through the
  shared stand-in `tests/civitai_image_stub.py`. Commit 1's first run failed
  9 suites, 3 of them unlisted (`forge_modules_test`, `img2img_send_test`,
  `usual_settings_test`), and building stopped for a plan question; commit 3's
  run failed 3 more unlisted (`toolbar_test`, `checkpoint_type_test`,
  `mm_gallery_loading_test`). The owner's answer: "ar ar" (2026-12-05).

**workflow.2.writeplan.18**

*From the agent's notes, brought here on 2026-11-26:*

- **2.18 A size counts each check with its setup.** #390's commit 1 (2026-11-12) was planned at about 550 lines and came to about 940 - 409 lines of code, 526 of tests - as each held-file situation needed its own setup.

See workflow.5.postbuild.7.

**workflow.2.writeplan.19**

See workflow.5.postbuild.8.

**workflow.2.writeplan.20**

*From the agent's notes, brought here on 2026-11-26:*

- **2.20 A new plan is a new root tab.** On #240 (2026-10-13) a "new plan" - a "brand new plan doc" - was made as a new doc; the owner stopped it: "i didnt mean brand new doc, i mean new root tab for new plan". The new root tab goes after the old root and is linked from the old root's byline.

**workflow.2.writeplan.21**

*Backs 2.21.*

- **A waived plan doc moves the plan into the chat; it waives nothing
  else.** The owner: "no doc means everything discussed here, thats all it
  meant" (2026-11-13). The plan is written in the conversation as the doc
  would hold it - where, before and after, the alternatives side by side,
  the checks, the version - each choice a numbered question with a
  recommendation. A fresh agent reads it, code starts on an explicit yes,
  and the build is read against it before the commit, as for any plan.
  #398's doc was waived and the fix built in the same turn. Two choices
  were made without asking: "contains" was read as "any ticked level",
  from the code's comments, and the box with nothing ticked was made to
  say "All". A side agent then found that PG alone would show models
  rated up to XXX. A fresh read found a third reading the build had
  missed, and that the rule had changed three times before with no
  decision recorded. The owner had it undone and the findings posted on
  the issue: "this one is very touchy setting to change willy nilly", and
  "waive doc doesnt mean everything has to just done fast as possible".

**workflow.2.writeplan.22**

*From the agent's notes, brought here on 2026-11-26:*

- **2.22, 5.15 A bug fix is seen broken, then fixed, on a real install.** On #266 (2026-10-14) the plan recommended suites only, as a live Send writes. The owner answered in the plan doc with an image and a version to use (left out here, 5.4): "you can download it, test it before and after. its broken now. verify its broken in 7880 and verify fix after". It was done through the Civitai Browser's own Download; the old code threw, the new disabled Send. A suite proves the code path; the owner wants the real failure seen gone. Downloads and other writes are made only as the owner names them. On #389 (2026-11-11), asked for the last commit (0.78.5) with its planned live check still to run, the owner: "test it first". On #391 (2026-11-18) the plan stated "No live WebUI check" as a fact in its Checks, not among the questions, so the owner's answers never covered it; a side agent flagged it, and the owner chose one before commit 2. A live check can make its own case where the live data has none: a WebUI pointed at a copied backup, a failure put in by a temporary hook.

**workflow.2.writeplan.23**

*From the agent's notes, brought here on 2026-11-26:*

- **2.23 A suggested issue says how complex folding it in would be.** On #388 (2026-11-11) four out-of-scope findings were recommended as issues of their own; the owner asked "how complex to fold?" of each, and of one: "but that means one more issue in queue, if its simple to do now, and you have done the research already, we should do it". All four were folded ("fold it"); a fold that grows a commit past about 600 lines is a commit of its own (#388's 0.77.12). On #409 (2026-11-19): "how complex it is to fold?" and "whats the correct name? how complex to fold?", both folded, and "no issue needed for default values. if user ask for it, we add it." On #3 (2026-11-25): "how complex it is to fold. in the future, when you suggest new issue, always say how complex it is to fold." Each item's fold cost - lines, files, tests, where it lands - stands beside it, researched before "its own issue" is recommended. Nothing enters a plan without asking (2.14). On #453 (2026-11-27) a fold's size went to the owner as "at a rough guess about 30 to 40 lines of code plus checks; I haven't planned it yet"; the owner: "how complex is this change?" Read, it was about 15 to 25 lines over four files; built, after a plan review, 45 lines of code and 204 with its checks. A guess said to be one is still not the researched cost.

*Learned on #455, 2026-11-30:*

- **2.23 A fold offered as a notice fix changed what Send pastes.** #455's build review found a pick of a checkpoint gallery's own file in the Resources dialog told as another model's. Its fold was offered as "about 2 to 3 lines in `send.py`, plus one server check of about 20 lines"; the owner: "1 y 2 fold". Built, it made that pick the image's own in place of `pick_kind`'s answer, which three things read: the notice, what the paste keeps (Hires fix's checkpoint, the refiner, the VAE and text encoders) and the usual settings offered - 7 files, +70 −12. A side agent said so once it was staged, and the owner kept it. The live check then showed the old notice for that pick was "another file of the version", true for that image: the fold silences it, and the true "another version" and "another model" too. Asked whether to narrow it to images naming no checkpoint, the owner: "keep".

*Learned on #460, 2026-12-02:*

- **2.23 A fold asked about with no cost.** #460's round 3, question 5, asked of an older sync fault - a file whose version Civitai no longer lists, moved onto the model's first listed version since 72406a6 - "Its own issue (recommended), or folded?", with no cost. The owner, in the doc: "how expensive to fold. (new rule, i mentioned this before, saying again, when you ask me to make a new issue, tell me cost of fold, research first, ask then)". Researched, it was folded, and built as 0.91.7: 6 files, +398 −11, 23 checks.

**workflow.2.writeplan.24**

*From the agent's notes, brought here on 2026-11-26:*

- **2.24 Readings of a rule are traced from its value.** On #398 (2026-11-13) two readings of the NSFW filter's unticked mode were offered, both reading the card's level as a set. It is the largest of three numbers, its lower levels partly lost. A third reading (its highest level) and the rule's three earlier changes were found only after the owner: "now am i am not so trusting your judgement here, research again, double check your logic, use side agents if needed". A fresh agent, given the code and not the readings, found the same third reading and the history. Each input of the value is traced, its real shapes counted read-only, and every reading listed with what it does to concrete values; then the code, not the readings, goes to a fresh agent before the choice goes to the owner.

**workflow.2.writeplan.25**

*From the agent's notes, brought here on 2026-12-05:*

- **2.25 Scope words literal.** The owner's words for what a feature covers are taken as said. On #278 they asked for "any version of that model"; my R2 added a filter by base model on my own, and they asked "how was i not clear earlier". An unasked qualifier reads as not listening, and costs a round to undo. If a narrowing seems wise, raise it as a numbered question with its for/against - never write it into the plan as decided.
- **2.25 "All places", 2026-11-01 (#363):** "i want this to cover all places" was read as including the Civitai Browser's search filters (Include NSFW models, its SFW check); the owner: "i meant nsfw controls for library content, not civitai api calls. i know civitai api calls doesnt have that options." When a scope word could span the library and Civitai's search, ask which.

*Learned on #474, 2026-12-05:*

- **2.25 "At all" read as the issue's part.** While #474's plan was drafted, the owner wrote: "just a note, purpose here is to not to use civitiai website api at all". It was read as "none of the Paid and Early Access switch's parts may ask a website route"; the plan said so, left the prompts' route (`image.getGenerationData`) to #459, and was approved. After the 0.93.2 live check showed a gallery opened still asking that route, Civitai answering 403, the owner: "why we are calling this route still?" The reading was said, not asked; #459 was left for a session of its own.

**workflow.2.writeplan.26**

*Learned on #130, 2026-12-06:*

- **2.26 A cap that bounded nothing new.** #130's plan said, under what it costs, "a token map the server holds in memory (at most 50 entries, each 10 minutes)", and no question asked about it; three plan reviews passed it. The owner read it as a cap on downloads: "there cant be more than 50 downloads within 10mins?", then: "why is 50 limit though? it seems very arbitrary and unnessary". The 10-minute expiry already bounded the map, and the request-origin gate refuses the POST from another site's page, so a token is made only by a press of Save. The cap was removed in the server's commit, its check ("the 51st drops the oldest") replaced, and the change reported on the issue.

**workflow.2.writeplan.27**

*Learned on #485, 2026-12-09:*

- **2.27 "May be cut" was every choice.** #485's plan put the Uploaded button in the toolbar's 150 px rule and said "'Uploaded (Last ~1.5 years)' may be cut, which the probe measures", and three plan reviews passed it. The probe, run while building commit 4, found 107 px for the text and every choice wider: "Uploaded (Last ~30 days)" 157 px, "(Last ~12 months)" 176, even "(All time)" 120. Order's choices are cut too, all but Shuffled. The owner kept 150 px: "1 A, but open issue to custom widths for buttons based on window width" (#486).

### workflow.3.planreview - 3. Plan review

**workflow.3.planreview.1**

*Backs 3.1, 3.2, 3.3.*

- **A plan round is read by a fresh agent before it goes to the owner.**
  One agent, or two or more by "A sub-task goes to two agents or more where
  that is faster" below, handed the doc and pointed at the code and the AGENTS.md files -
  never the conversation, nor the plan's author's conclusions - looks for
  what the plan assumes without saying. What it finds is surveyed, and
  dealt with in the round's one write; the message to the owner names it,
  and the agent's cost. Side agents caught faults only after building:
  #259's "unchanged" reads moved into shared helpers, v37's check written
  as a subset, #269's planned check replaced (2026-11-02, after
  google/elephant-goldfish-model's "goldfish" reviewers; the plugin, which
  writes plans to local markdown, was not installed). One agent reading the
  whole plan, every AGENTS.md and the code took 160-235 k tokens, and the
  owner: "current speed is way too slow" (2026-11-07). Split, each is handed
  the doc exported to one file, the files and functions to read, about 30
  tool calls, a numbered list for its report, and the contract between the
  halves - a route's input and answer - so the seam is read from both sides:
  #406's two took 4 min 20 s and 5 min 53 s (144,551 and 174,344 tokens),
  12 findings each.

**workflow.3.planreview.2**

See workflow.3.planreview.1.

**workflow.3.planreview.3**

See workflow.3.planreview.1.

**workflow.3.planreview.4**

*Backs 3.4.*

- **A reviewer's fix is read for what it newly allows before it enters the
  plan.** #388's first plan review asked that the details panel take the
  grid's fresh copy of the open model after each reload, so a pin pressed
  on the card and in the panel would agree. It entered the plan, and with it
  an open count against the race that swap made. While building, a fresh
  card turned out to name the model's newest version: after a v2 arrived
  from a sync, Delete would have deleted v2 under a panel showing v1 - the
  fault #388 fixes. The owner: "i feel like we are adding patches on
  paches. how come we simply dont remember currently open model, version
  and file ids". The panel now keeps the copy it opened, and both mechanisms
  went (2026-11-11).
  And on #436 a build review asked that a refused download leave no empty
  folder behind. The fix removed folders it had made; about 40 lines that
  ran at the end of every download, it would have deleted a folder link
  whose drive was away (`model_manager/AGENTS.md`, "The environment"). It
  was replaced by making the folder later, at the first byte written:
  nothing is removed. Before code that cleans up, look for not making the
  thing (2026-11-24).

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **3.4, 3.6 From agent-review.nvim.** Its AGENTS.md (2026-11-25) holds two rules this file's plan review took: "When fixes start stacking on fixes, step back and look for the simpler model that removes the need for them", the lesson #388 learned here ("patches on paches", above); and "A condition the reviewer puts on a fix ('this still needs X') goes into the plan with it, or the plan says why not and the owner is told."

**workflow.3.planreview.5**

*From the agent's notes, brought here on 2026-11-26:*

- **3.5 Research before a round on unchecked facts.** On #232's commit 4 (2026-11-19) three rounds of questions rested on claims read from notice texts and partial reads; one was false (Send's notice said "the current choice is kept", and the code empties that slot). The owner: "loooks like we are going around and around. do better research first and then lets discuss. use an agent". One research agent then gave the fact base (312 k tokens, 12 min, probes run), and the round built on it was answered "ar all". The agent gets the questions, not the conclusions so far, and its report is saved (A.4).

**workflow.3.planreview.6**

See workflow.3.planreview.4.

**workflow.3.planreview.7**

See workflow.7.buildreview.6.

### workflow.4.ownersround - 4. The owner's round

**workflow.4.ownersround.1**

*Backs 4.1.*

- **A proposal needs an explicit yes.** "Go ahead?" answered by moving on to
  something else is not one; an implementation started on that was undone.

**workflow.4.ownersround.2**

*From the agent's notes, brought here on 2026-11-26:*

- **4.2 The owner answers in the doc, sometimes without a word in chat.** Any words count: "yes to all", "approved", "start implementing", or anything like it about a doc. #136's lost row, found on 7880 (2026-10-08), is told under 2.5. On 2026-10-14 the owner answered all six of #259 Plan 2's questions inline with "Y" and said nothing in chat; it showed only as a write's revision jumping from 16 to 34. On #425 (2026-11-14) "comment" and "responser" each meant "I answered in the doc's comment threads". The doc is read since the last revision (a Claude Doc's `read` with `sinceRev`), what changed is listed, anything the chat and the doc disagree on is flagged, and the build follows the doc.

See workflow.2.writeplan.5.

**workflow.4.ownersround.3**

*Backs 4.3.*

- **A plan doc is edited in place; each round of changes is one write.**
  The doc always holds the plan as it stands. What a round changes is
  changed where it stands - not struck, boxed or put in a tab - and the
  doc's Version history (its name menu) keeps every round and what it
  removed. A round's edits go in one update, made after the owner's last
  read: writes made back to back in one sitting showed as one item in the
  history, and one made after the owner's read as its own (#262,
  2026-10-27). A line under the byline names each round and what prompted
  it. Three other ways failed: highlights tagged by round, "still hard to
  understand and catch quickly" (#214, 2026-10-11); a tab per round, away
  from the words it changes; coloured boxes in the doc, tables to resize,
  and changes in a row each a box of their own (#262, 2026-10-26). The plan
  always ends with its questions, numbered, each with its recommendation
  and, once given, its answer beside it, so every open decision is in one
  place. A round that changes a decision rewords, in the same write, every
  question and draft line it makes stale: #214 part 6's R4 replaced watched
  folders with a Sync button, and left "watched folders" in two questions
  and "Add a folder" in the draft's steps until the owner asked.

**workflow.4.ownersround.4**

*From the agent's notes, brought here on 2026-11-26:*

- **4.4 Answers, then the Final tab, then one ask.** On #279 (2026-10-15) the answered questions were taken as the go-ahead, 0.59.3 built at once, and posting asked only at the commit. The owner: "why didnt you ask to post before and ask to start building". For #223 the same day the order had been right: "draft comment doc first", then "start building?" answered yes. On #355 (2026-10-27) the comment's text went to a scratch file; the owner: "lets always write final doc in new tab. as we did before." The Final tab holds what is posted, not a round.

See workflow.2.writeplan.2.

**workflow.4.ownersround.5**

See workflow.2.writeplan.2.

**workflow.4.ownersround.6**

*From the agent's notes, brought here on 2026-11-26:*

- **4.6 How a short answer reads.** On #217 (2026-10-16) the owner wrote "A" on question 4, which had no lettered options; asked which option it meant: "huh? i've responded to all questions". "AR" means as recommended, and on a question with lettered options a letter means that option (#365, 2026-10-29). "ar all" answers every open question as recommended (#427, 2026-11-21). "responded in doc, ar to all" covered the questions asked in chat in the same message too (#439, 2026-11-24); to "should I restart it, or will you?" the owner wrote "u", read as the agent, said so, and done.

### workflow.5.postbuild - 5. Post, then build

**workflow.5.postbuild.1**

*Backs 1.1, 5.1, 5.4, 5.5, 5.11.*

- **An approved plan goes on its issue.** Once a plan is approved to be
  built, it is posted as a comment on the related GitHub issue, so the
  issue keeps the record of what was decided. It is the doc as it stands,
  every answer applied - in markdown, its headings, tables and code kept,
  never flattened to plain text. Issues it depends on are created first and
  named at its top; follow-ups go under "Not in this issue" (#233, with
  #231 before it and #232 after, 2026-10-11). The repository is public:
  the comment holds no personal information - no one's name, email,
  account or user name - and a path in it starts inside a WebUI's folder
  (`models\ESRGAN`), the WebUI named in words ("Neo's own"), never a drive
  or the folder a WebUI is installed in. It is posted only once the owner
  has seen its text and said yes. Its text is written first into a tab of
  the plan doc of its own, named Final - the questions as a Decided list,
  no rounds line, no ports - and read there before posting; a second
  comment gets a tab too. On #355 it went to a scratch file, and the
  owner: "lets always write final doc in new tab. as we did before."
  (2026-10-27). A round of changes is still never a tab. A change to the
  plan found while building goes in a second comment, saying what
  changed - never an edit of the first (#179). Two issues folded into one plan get one comment, on
  the first: #197's for #198, #105's for #107. Work with no issue - a fix a
  check turned up - gets one before its plan is posted: 0.58.3's build began
  before #246 existed, and the owner asked "where's issue and plan in it?"
  (2026-10-12).

**workflow.5.postbuild.2**

*From the agent's notes, brought here on 2026-11-26:*

- **5.2, 5.3, 5.6, 5.11 The plan on its issue.** The owner asked for it on 2026-10-08: the plan's record belongs with the issue, and the repository is public. The comment is the doc as the owner saw it, in markdown, never flattened to plain text, taken from the doc itself, not retyped. Only the final plan: nothing the owner said goes in - no answers ("Yes"), no quotes of comments or chat, no "you asked" or "your answer"; an open question is resolved into the plan as a decision, and one whose answer would change the text goes back to the owner. No person's name, email, account or user name, home or user-folder path. A path is one inside a WebUI's folder, from that folder down (`models\ESRGAN`), the WebUI named in words ("Neo's own `models\ESRGAN`", "the original Forge's `models\Lora`"); never a drive, an install folder or anything above the WebUI (the owner, 2026-10-08, on #195's comment). The export's chips come out as text: the byline's mention becomes the owner's name - dropped, the date kept; "Recommended" becomes "Chosen", "(recommended)" "(chosen)"; the closing questions become a list of decisions; a line pointing at a question ("Question 3 asks about this") goes (#105, 2026-10-09). A change found while building goes in a second comment, never an edit of the first (#179: "post another comment with changes"). Two issues in one plan get one comment, on the first (#197 for #198, #105 for #107). The text is shown, said to be checked for personal information, and posted only on an explicit yes, every time, with `gh.exe issue comment <N> --repo therestlesscat/sd-webui-forge-model-manager --body-file <file>`, therestlesscat confirmed as the active account. On #248 (2026-10-13) the owner said "1 y" to building while posting was a separate question 2, unanswered; the build started, and the plan went up only after the commit. The owner: "final plan meant be posted before u start work. how did you miss that". The post's yes is asked in the same message as the build's; unanswered, it is asked again, and no code starts before the comment is up. On #363 (2026-11-01) build details that kept an old control's behaviour were offered as a second comment; the owner: "no need".

- **5.2 An issue number escaped by the export.** #451's build report (2026-11-26): the export wrote `- \#402` and `- \#452`; GitHub would have shown them as text, with no link. The backslashes were removed before posting.
- **5.2 A `<` escaped by the export.** #130's build notes (2026-12-06): the export wrote `task-\<id>.zip` inside a quoted notice, outside code; the backslash was removed before posting.

**workflow.5.postbuild.3**

See workflow.5.postbuild.2.

**workflow.5.postbuild.4**

*Backs 5.4, 6.12.*

- **Public text holds nothing of the owner's library.** An issue, a
  comment, a commit message, a changelog line: no model, version or image
  from it by id, name or file, and no prompt. A count is fine ("one
  library's 1,095 models"); an example is made up. A measurement of
  Civitai's API names no model either, the library's or not: the counts
  carry it. An issue on Civitai's `nsfw` parameter listed three of the
  library's LoRAs by id, one by name, as ones Civitai marks `minor`. The
  owner deleted it and it was written again without them. An edit is no
  removal: GitHub shows an issue's edits to anyone (2026-10-14). Test data is
  public text too: #441's headers file was staged with links to published
  LoRAs whose titles are explicit, seen and kept until a side agent said so.
  A fixture's sources have neutral names.

See workflow.5.postbuild.1.

**workflow.5.postbuild.5**

See workflow.5.postbuild.1.

**workflow.5.postbuild.6**

*From the agent's notes, brought here on 2026-11-26:*

- **5.6 A posted tab is named for its issue.** Right after #433 to #435 were filed from the 7870 performance doc's tabs (2026-11-22), the owner: "can you prefix tab names with issue id?" In the same turn as posting, each tab's name is set to start with its number: "#433 Select all and Queue for N", in place of "Issue: ...".

See workflow.5.postbuild.2.

**workflow.5.postbuild.7**

*Backs 2.18, 5.7, 5.10, 6.4, 6.5.*

- **A change lands as commits of 200 to 400 lines, tests included, each a
  part that works on its own.** The plan lists them in build order - each
  part, its files, its checks, its rough size and its version - and what a
  part needs built first (a route before the page that reads it). Each is
  built, `--all` run and its checks proven on the code before it, and
  committed on the owner's yes before the next is started. A part over about
  600 lines says in the plan why it cannot be cut further, and the owner
  decides. A commit's size is read from the staged diff when it is asked
  for, not from the plan: #357's commit 4 was planned at 250 to 350 lines
  and was 650 (+611 −39) at the ask - the build review's fixes, a notice
  for a failed save and an older fault folded in, each with its checks, 372
  of the lines - and the ask did not say so; noticed after the commit, the
  owner accepted it. Over about 600, the ask says so and why, for the owner
  to decide. A change that moves or renames without changing what anything
  does is a commit of its own. A round found while building - a review's
  fixes, a redesign - is planned as commits too. #377 (0.74.0) was built as
  one: its first round alone was over 2,000 lines, then a redesign, a
  review's fixes and a live check's were staged on top, and nothing kept the
  code between them, so it could not be split after - one commit of 61
  files, +3,535 -791 (2026-11-03). The size follows Google's guidance on
  small changes ("100 lines is usually a reasonable size … 1000 lines is
  usually too large"), widened for this project's checks: 1,482 of those
  3,535 lines.

**workflow.5.postbuild.8**

*Backs 2.19, 5.8.*

- **An approved check is never weakened in code.** v37's plan said the
  files each image used must come out of the migration the same set as
  `generation_files`; it was written as a subset - every old row found,
  extra ones let through - without asking, and a side agent caught it. It was
  put back to equality on the owner's yes. A check in an approved plan is
  changed only by going back with a question, like any other part of it.
  Nor replaced: #269's plan named a check the page cannot run - a tab
  switched off and on in one page, which comes back only in a new page
  (`javascript/AGENTS.md`) - and another was built in its place without
  asking; a side agent flagged it, and the owner approved it after
  (2026-10-28). A planned check is read against the rules of what it drives
  before the plan goes out.

*Learned on #437, 2026-11-30:*

- **5.8 A planned check built as another.** Commit 2's (0.89.1) plan checked a card under Only with Show pressed while the page streams; the check built pressed Show after the stream had ended. The build review's break - each card marked by the switch as it arrived, not by the search's part - passed it, as did one marking the cards of a `version:` lookup or a draw, whose guard's fixture had no paid version to mark. Rebuilt as planned - the stream held before its card, Show pressed, then released - and the fixture given a paid older version, each failed its break.

**workflow.5.postbuild.9**

*From the agent's notes, brought here on 2026-11-26:*

- **5.9 Say whether a problem is new or older.** On 2026-10-06 the owner asked "is that the behavior before too" of queued downloads forgotten by a restart: they dated from 7a01e81 (0.43.0), not the work in hand, and became #187. The history is checked (`git log -S`, `git diff <tag> HEAD -- <file>`) and what it showed is said. On #229 (2026-10-16) the sync's bar sat at 100% while the new lookups ran; asked whether to fix it there or file it: "this problem came with this work right, if so, fold it"; the older phases with the same gap became #286. On #299 (2026-10-18) the canvas fix also fixed Forge's own Send to img2img, broken since 0.56.0: "if we are addressing the bug, no need to open an another issue"; the changelog and the issue comment say the older bug is fixed.

*Learned on #315, 2026-11-30:*

- **5.9 A behaviour is dated by its diff.** #315's commit 4 (2026-11-30): its plan reviewer dated the false "Could not send generated image" error on a checkpoint stop to 0.58.1 at the latest; it was moved to 0.40.0 from `git log -S` on the error line, which came in with the Generations tab (6ff8909), when a missing checkpoint was only a notice and the send went on. The build review read f57ab90's diff, which adds the stop, and the posted plan needed a correction comment.

*Learned on #488, 2026-12-09:*

- **5.9 A fold of an older bug still gets its own issue.** A Civitai mode bug was found after #480's commit, older than it (0.92.9): an image Civitai has no generation data for, asked by its id, was drawn with its Send enabled. The owner: "no fold it as new commit, this is simple 2 line change is it not?". Its plan was then drafted as a second comment on #480, as this rule's "unless the owner folds it in" read. Asked to post it there: "dont post it on 480, create new issue and post it there". It became #488, its plan posted on it and its commit saying "Fixes #488".

See workflow.2.writeplan.14.

**workflow.5.postbuild.10**

See workflow.5.postbuild.7.

**workflow.5.postbuild.11**

See workflow.5.postbuild.1, workflow.5.postbuild.2.

**workflow.5.postbuild.12**

*From the agent's notes, brought here on 2026-11-26:*

- **5.12 What "I'm away, proceed" covers.** On #408 (2026-11-09): "here on now, i am afk, you can proceed with all changes needed for this issue. you are allowed to use 7860 7870 7880 for testing. only stop to ask if its absolutely needed". It covered building the approved plan's commits, each with its build review; local commits and tags; and live checks on the named ports, the live database still read-only. Posting on GitHub, filing issues and pushing waited. Two review fixes that changed reading rules the plan stated were reported among the fixes; a side agent flagged them, and the owner then said yes to both. On #415 (2026-11-11): "after this, proceed to next commit. i'm afk. dont restart 7870"; the commit under review was made, the next built, reviewed and staged, and stopped before committing, as it carried 0.78.1's README and release-note text; no browser check ran until the owner asked ("run the 7880 live check"). Since the localpr review (2026-11-13), a commit waits for it, away or not (the owner, 2026-11-26).

**workflow.5.postbuild.13**

*From the agent's notes, brought here on 2026-11-26:*

- **5.13 A status question is about the plan.** On #396 (2026-11-18), asked "have we finished other issues found too?", the answer was a table of everything found, a new ControlNet case and two questions. The owner: "i dont know about controlnet issue, im asking about what we discussed in plan which we'll fix now. there was one thing which needed to repro after fixing 396, is that fixed?" They meant the copy-name fault whose repro had to wait for the `.name` fix.

**workflow.5.postbuild.14**

See workflow.8.ownersreview.1.

**workflow.5.postbuild.15**

*From the agent's notes, brought here on 2026-11-26:*

- **5.15 A gap a live check lists is covered or asked about.** On #241 (2026-10-29) three gaps were listed after the 7880 check; the owner: "test 1 and 3 not covered". Batch count 3 was then pressed on 7880, and the original Forge tested on a fresh database. A gap listed and left reads as done; the owner checks the list.
- **5.15 After the last commit it covers is built.** On #130 (2026-12-06) the owner chose the live check "once, before commit 4". Its setup on 7880 began with commit 4 not yet built; the owner: "wait, do commit 4 first and do live check". Commit 4 was built and staged, then the check ran.

See workflow.2.writeplan.22.

**workflow.5.postbuild.16**

*From the agent's notes, brought here on 2026-11-26:*

- **5.16 Public comments stay factual.** The draft summary for #214 opened "Thanks for the kind words, and for these suggestions."; the owner: "remove 'Thanks for the kind words, and for these suggestions.', change reset accordingly" (2026-10-11).

**workflow.5.postbuild.17**

*From the agent's notes, brought here on 2026-11-26:*

- **5.17 Test steps the owner can run.** On #418 (2026-11-12), asked "what should i check in 7880", the agent described its own procedure and setup in prose; the owner opened the model with the drive already put back, saw no line ("what line"), then: "what are you saying?? give me clear instructions to test it, and what lora??". The numbered steps with commands that followed were what they could use. On #232 (2026-11-19) a step that said "tick Show unusable prompts" gave no reason, and the dropped Fill notice surfaced only through the owner's question.

*Learned on #460, 2026-12-02:*

- **5.17 An outcome predicted, not read.** #460's steps for the owner's check on their own WebUI said a checkpoint's version would read Download after the change; it read Already Owned. The owner: "on #9 [a checkpoint's version] still show Already Owned". Its AutoV3 equals the version's listed file - the same weights, another header - and the agreed rule keeps a file id that matches by any kind; the steps had been written without reading which kinds each file matched. The next reply said another file's AutoV1 matched "two other models' files"; read, both were versions of its own model.

**workflow.5.postbuild.18**

See workflow.6.preparecommit.3.

### workflow.6.preparecommit - 6. Prepare the commit

**workflow.6.preparecommit.1**

*Backs 6.1, 6.2, 6.3, 8.5.*

- **A commit is prepared at each logical checkpoint, and made only on the
  owner's yes.** Prepared means `--all` passed, in its own call ("Testing");
  the version bumped if a user can see the change ("Versions"); and a message
  that says what was wrong, its numbers read from the staged diff
  ("Conventions"). Then ask. Never commit without asking.

*Backs 6.1.*

- **Read the run's result before committing.** A commit chained after the
  run with `;` went in over "1 failed", and which suite could not be
  recovered. The runner now names failing suites in its last line and keeps
  their output in `tests/work/last_failures.log`.

**workflow.6.preparecommit.2**

See workflow.6.preparecommit.1.

**workflow.6.preparecommit.3**

*Backs 5.18, 6.3.*

- A commit message says what was wrong and what it now does, with the numbers
  that justify it - counted from the diff, not remembered: two messages in the
  0.44 round said 219 lines for 147 and 27 handlers for 28, and had to be
  amended. Stage, read `git diff --cached --shortstat`, then write the number:
  in the 0.48 round three more were amended - +603 for +753, +519 for +512,
  and "26 new checks" added up from memory. And a message - or a changelog
  line - states only what was seen: "wrapped line after line" was never
  looked at, and was taken out; 0.65.0's changelog first said the old Send
  made Generate "inpaint with a canvas out of sight", read in the code, never
  seen, until a side agent caught it before the commit. So is a count of what
  a review found: 0.74.0's message first said two reviews "found eight
  faults", each fixed; their reports said six (five fixed, one kept) and
  four. Amended before the push, the issue's comment corrected by a
  follow-up. So does a plan posted on its issue: its checks are said as
  planned. #427's comment ended "Verified in a running WebUI by opening the
  settings window from each tab's ⚙ after a restart" before the build
  began; a side agent flagged it, and a second comment reported the check
  once the owner had run it (2026-11-21).

*Learned on the AGENTS.md split, 2026-11-26:*

- **6.3 Every number printed first.** The split's last message gave "46,983" for AGENTS.md's size, never read; it was caught before the commit, and HEAD's was 47,186. The same message, committed as fec868b, said "twenty" rule lines and "fourteen smaller facts" got back what they had dropped; counted after, they were 19 and 13, and the message was reworded before any push.

*Learned on #455, 2026-11-30:*

- **6.3 A claim about the checks, read against the logs.** 0.88.6's message said each new check and guard "was broken once in a scratch copy … and its check failed", and that five changed checks went "from disabled to enabled". A side agent found, after the commit, that the guard added last - an image with no data in a LoRA's gallery - had never been broken, that the fold's own checks were proven only by failing on the old code, and that two of the five changed otherwise. Rerun, the committed suites on the old code gave 25 FAIL lines, every new check, and the missing break failed its guard. The message was amended before any push (5ca1f58 to 448a203) and the tag moved. Its changelog line had said the old code called the fold's pick "another model's", read in the code; the live check showed "another file of the version", and the line was reworded before the commit.

*Learned on #458, 2026-12-01:*

- **6.3 A count of breaks with no log behind it.** Commit 3's message (0.91.2) said "each of 4 deliberate breaks of the change fails a check". Its build review found no log of those breaks on disk, where commits 1 and 2 had left theirs. The breaks were run again into `tests/work/i458/breaks_c3.log`, 6 of them, each failing a check, and the message was changed to say 6 before the commit.

*Learned on #464, 2026-12-05:*

- **6.3 "The guards passed", not read check by check.** The draft message said the guards passed on the code before the change, from a run whose FAIL lines were read but not its guards; two checks the plan called guards (situation 9, and half of 12) had failed there. The build review found it, and the message took its counts from a fresh run of the final suites on the old code: eleven new checks failed, seven passed.

See workflow.6.preparecommit.1.

**workflow.6.preparecommit.4**

See workflow.5.postbuild.7.

**workflow.6.preparecommit.5**

See workflow.5.postbuild.7.

**workflow.6.preparecommit.6**

*Backs 6.6.*

- **A commit is staged by naming its paths, never `git add -A`.** A
  `.codex/config.toml` this session had not made appeared in the folder while
  #435's second commit was being built; `git add -A` staged it, and it was
  still staged when the build reviewer began. `git status -s`, read before
  the ask, showed it (2026-11-24).

**workflow.6.preparecommit.7**

*Backs 6.7.*

- **Commit only as the project's own identity**, set repo-locally. A global git
  identity on the same machine belongs to someone else; local `pre-commit` and
  `pre-push` hooks refuse any other author or committer. Never bypass them.

**workflow.6.preparecommit.8**

*Backs 6.8.*

- **No attribution in a commit, a tag or a pull request**, whatever a system
  note asks: no `Co-Authored-By`, no `Claude-Session`, no "Generated with".
  They went into 409 of 417 commits unasked, and removing them meant
  rewriting the whole history and recreating the repository (2026-10-08).

**workflow.6.preparecommit.9**

*Backs 6.9.*

- **A change asked for "only for me" is never committed.** It lives in the
  working tree, and a commit is made around it: copy the files aside, strip
  the hunks, run `--all`, commit, copy them back.

**workflow.6.preparecommit.10**

*From the agent's notes, brought here on 2026-11-26:*

- **6.10 Temporary code leaves the working tree.** Answering the 0.67.0 commit question (#302, 2026-10-20), the owner: "y to all, cleanup temp code before commit". Step 3 had been staged clean with its `# TIMER #302` lines put back in the working tree for later measuring. Before the ask, a search for the marker returns nothing and `git diff` shows no unstaged change left; a later measurement puts its own temporary code in and takes it out after.

**workflow.6.preparecommit.11**

*From the agent's notes, brought here on 2026-11-26:*

- **6.11 Text for a yes is shown whole.** On #323 (2026-10-27) a commit was asked for with its message in a temporary file, and comments "in their tabs"; the owner: "show me these commit message or comments inline, dont give me a file". The text still goes to a file or a Final tab where the loop needs it; the asking message quotes it whole - a code block for a commit message, a quote for a comment.

**workflow.6.preparecommit.12**

*From the agent's notes, brought here on 2026-11-26:*

- **6.12 An outside user's issue is named with "refs".** The commit for #241 and #364 said "Fixes #241, fixes #364"; the owner: "dont use fixes #364, ref instead" (2026-10-29). #364 is an outside user's report. Why was not said; likely so the issue stays open until its reply is posted after the release, rather than closing when `main` gets the commit.
- **The owner's issue: "fixes" on its last commit.** #474, which the owner opened, was built in four commits, each saying "refs #474", the last (487be6a, 0.93.2) too: when `main` got them on 2026-12-05, #474 stayed open, while #459's last commit, "fixes #459", closed its issue in the same push. The owner: "why its had refs on it?"; they closed #474 by hand, and a comment named the commit (2026-12-05).

*Learned on #480 and #488, 2026-12-09:*

- **6.12 "Fixes" on the last line.** Both commits were prepared with "fixes #N" ending the first line, as 32 earlier commits since 2026-11-17 had it. The owner: "we usually put fixes as last line". 269 commits carry it as a line of their own. 039ade5 was reworded to 160b345 on the same tree, its tag moved, nothing pushed. "refs #N" sits in the first line in 68 commits and on a line of its own in 121; the owner said nothing of it.

See workflow.5.postbuild.4.

**workflow.6.preparecommit.13**

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **6.13 From agent-review.nvim.** There, one `git stash`, run to drop a test file, held the whole staged group, which came back identical only by luck. Here, `git stash push -- <paths>` once wrote conflict markers into 3 files (`BACKGROUND.md`, env.8). The rule names the commands that discard or set files aside, not every `reset`: rewording unpushed commits ends with `git reset --keep <new tip>`, which refuses when the working tree would be overwritten (a side agent's note, 2026-11-26). Files are set aside with `cp` into `tests/work/`.

**workflow.6.preparecommit.14**

*Learned on #456, 2026-11-30:*

- **6.14 A commit put ahead moves the build.** 0.88.5 was prepared as build 832, `git rev-list --count HEAD` plus one at the time. A one-line fix of the agents checker (badc59c) was then committed ahead of it, and 0.88.5 went in as the 833rd commit, its `version.json` and changelog line still saying 832; `version_test` passes on any number the two files share. It was found after the commit, and amended to 833 on the owner's "y" (0c4be6e), its tag moved, nothing pushed.

**workflow.6.preparecommit.15**

*Learned on #168, 2026-12-06:*

- **6.15 A message for a yes outlives the session.** Commit 8's message (0.96.7) was written to the session's scratchpad and quoted to the owner whole. By the owner's yes the session had restarted and the file was gone: `git commit -F` answered "could not read log file", and the memory note, updated in the same call, already said commit 8 was done. The message was written again, word for word as quoted, under `tests/work/i168/`, and committed (c03afa6).

### workflow.7.buildreview - 7. Build review

**workflow.7.buildreview.1**

*Backs 7.1, 7.2, 7.3, 7.4, 7.5.*

- **A build is read against its plan by a fresh agent before the commit.**
  Once `--all` passes, one agent is handed the plan as posted - the Final
  tab, and any later comment on its issue - and the staged diff, never the
  conversation, and reads each against the other: what the plan calls
  unchanged, what it names as a check, a rule it keeps. What it finds is
  surveyed and fixed in the same commit, and the commit is asked for with
  what it found and its cost. A fix whose plan doc the owner waived is read
  against the plan as agreed in chat (above). Every such fault in this file was caught
  by a side agent asked for by chance: #259's moved reads, v37's subset
  check, #269's replaced check, #287's rule changed mid-build (2026-11-02).
  Two or more read it at once, split by halves or by question (against the
  plan; what it reads and writes), by "A sub-task goes to two agents or more
  where that is faster" below - the owner: "make it the default"
  (2026-11-07), when two halves or about 400 lines of diff were the measure. #406's commit 2,
  split by question, took 140,414 and 138,027 tokens, under 4 minutes each;
  #408's five took 131,667 to 174,794 tokens, 4 min 36 s to 7 min 7 s.
  Asked first, with the cost, as any two agents are.
  Fresh is a new agent for each commit: one resumed from the commit before
  knows it. #434's second commit went to the first's reviewer, read into "1
  reviewer for both commits"; the owner: "dont you have to run code review
  on 2 commits?" A fresh agent then read both together and found that the
  gain had been told too widely (2026-11-24).
  The reviewer runs breaks as well as reading, in a scratch copy. Both of
  #439's first build reviews were reading only ("inspection-only"), and
  passed a suite whose label could be taken off every checkpoint found by its
  hash with no check failing. 0.83.1's reviewer, told it could break code,
  found by a break that its late-answer guard missed one (2026-11-24).

*From the owner, on this file's plan, 2026-11-26:*

- **7.1, 7.2 Two of this file's plan decisions changed what the bullet above says.** Decision 14: a commit is prepared - version, changelog, message - before its build review, so the reviewer reads them too; the bullet's "once --all passes" fixed no order. Decision 12: a build review splits by A.1's measure, when one agent would take over about 7 minutes, not at two halves or about 400 lines of diff: of 15 batches run side by side, two short commit reviews waited longer split than one agent would have, 0.7 and 0.9 times (the first bullet under A).

**workflow.7.buildreview.2**

See workflow.7.buildreview.1.

**workflow.7.buildreview.3**

See workflow.7.buildreview.1.

**workflow.7.buildreview.4**

See workflow.7.buildreview.1.

**workflow.7.buildreview.5**

See workflow.7.buildreview.1.

**workflow.7.buildreview.6**

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **3.7, 7.6 One review, and its fixes go to the owner.** agent-review.nvim's AGENTS.md sent a fix made after a build review back through a fresh review, until a round changed no code. The owner, of what it did there: "that repo had issue where it was keep doing agent review after another where agent suggest something, it make the change and then send it back to agent again, i think one time it went around 4 times before i stopped it, and that is excessive to say the least. so, though it may sound correct, doesnt meant works practically." (2026-11-26). Of that rule, only its last line was taken, into 7.6: the ask names what no agent has read.

**workflow.7.buildreview.7**

*Learned on the AGENTS.md split, 2026-11-26:*

- **7.7 One review at the end, by the owner's waiver.** For the split of the root AGENTS.md the owner: "we wont do agent review for each commit, when all done, we will review all commits with a agent". Nine commits each went through the owner's localpr review with no comments; the end review - one agent, 191,797 tokens, 7 min 5 s - found 19 rule lines to fix and two gaps in the checker, all fixed in one more commit.

**workflow.7.buildreview.8**

*Learned on #402, 2026-11-27:*

- **7.8 A break is named by what it does.** Commit 1's ask said its guards failed on "B4, B8, B9 and B11 in my runs; B1, B2 and B3 in the reviewer's" - two numberings, one from a break script (`tests/work/i402/breaks1.py`), one from the build review's report - and commit 2's progress lines cited C1 to C13 and G1 to G3. The owner: "what are you referring to as Gx and Cn? i am seeing these a lot and leaves me confused", then "but where are they defined, how am i to know what you are talking about?" The labels had been defined only in those files. The asks after named each break by what it did - "the Send line counts the stand-in as the image's own checkpoint" - with the check that caught it.

**workflow.7.buildreview.9**

*Learned on #471, 2026-12-03:*

- **7.9 Documentation offers the end review.** #471 rewrote the README in six commits. Commits 1 to 3 each had a build review - 1 min 41 s, 6 min 25 s and 4 min 19 s - and the owner's agent-review. The owner, mid-way: "u write so less for taking so much time for everything, i thought this would be fast, but we are going on snake speed", and on the offer of 7.7: "y fast, finish everything, and then review. stop current reviewer". The end review of commits 4 to 6, one agent, 164,050 tokens, 4 min 17 s, found one fact lost and nine smaller points. The three commits stayed apart: 5 and 6 were built in the working tree over commit 4 staged, and an end fix of commit 4 went into the index with `git update-index --cacheinfo`.

### workflow.8.ownersreview - 8. The owner's review in agent-review

*From the owner, 2026-11-28:*

- **8 agent-review in place of localpr.** The owner, starting #361's builds: "note, we will be using /agent-review:review now on, no more localpr" (2026-11-28). It was typed for each of 0.87.1 to 0.87.6, six reviews, each finished with no comments and each followed by the ask for the commit's yes. The entries below are localpr's, kept as the history of 8.2 and 8.4.

**workflow.8.ownersreview.1**

*Backs 5.14, 8.1, 8.2, 8.3.*

- **The owner reviews the change in localpr before it is committed.** Once
  it is prepared - and its build review and any planned live check are done
  - the `localpr` plugin's review (`/localpr:review`) is opened on the
  uncommitted change, and the commit is asked for only after the owner
  finishes it there. Its `--check` is read against `git diff --cached
  --shortstat` first: on a tree already committed it shows 0 files, as
  #333's first review did, opened after its commit (2026-11-13). Each
  comment gets a reply on the page; a fix goes back through `--all`, and the
  ask names what the review changed.

**workflow.8.ownersreview.2**

*From the agent's notes, brought here on 2026-11-26:*

- **8.2, 8.4 The owner types the review; a finished review is not the yes.** The owner, 2026-11-13, after installing the plugin: "after you are done with a commit, before you make the commit, i want to do a localpr review, only after i'm done with review, you can make the commit". The first launch (#333) came after the commit, on `--base HEAD~1`, as the tree was already clean. The skill is `disable-model-invocation: true` (2026-11-17): the agent runs `localpr.py . --check`, compares its counts with `git diff --cached --shortstat` (or `HEAD`), and asks the owner to type `/localpr:review`. On #439 (2026-11-24) 0.83.1's page was started unasked; nobody had it open, and it stopped after 5 minutes (21:33 to 21:38); the owner typed `/localpr:review` two minutes later. A finished review with 0 comments is not the commit's yes: asked, the owner said "y". A page that stops without Finish review is no review; a commit already made is reviewed with `--base HEAD~1`.

*Learned on #437, 2026-11-30 and 2026-12-01:*

- **8.2 The session started before the owner's command.** Twice in #437 - for commit 2 (0.89.1) and commit 4 (0.89.3), each prepared and the owner waiting - `agent-review start` was run before the owner had typed `/agent-review:review`; each time the ask said so with the `OPEN` line, and no Neovim had opened it. Commits 3 and 5 were started on the owner's command, as 8.2 says.

See workflow.8.ownersreview.1.

**workflow.8.ownersreview.3**

See workflow.8.ownersreview.1.

**workflow.8.ownersreview.4**

See workflow.8.ownersreview.2.

**workflow.8.ownersreview.5**

See workflow.6.preparecommit.1.

**workflow.8.ownersreview.6**

*Learned on #455, 2026-11-30:*

- **8.6 One part of a change, reviewed alone.** Deciding the fold, the owner: "to decide, can you stage only changes of fold so i can review it?" The fold's lines sat inside #455's own (its changelog line's last sentence, a helper beside #455's), so HEAD plus the fold alone could not be staged. `agent-review start --base` on a base holding #455 without the fold showed all 14 files (merge-base 31187b3); the side worktree showed the fold's 7 files, +70 −12.

**workflow.8.ownersreview.7**

*Learned on #458, 2026-12-01:*

- **8.7 A yes before the review.** Commit 1's ask (0.91.0) said "Questions, after your agent-review: 1. Commit 1 with this message, and tag it v0.91.0?", and the owner answered "y y" before any review had started. It was committed as 3e8b01e; the owner then asked "lets review it", and the review ran on the commit already made, with `--base HEAD~1`. Commits 2 and 3 were asked for only after the review's finish.

**workflow.8.ownersreview.8**

*Learned on #472, 2026-12-03:*

- **8.8 A yes inside the review.** The request for the review gave the `OPEN` line and no commit message; the message sat in `tests/work/i472/commit-msg.txt`. The owner finished the review with the final comment "commit", and 4482081 was committed with a message the owner had not read. It was quoted only after the commit.

### workflow.9.afterlastcommit - 9. After the last commit

**workflow.9.afterlastcommit.1**

*Backs 9.1.*

- **Push only when asked.** The repository is public, so a push publishes.
  "Push to dev/main" means both branches and every tag ("Branches").

*From the agent's notes, brought here on 2026-11-26:*

- **9.1 A push is asked for in so many words.** On 2026-09-24 a push followed a plain "lets commit"; the owner: "btw never push unless i ask". The repository is public, so a push publishes.

**workflow.9.afterlastcommit.2**

*From the agent's notes, brought here on 2026-11-26:*

- **9.2 The release is the owner's.** The owner, 2026-10-28: "on release, i have to spend time on webui to feel that they are ready. i am short with time, and i will fix issues while i can. trying different things take time, when i do, i will release". A release proposed as the next step was set aside for issue work. What waits is said in one line at most; `rc` is pushed when asked.

**workflow.9.afterlastcommit.3**

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **9.3 Learnings, written out for Codex too.** agent-review.nvim's AGENTS.md makes learnings the loop's last step and spells the procedure out, so Codex, which never sees this repository's local `/learnings` skill (`.claude/` is git-ignored), can follow it. The skill here has run the same steps since 2026-10-04.

**workflow.9.afterlastcommit.4**

*From the owner, on this file's plan, 2026-11-26:*

- **9.4 Changes to the loop go here, never to memory.** The owner, 2026-11-26, while this file was planned: "i think we should mention new rule for workflow saying all changes to workflow goes to workflow.md, never to memory". The plan behind this file had found 29 memory notes holding rules of the loop that no AGENTS.md held, so Codex and other sessions never saw them.

**workflow.9.afterlastcommit.5**

*From the owner, during #470, 2026-12-07:*

- **9.5 Learnings after the last commit, not mid-plan.** During #470, 9
  replies proposed `/learnings`, 8 of them before the plan's last commit, to
  make room in a long session. The owner declined each time - "continue",
  "lets continue this session, whats next", "no, start 7 now" - and then
  asked: "then we do that now, why's youn suggest learnings in mid plan?"

### workflow.A.agents - A. Agents in the loop

**workflow.A.agents.1**

*Backs A.1.*

- **A sub-task goes to two agents or more where that is faster - asked
  first.** An agent's own time is about 76 s to start, 3.7 s a turn and 6.5
  s per 1,000 tokens it writes, thinking included; its tools take about a
  tenth of it (115 runs of 108 agents, fit R² 0.86, 2026-11-10). Agents side
  by side are waited on for the slowest, and each pays the start and any
  reading the others do as well. So a survey, an analysis or a review is
  split - by area, by half, by question, any way that divides it - when one
  agent would take over about 7 minutes and the parts read mostly different
  things, in about equal shares. Under that it runs as one agent, and the
  message says so, with why. How long one agent would take is judged from
  past runs of the kind: a plan or commit review 4 to 8 minutes, a path of
  the whole analysis 20 to 35. Of 15 batches run side by side, the 10 whose
  one agent was estimated at over 7.5 minutes waited 1.3 to 2.6 times less;
  of the 5 at 7.5 minutes or under, two short commit reviews waited longer
  than one agent would have (0.7 and 0.9 times), and the rest 1.0 to 1.8
  times less. #408's plan review (one agent,
  168,079 tokens, 7 min 37 s) and its survey of other tools' image formats
  each ran as one agent, though both split; the owner: "i want to use 2+
  agents for sub tasks to save time in future" (2026-11-08), and, asking
  for this measure: "split to 2+ agents when possible ... multiple not
  necessarily means faster. so, we need to have base for this" (2026-11-10).
  Scripts and data: `tests/work/agent-timing/`.

**workflow.A.agents.2**

*Backs A.2.*

- **Two agents or more: ask first, with the reason and the cost.** Before
  starting or resuming two or more agents for one step - side agents, a
  fan-out, a workflow - say what each will do, why it needs an agent of its
  own rather than this session, and each one's projected token cost; start
  them on the owner's yes, which covers that step alone. A projection is taken from what agents of the
  kind cost before. On #272 (2026-10-14) five agents read one suite each,
  then were resumed to build them, and the owner heard of each round only
  once it had started: the reading cost 131-238 k tokens an agent, 0.98 M
  in all; the building 144-307 k, 1.22 M in all. A read-only analysis by
  xhigh agents, one path of 7 to 25 files each, cost 270-480 k tokens an
  agent, about 7.5 M over 20 runs (2026-11-03).

**workflow.A.agents.3**

*Backs A.3.*

- **Agents at once each get a folder of their own** under the scratchpad. On
  #272 two wrote `hooks.mjs` at its root, and one's proof runs used the
  other's breaks until it noticed and ran them again.

**workflow.A.agents.4**

*Backs A.4.*

- **An agent's report is saved whole the moment it arrives.** A subagent
  cannot write a report file; its report is its final message, and the
  session's own context is later summarised. The 2026-11-03 analysis's 19
  path docs were written as condensed rewrites, and the reports were kept
  nowhere until the owner: "its okay to have summary, but loss of
  information is unacceptable". Each was then pulled from its agent's
  transcript into `tests/work/`, and added to its doc as a tab of its own.
  A summary goes beside a report, never in its place.

**workflow.A.agents.5**

*Backs A.5.*

- **A security review is briefed as a defensive one:** each weakness by its
  class and place, no steps of an attack. The analysis's security path ran
  twice: a safety filter withheld the first run's write-up, 372 k tokens
  lost, and the rerun so briefed delivered.

**workflow.A.agents.6**

*From agent-review.nvim's AGENTS.md, and the owner, 2026-11-26:*

- **A.6 From agent-review.nvim.** There, one reviewer ran `pkill -f` on a pattern after its own command hung.
