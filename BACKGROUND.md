# Where the root AGENTS.md's rules come from

Each entry below is a bullet of the root `AGENTS.md` as it stood until
2026-11-26, word for word, under the number of the rule line it backs
there. "This file" in one is that file, and a section named in quotes
with no file is one of its sections. Nothing loads this file: a rule's
number leads here.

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
