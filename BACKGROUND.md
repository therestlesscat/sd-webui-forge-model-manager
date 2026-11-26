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
