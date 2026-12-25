# `tests/live/`: a check on a running WebUI

The rules for a live check, and for what one does to a WebUI. No code sits in
this folder, so nothing loads this file by itself: the root `AGENTS.md`'s
live.9 says when to read it. The rules keep their numbers from the root, and
their cases are in `BACKGROUND.md` under them. Ask before every Playwright
test (live.8).

## Proving a change

- **prove.4** **A live check uses a case only the new code handles**: the
  image, the file, the setting the old code gets wrong, as a suite's check has
  to fail on the old code. A live check that does not reproduce the failure
  shows the change runs, not that it fixes: say so in the commit, and ask for
  the observation that would settle it.
- **prove.5** **A live check reads that what it tests ran, and ends with the
  query that found the bug**, over the whole library, not only the new rows. A
  fix of a race says in the console when it acted, and a run counts only with
  that line.
- **prove.8** **A file Civitai should not know has a byte changed inside
  AutoV1's window.** AutoV1 hashes the 64 KB at 1 MB (`hashing.py`), and
  Civitai is asked with it when the SHA-256 misses, so a byte appended is
  still found: flip one at `0x100010`, in a file over 1.1 MB.
- **prove.9** **Reproduce the slow case.** A check of a load limit holds the
  answers - each Civitai answer held 2 s in the test browser (`page.route`) -
  as a run with copies ready shows no load; the count in flight is weighed
  before the times.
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
- **prove.20** **A live check runs in the WebUI the bug was seen in**: for the
  original Forge, its Python 3.10 and detector on 7860, not only Neo's 7880.
- **prove.26** **A live check says what it did not press.** A check of a
  refusal needs something refused, and a refusal is tried in each order.
- **prove.27** **Opening a model's gallery can write to the database**: its
  page is fetched from Civitai and stored first when fewer than a page of
  images are stored and Civitai has more (`gallery_page`, `api/images.py`). A
  read-only live check opens a version with a page stored - as many as that
  WebUI's Civitai images per page says (`model_manager_mm_images_per_page`,
  100 by default, read in its `config.json`), as a version can hold fewer -
  and presses no Load More.
- **prove.28** **So can opening a Resources dialog**: its hash lookups go
  through `/model-manager/resolve-hashes`, which keeps each answer in
  `resource_hashes`. A live check that must write nothing opens dialogs whose
  hashes are already answered, or says it wrote them.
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
  what to put back. During a queued run - `/model-manager/queue/status`
  answers `running` - neither `config.json` nor
  `/model-manager/forge-modules/current` says what Forge holds: the runner
  hands Forge the task's checkpoint and modules at each call, unsaved, so
  `config.json` holds whichever was saved last, and `forge-modules/current`
  answers the selection the run found (`forge_host.selected`, #168);
  ui-options' `checkpoint_pick.checkpoint` names the checkpoint Forge holds. A
  Send's checkpoint press then writes the image's over the run's (Neo's
  `_load_presets`, saved): a live check that sends reads the queue's status
  first, and waits for the run or asks.
- **prove.36** **Sync images saves its dialog's folder ticks at Start, and
  only then** (`api/generations.py`, `model_manager_image_folders_off`): a
  live check that ticks only its own folder leaves every other folder
  unticked in `config.json` until a later Start; ticking them back and
  pressing Cancel saves nothing. The ask names that write, or the check ends
  with a Start over the folders as they were.
- **prove.37** **A live check's Generate writes an image per batch item and
  the recorder's generation row with them** (`generations`,
  `generation_images`): the ask names both, counted from the batch size.
- **prove.38** **A live check on 7870 shares the WebUI with the owner's own
  use.** What the owner generates, downloads or switches meanwhile lands in
  the database and `config.json` beside anything the check writes - and
  prove.32's putting back would undo the owner's own switch. A claim that the
  check wrote nothing compares the rows that existed before it: each digest
  again with the rows added since left out, and every version of a model
  downloaded meanwhile; and it reads the times of what moved against the
  check's presses.

## The environment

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
  there, over everything or a search, rewrites their `.civitai.info`. Since
  0.106.0 Never synced (`scope=new`), the dialog's first choice, refreshes no
  known row; it still identifies any file never asked about. A live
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
- **env.11** **Neo's `webui.bat` calls `webui.settings.bat` first, when there is one**,
  and 7870's arguments are there: `webui-user.bat`'s are overridden, and were
  once read as the real ones. What a running WebUI was given: ui-options'
  `path_roots`.
- **env.12** **A start file's `COMMANDLINE_ARGS` is split as a shell splits
  it** (`shlex.split`, Neo's `modules/paths_internal.py`), so a backslash
  escapes the next character: double every backslash, as `webui-user.bat` does
  (`X:\\`).
- **env.15** **OpenCV cannot open a non-ASCII path on Windows**: the original
  Forge's ControlNet reads Batch Upload pictures with `cv2.imread`, so a live
  check through ControlNet uses ASCII file names.
- **env.18** **A live check that needs a library of its own starts 7880 with
  `--model-ref <folder>`**, Neo's base path for every kind of model
  (`modules/paths_internal.py`), which the extension reads as the models
  path: every kind's default folder moves there at once. `--ckpt-dirs` and
  the like only add folders, and the library still walks each kind's
  default folder (`model_dirs._named_dirs`), where 7880 keeps a ControlNet,
  an upscaler and ADetailer models. What Neo or ADetailer fetches into an
  empty folder at the start lands in that folder too. The start file
  changes to the WebUI's folder first: `webui.bat` runs `launch.py` from
  there. Started also with `--ui-settings-file <file>`, whose
  `model_manager_database_path` names a database of the check's own, it
  writes nothing to 7880's settings or database. That file needs
  `config.json`'s `VERSION_UID`, or Neo stops at "Press Enter to Continue".
- **env.19** **On 7880, Delete reaches other WebUIs' files.** Its usual
  start file (`webui-user.bat`) loads 7870's `models\Lora`, the original
  Forge's LoRA folder and the original Forge's embeddings folder
  (`--embeddings-dir`), so its database holds rows for files there, and a
  version's or a model's Delete removes every file the library holds for it,
  whatever its folder (#482). A live check's cleanup there removes its own
  files by path, never with Delete; a download for a check is picked by
  version, after reading every file row of that version in 7880's database
  and in the live one (`mode=ro`), not by one file id.
- **env.20** **A live check that downloads reads where the file will go
  first**: Model folders' `targets`, in `/model-manager/settings`. 7880 also
  loads folders other WebUIs use.
- **env.21** **A live check of a full disk makes one.** On Windows, a virtual
  disk of 600 MB, which the owner creates from an administrator's prompt
  (`diskpart /s <file>`) and detaches after, given to 7880 as `--lora-dir`
  alone: what Neo fetches at its start then lands elsewhere (env.18). Its
  room is taken by growing a file beside the download. That comes late at
  Civitai's speed: set to act at 40 MB, it acted at 131 MB of a 163 MB LoRA,
  so a case of little downloaded is set to act at the first MB. With no
  administrator, the download code alone runs against a 40 MB tmpfs in WSL
  (`unshare -rm`). Each showed what the suite's stand-in disk did not: a
  trace in the console for a pause that is handled, and "Unknown" for 0 bytes
  in the downloads list (#221).
- **env.22** **With no API key, as in settings of a check's own (env.18),
  Civitai is asked once in 2 s after the first five** (`UNAUTH_RATE`,
  `civitai/client.py`), all in one line. A download pressed just after a
  model was opened stood at Queued for some 20 s behind the page's own
  look-ups (#221): wait, before calling it a fault.
- **env.23** **The Playwright test browser hides the page's scrollbars**
  (`--hide-scrollbars`), so a check of a page's width, or of how many columns
  fit, shows nothing wrong on either side. Read `innerWidth -
  document.documentElement.clientWidth` first, on a page taller than its
  window: 0 there, and the check proves nothing. A browser of the check's own,
  launched in the same script with `ignoreDefaultArgs: ['--hide-scrollbars']`
  and closed in a `finally`, showed 15 px; CDP's
  `Emulation.setScrollbarsHidden` changed nothing (#510).
