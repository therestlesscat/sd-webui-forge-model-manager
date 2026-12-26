# `model_manager/`: the extension's Python

The rules for the Python package: what each module is for, and what its
parts assume of each other. The root `AGENTS.md` holds the working
agreement and what spans the whole repository. `db/`, `civitai/` and `api/`
have files of their own; read them too before working there.

## Layout

### `model_manager/`

| | |
|---|---|
| `db/` | everything that touches SQLite. A facade (`database.py`) over one module per job: `models_ops`, `images_ops` (Civitai's images, each stored once), `gallery_ops` (the Civitai Images tab's levels), `generations_ops`, `tasks_ops` (the generation queue), `downloads_ops` (the download queue, across a restart), `query`, `migrations`; `upkeep` the file itself - the space no row uses, compacting it, the backups migrations leave beside it (#287); `prompt_table` the rules of a table of prompt texts images point to, which both kinds of image have (#283); `library` the one read of a file with its version (`LIBRARY`); the grid's filters, sort and page travel as one `GridQuery` (`query.py`), read from the request once |
| `civitai/` | talking to Civitai: `client` (auth, rate limiting, retries), `images` (its image server: only its addresses, over https - a video's still, an original sent into img2img), `prompt_filter`, `size_filter` (filtering a search by download size), `licensing`, `random_draw` (I'm feeling lucky: a page drawn at random from what Civitai's own filters allow, leaving out the models earlier draws showed under the same filters and those the library has - #191), `period_starts` (where a period of Civitai mode's Uploaded menu starts, as an image id: from the shipped dates and the local ones - `civitai_image_dates.local.json` at the extension's root, git-ignored, this copy's runtime data - else searched on Civitai, one search a period at a time; every period worked out again at each start and every 12 hours while the Civitai Images tab is on, on a thread of its own, as the update check is, #485) |
| `forge_host.py` | what the extension asks of the WebUI it runs in, and the one module that asks (with `ui/settings.py`, which registers the settings; `tests/tools/check_forge_imports.py`): its settings, with one table of their defaults (`DEFAULTS`) that registration and every read take; Forge's options, folders, checkpoints, modules, presets and samplers; which Forge it is, and where Neo and the original Forge keep a thing apart |
| `tabs.py` | which tabs are on (#41), the one place that says: each tab's switch (`TABS`), what several share, on while any of them is (`SERVICES`: downloads, Send, the restamp), and which tabs this start created (`built`, for the page). Every route names its area on the line under its own (`api/common.gate`) and answers 403 while it is off - `tab_switches_test.py` holds every route to a table; startup work and the recorder ask it too. The same gate first refuses a request another website's page sent (`from_elsewhere`, read from the browser's Sec-Fetch-Site, else Origin, else Referer), and, while the WebUI listens on this computer alone, one addressed by a name it does not know (`unknown_name`), whatever its tab - `request_origin_test.py`; then one without the WebUI's own login where it has one - Gradio's session, or `--api-auth`'s credentials while Forge's API is on (`not_logged_in`), as Gradio and Forge ask theirs only on their own routes - `login_test.py` |
| `sync_service.py` | identifying files and refreshing their metadata, after the walk of the library every sync from the dialog starts with (`walk_library`): new files given a row and their header read, sizes brought up to date, files gone forgotten with what only they kept, files in another type's folder moved when asked |
| `sync_estimates.py` | what a sync would cost and cover, before it starts: the sync dialog's request estimate, and its staleness-window counts |
| `model_dirs.py` | where models live: one table of the folders a sync walks and a download files into, the walk itself (`find_model_files`), when a walk may forget a row, and where a file of each type belongs - with the files in another type's folder, and moving them (`misplaced_files`, `move_misplaced_files`); and what "held" means (`held_here`): a library file on disk, in a folder this WebUI loads from - Owned in the Civitai Browser, left out of a draw, not downloaded again (#188) |
| `jobs.py` | the long jobs - a sync, a restamp of image levels - one of each kind at a time: which runs, its progress, and a failure reported on it |
| `download_service.py` | fetching a model and filing it: its own queue, pause and resume, and what to resume after a restart |
| `disk_room.py` | which disk a folder is on, its name to a person and what is free there (`disk_of`, #221), asked before a download's first byte (`DownloadService._no_room`), None where the disk does not say; whether a refused write means the disk is full (`is_full`), which pauses the download, what came kept but for its end (`_pause_full`); and a size as text (`size_text`), for a download's pause and for Compact |
| `repairs/` | one-off fixes of rows an earlier version wrote wrong (#241), a module each, with its page script in `javascript/repairs/<name>.mjs`: a light check (`needed`), the review, its own routes - handed the API's gate (`register(app, common)`): importing `api.common` would close a cycle through `api/__init__`. `GET /model-manager/repairs` names those with work; the page asks once its tabs have started, not in ui-options, which every tab waits on. The settings window keeps an empty slot for their lines (`mm-upkeep-drawn`) and no repair code: the owner's rule, as is that none deletes without the user (root `AGENTS.md`). Its `needed` is asked about 21 times a page load - the repairs' list once, and each tab's notes twice over for every note naming a repair (`release_notes._holds` runs every repair's check) - so it is kept cheap: #392's reads one library's recorded LoRAs once per WebUI start (1,133 ms cold, 113 to 121 ms warm) and keeps its answer, reading only newer generations after. So is every note's `when`: `applies()` asks it before the note's version, its audience and its dismissal, so a fresh install and a dismissed note pay it too. A condition that reads many rows keeps its answer: #232's `synced_before_workflow` read about 0.43 ms per 1,000 images on each ask once nothing was left to find (42.8 to 45.0 ms at 100,000, in memory, warm), and is kept for the WebUI's run, forgotten when a Sync images ends. A repair is listed in `REPAIRS` only with its page script: listed alone, the page imports a script that is not there. A repair follows one tab, or every tab of a shared area (`tabs.SERVICES`; #232's Fill, the Model Manager and the Civitai Images tab): the list answers its `tabs`, and the page stops it only with the last of them. `sent_from_match` (#108) repairs nothing: it is kept as one for its place, its line and its script loaded only where there is work - and there is work after a run too, so its note goes by a condition of its own (`unsearched_generations`), never `repair:sent_from_match` |
| `scheduler/` | the generation queue (#17): `capture` (the Queue button beside Generate: what Generate would be sent, named and kept as a task), `values` (a value as a task keeps it - images, arrays, objects - and back) |
| `install.py` | which install of the extension this is, one per WebUI (`INSTALL_KEY`): what only one of two WebUIs sharing a database can act on - a download it was making, a task it queued - is kept under its key |
| `hashing.py` | the hashes that tell Civitai which file this is, and how stored ones are read: `read_hashes` / `hash_key` fold either case, and `tests/tools/check_hash_access.py` keeps every reader on them; when stored ones are the file's own (`fingerprint`, kept as `hashes_checked`) |
| `settings_registry.py` | every setting, declared once (#320): its group, its name in the settings window and its name on Forge's Settings page, its description, the tabs it acts in and, where they differ, those it is shown with, the switch it sits under, its badges. Forge's page (`ui/settings.py`) and the window (through `api/settings.py`) both read it, and `naming_problems` holds every name to the rules |
| `gallery.py` | a gallery's pages, for every gallery: their size, a refresh's size and fetch (`refresh_size`, `fetch_gallery`), and what its two switches hide (`switch_counts`, `filter_images`) |
| `nsfw.py` | how explicit something is — **the only place that decides**, the prompt words and the prompt model included |
| `prompt_rules.py` | what a prompt is worth - worth reading, enough to make the image again - for Python and the SQL that filters and counts with it alike |
| `prompt_levels.py` | restamping stored image levels when the prompt words change |
| `generations.py` | recording the images you generate: what each of Forge's hooks can see, and when |
| `image_sync.py` | Sync images (#233): the images already in Forge's result folders added as generations - the walk and what it skips, the presses rebuilt from the text, the images with no text grouped by their names and a gap learnt from the library, and the job |
| `thumbnails.py` | thumbnails of your generations (#5): where each goes - a folder, or `.thumbnails` beside its image - making one, 450 px tall, as WebP; which images need one; forgetting them when their image's row goes. Made by Sync images when asked, and by the recorder with the setting on; recorded in `generation_thumbnails` by the image's path |
| `image_text.py` | what an image file says: its generation text, read with PIL - or where it has none, another tool's prompts (`image_formats`) - the text's last line by Forge's own pattern, and its name read back by Forge's naming settings (`NamePattern`) |
| `comfy_graph.py` | ComfyUI's graph read into plain fields (#232), one reader for Sync images and Civitai's stored images: the run version walked from the save node back to the first pass's sampler, and each field followed from that sampler through the nodes its lists name; the editor version (`workflow`) turned into the run version's shape first, its unnamed settings named by a table measured from Civitai's records holding both - an unknown node ends that field's walk, nothing is guessed, and a graph is read as untrusted data; a Civitai image's data filled from its graph where Civitai left a field out (`fill`, `fill_images`) - where it is shown and sent always, and where it is judged and stored by the switch (`judged`), the record itself never; the switch's copy in memory, which the rules read; the types that name a checkpoint in an image's resource lists (`CHECKPOINT_TYPES`, #480), which Send's readers take from here and the page's `isCheckpoint` holds too |
| `image_formats.py` | the prompts other tools write into their images, read where Forge's infotext is not there (#408): one reader per format - JSON where Forge writes its text, a PNG's own chunks - the first whose mark the file has deciding; ComfyUI's graph is #232's |
| `file_identity.py` | what a file is (Checkpoint, LORA, LoCon, Controlnet, VAE, Text Encoder, ...) and which model it is for, from its own tensors; a text encoder's or VAE's kind, which `forge_modules` picks by |
| `identity_store.py` | what `file_identity` found, kept on the file's row, and when a file has to be read again |
| `architecture.py` | reading headers (safetensors, GGUF, and pickles without running them) and asking Forge's detector about checkpoints |
| `forge_modules.py` | the text encoders and VAE a model needs, picked from what Forge offers |
| `send_plan.py` | which model Send to txt2img sets Forge up for, and the image's checkpoint a send from any other gallery cannot go without (#134) |
| `send.py` | Send's one place (#302): the plan for every source - a Civitai image, a generation of your own, a queued task - on one route (`/model-manager/send/plan`); what the tab's loader sets for it (`settings`): a Civitai image's infotext built from its stored record - a Civitai Browser image's from its record fetched from Civitai at each request that needs it, nothing kept (`image_record`, #458) - a generation's own with the chips' renames applied or its kept press replayed, and the schedule type and Hires fix in the paste's event; last, the settings line's sampler and schedule type written as this WebUI lists them where Forge's own paste would not read them (`with_names_here`, #507); an image card's sampler and schedule type, stamped beside its level (`stamp_readings`) |
| `sent_from.py` | which image a generation was sent from (#108): the loader's answer names it as `sent_from` - `civitai_image` or `generation_image` - and `sent_image_id`, that kind's own id; the page keeps it from there (`javascript/shared/sent_from.mjs`), a press hands it back (`scheduler/capture.py`, `read` takes nothing else), and it is stored in two columns of those names, on the generation and on the queued task |
| `sampler_map.py` | the names other tools give a sampler or schedule type that is exactly one of Forge's, and the schedule types ComfyUI writes at a sampler's end (#507), matched in `send.py` (`forge_lists`, `split_sampler`): a pair goes in only once the code behind both names was read and does the same. And the text of the setting that holds the person's stand-ins for the names this WebUI lacks (`check_stand_ins`, `read_stand_ins`), looked up in `send.py` (`stand_ins`) |
| `resources.py` | which local file, or which version on Civitai, an image's resources are: for the chips under a prompt (the library alone, and Forge's rule for which file `<lora:name>` loads), the Resources dialog, and what a missing one will be called once downloaded |
| `payload_rows.py` | what a Civitai payload says about a model and a version, as database rows - for both kinds of sync, and a sidecar read for a model Civitai no longer has |
| `storage.py` | reading and writing `.civitai.info` |
| `other_records.py` | other tools' records beside a model, read for a model Civitai deleted (#350): each by the keys inside, checked by the file's SHA-256, else its name and size, else taken unchecked when nothing checkable is there |
| `update_check.py` | whether a newer version is out: `version.json` read from GitHub, on this copy's branch, every 12 hours unless turned off |
| `release_notes.py` | notes to the user per release - what is new, what to do after updating: which an install sees, and dismissing them |
| `version.py` | the version this copy is (`VERSION`), and its build, counted from the history; see the root `AGENTS.md`, "Versions" |
| `console.py` | what the extension writes to the console: every "[ModelManager]" line goes through `say()` - a failure with its trace through `say_failure()` - which prints it and keeps the last 2,000 for the sync's log panel (`/model-manager/sync/progress?since=`); `console_test.py` fails on a print of its own. Each kept line has its time, so a report can be timed from them (`GET /model-manager/sync/progress?since=0`, its `log`, read-only): #425's pasted console had no times, and these gave the download landing at 09:44:25 and the next Send at 09:45:56 |
| `remembered.py` | answers kept in memory - Civitai's about versions, file hashes, SFW verdicts: a map with a bound, under a lock; how old an answer may be stays its caller's |
| `data/` | files that ship with the code: `nsfw_prompt_words.txt`, the bundled prompt words, and `nsfw_prompt_model.json.gz`, the prompt model, trained from a pull of Civitai by `tools/train_nsfw_from_civitai.py`; `release_notes.json`, the notes to the user; `civitai_image_dates.json`, an image id and its upload date in every block of 100,000 ids, which Civitai mode's Uploaded menu turns a period into a lowest id with, measured by `tools/civitai_image_dates.py` before a release (#485) |
| `api/` | the HTTP endpoints, one module per area, each with `register(app)`: `models`, `images`, `generations` (your own images: a model's gallery of them, and the Generations tab), `jobs`, `civitai`, `webui`, `settings` (the settings window's), `notes` (notes to the user). Beside them, four helpers: `common` (what every endpoint module shares - the card-size parser, the answer to a failure, the gate every route passes), `levels` (what a tab of tiles is asked for - its grouping chain, a search's words - read alike by the Generations and the Civitai Images endpoints, #283), and for the Civitai endpoints `annotations` (marking up search results with what the library holds) and `prompts` (whether a model's images are worth opening) |
| `ui/` | settings, and the markup for each tab: Queue, Generations, Model Manager, Civitai Browser, in that order - building the Queue tab also wires the Queue buttons; `header.py` what they draw alike - the version and the settings gear, the downloads panel |

## What the pieces assume about each other

### Where each rule lives

**`nsfw.py` is the single source of truth.** There were once three
implementations giving two different answers. If you need a level, ask it; if
the rule is wrong, it is wrong in one place. The browser does not judge: every
image it is sent passes through the server, which stamps `mm_level` (and
`mm_level_from_prompt`, for the "X · prompt" badge) on it - with
`nsfw.stamp_levels()` for Civitai's images, from the stored level for your
generations (`api/generations.py`) - and the page reads that. It used to keep
a copy of the rule in `common.mjs`, fed by the words fetched from the server -
two implementations to keep in step. A new endpoint that hands images to the
page stamps them too; an image without a stamp reads as Unknown, and is hidden
wherever NSFW is. A Civitai image is also filled from its ComfyUI graph where
Civitai left a field out (#232), between the stamp and the card's reading
(`comfy_graph.fill_images`): a new endpoint calls that too. What judges it -
`image_level`, `image_readable`, `usable` - reads the switch
(`comfy_graph.judged`): Civitai's data alone on a library from before, the
filled data in a new one. They read a copy in memory, read again on a
connection of its own, never through `_cursor`, whose exit commits: a rule
runs inside storing's transaction. Storing reads it on its own transaction
(`model_manager/db/AGENTS.md`); the Civitai Browser's live images, never
stored, pass `filled=True`. Your generations are judged by
`generated_level`, which never reads it. The switch is no part of the
restamp's fingerprint: two WebUIs sharing a database keep one, and an older
copy would judge every image again at each start, undoing the newer one's
levels.

**Two rules for one thing drift, so each lives once, its SQL beside it.**
`nsfw.py` (a level, with `model_level_sql`), `prompt_rules.py` (a prompt
worth reading, with `readable_sql`), `gallery.switch_counts` (what a gallery's
switches hide), `payload_rows.py` (a Civitai payload as rows),
`hashing.read_hashes` (stored hashes, either case), `forge_host.DEFAULTS` (a
setting's default), `settings_registry.py` (a setting's names, group and tabs, each
once more in the window's own tables until #320), `tabs.py` (whether a tab is on), `model_dirs.held_here` (whether the library holds a file - with `library_files`, the one read behind it: three rules had grown, by row, by model and by file, #188). Each found a second copy that had already begun to
disagree - or, for the settings, thirty-odd that still agreed; tests hold the Python
to the SQL (`switch_counts_test`, `prompt_rules_test`, `model_level_test` -
every combination of a model's three ratings, #146), registration to the
table (`forge_host_test`), the window and Forge's page to the registry
(`settings_registry_test`), and `check_hash_access.py` keeps readers on the
facade. What
the page must have before any answer could come, it keeps a copy of: the NSFW
levels, once (`nsfw.mjs`); the setting keys, where each is read.
`page_constants_test.py` holds both to the server's (#86).

**Everything the extension says, it says through `console.say`.** The sync's
log panel shows the console's lines from where the sync began - every one, a
gallery opened meanwhile included - so a `print` of its own would reach the
console and never the panel. The migrations keep theirs: they shipped so, and
run at startup. So does a failure's trace: `say_failure` says the message
and the trace as one line, from inside an `except` - `traceback.print_exc`
wrote it to stderr alone, at eleven places, and the panel showed only their
one-line errors (#143). `console_test.py` fails on a `print_exc` outside the migrations.

### The library: files, versions and rows

**A path is shown from where Forge was told to look.** Under a folder the
WebUI was given on the command line, by that option (`--lora-dir\x`); else
from the WebUI's own folder (`models\text_encoder\y`); else whole - the
other WebUI's file, in a folder this one was not given, which it cannot load
(`model_dirs.shown_roots`, `shownPath` in `ui_options.mjs`). Cut at
`\models\` alone, an embedding - not under it - showed its whole path, and
the other WebUI's file read as this one's.

**Deleting rows needs evidence.** Two kinds, and they are not equally safe.
*Direct*: this file was about to be refreshed and is not there, or another has
just been moved onto its path, where nothing was (`move_version`, #126) —
sound in any scope. *By diff*: these rows name files a walk never found —
sound only when the walk covered the whole disk, so it runs before any target
filter, never with an explicit path list, and never when the walk came back
empty (that is an unmounted drive, not an emptied library). And only for a
file that is not on disk (`model_dirs.gone_from_disk`): a walk looks for model
files in the library's folders, and a download can land elsewhere - a
wildcard's `.zip`, a folder template pointing outside. Every folder a download
files into is one the library walks; both come from one table in
`model_dirs.py`. A cancelled walk forgets nothing: Scan Disk once forgot every
file it had not reached, so a cancelled scan dropped the rest of the library.
What only the forgotten files named - models, images - goes with them
(`prune_orphans`), where Scan Disk left it orphaned.

**Not there is not deleted** (#389). Either kind holds only where the sync can
see the place the file was in (`model_dirs.Sight`): its own folder, a library
folder around it, or a folder holding one - the drive is up. A file whose
drive is unplugged, share asleep or junction leads nowhere is not there
either, and both kinds forgot every one on it - the metadata sync's direct
check with the whole library away, the walk's diff with one library folder
away - and the first sync after it came back read each file again, its
download date lost. Such a row is kept, counted once a sync (`kept_unseen`),
its library folder named in the log, and left out of Move
(`misplaced_files`). The way out for a drive gone for good is the Sync
dialog's own box, "Also forget files whose drive or folder is not there"
(`forget_unseen`, unticked at each opening): the user decides what goes, as
with every deletion of user data (the root `AGENTS.md`). A walk that found
no file forgets nothing, ticked or not, and the metadata sync's check after
it forgets only what it can see, as unticked: a tick meant for one drive,
with the others asleep, would have forgotten every identified row (0.78.5).
A library folder there but emptied by hand still loses its rows to that
check, ticked or not.

Outside a sync, what the page and Send say of a file not there - the
details panel, Delete, Sync, Send's stop, the Resources dialog's row -
comes from the same rule: `model_dirs.absence` / `absences`, "unseen" or
"gone" (#418). It is asked only once the file is not there, and only of the
library folders on the file's own line (`_on_line`, shared with `Sight`).
Not `os.path.isfile` alone, which called every absent file deleted and told
the user to sync; nor every library folder, one of which may be a share
asleep - 42 s for its first question.

**`files.architecture` empty says two things:** not read yet, or read with no
preset found - and the checkpoint list puts the second under All alone.
`architecture_checked` tells them apart, and so does `file_type`: null until
read, "Unknown" for a file that could not be read. The files
`image-resources` answers with carry no `architecture_checked`. #439's first
plan took empty for "not read", and would have named a tab for a file under
none (2026-11-24).

### Civitai: sync and downloads

**Civitai is the source; a sidecar is written, not read.** A sync and a
download write `.civitai.info` beside a file, for other tools; nothing takes
from one what Civitai can say. A sidecar is read in one case: Civitai answers
404 for the file's SHA-256, no other hash finds it, and the model the sidecar
names is a 404 too - deleted, most likely (`SyncService._identify_by_sidecar`).
Its own `.civitai.info` first; without one, any other tool's record
(`other_records.py`, #350), read by the keys inside - a file's name does not
tell its shape - and checked as far as its contents allow: listing the
file's SHA-256, else naming it at its size, else ids alone, taken only when
nothing checkable sits beside the file. Records lie for the file beside
them: 338 of one library's 612 CivitAI Browser `.json` held "Model not
found" as their ids. The survey of 50 tools' formats is linked from #350.
And "Civitai does not know" means a 404, never an error: an outage used to
mark every file looked up during it "not on Civitai", and every sync after
skipped them. An error on the SHA-256 is asked again at the sync's end; on a
later kind it counts as a miss. Another tool's `.cm-info.json` was asked
with until 0.53.6 (#140): its hashes filled the kinds the file's read
lacked - in the original Forge, which has no `blake3` package, its BLAKE3
for every file Civitai did not know - though 11 of 157 in one library were
another file's. Scan Disk read every sidecar as a source, and wrote its hashes as the
file's; it is gone (0.48.3), and the walk every sync from the dialog starts
with (`walk_library`) does the rest of what it did. A model's Sync and a
download's sync do not walk.

**A file's hashes are read once.** Stored with them is what the file was then
(`hashes_checked`: size and modified time to the nanosecond, never local
time, which a time zone moves). While the file is as it was, Civitai is asked
with them; a force sync reads every file again, and any sync reads again a
file changed since (`files_to_identify`). `force` and `rehash` are two
things: `force` skips the already-synced check, `rehash` reads the file again.
The dialog's Force sync passes both; a model's Sync, `force` alone. The mark
is written only with the hashes (`with_hashes`): a writer passing it alone is
ignored. A download's hashes carry it - Civitai's list, the bytes having
matched its SHA-256. Hashes written without the mark - a sidecar's, or stored
before v33 - are never trusted, and never make a file look changed: no
library has to be synced again for them. A read is for SHA-256 first
(`ModelHasher.calculate_first`), with AutoV1 and AutoV2, which come free;
AutoV3, BLAKE3 and CRC32 cost about as much again, and are read (`complete`)
only when none of those is known to Civitai, or Civitai's list for the file
does not say them. Found by its SHA-256, the file is Civitai's byte for byte,
and the list's other kinds are its own (`_adopt_listed_hashes`); found by
AutoV1 or AutoV2 it may not be. AutoV3 is needed whatever the lookup: images
name LoRAs by it - of 80 image hashes that matched a local file, 59 were
AutoV3, 9 AutoV2 and 12 Civitai's 12-character `sha256_12` / `sshs_12`, none
BLAKE3 or CRC32. Every kind up front ran at half the disk's speed (1.90
against 3.66 GB/s, four threads, NVMe).

**Civitai's model type is not the file's role.** A checkpoint model can ship a
VAE as one of its versions, and that file inherits "Checkpoint"; text encoders
arrive as "LORA", and a file Civitai does not know has no type at all. So the
file is asked: `file_identity.py` reads its tensor names and shapes, and the
Type filter uses that, falling back to Civitai's type only for a file no sync
has read yet. The folder was once used as a guess; removing it exposed two
bugs it had been hiding - a sidecar format read wrongly, and a scan that died
on one bad file. A fallback can hide a bug. A download's folder is chosen
before the file exists, so from Civitai's type; once it has arrived its header
is read, and a file of another type is moved to that type's folder
(`_file_by_what_it_is`) - never over a file. Files already in another type's
folder are listed in the sync dialog and moved only when its own box is
ticked - never by a note's button, which ticks "Read every file's header
again" - with their row, pin and generations (`move_version`), or put back
when the row cannot follow (#126). A Checkpoint is moved only when Forge's
detector took it (`model_dirs.filed_as`): one known by its layer names alone
is something UNet-shaped Forge did not take, which it could not load from
Stable-diffusion either - a ControlNet was, and is now told first (#118).

**A model's version list is Civitai's, as of the last sync.**
`models.versions` holds every version Civitai lists, local or not, so
the details panel can offer the rest for download without asking Civitai. A
sync replaces it; a sidecar only adds to it, and not at all once a sync has
written it - a sidecar is as old as its file, and would bring back a version
Civitai deleted. A library synced before the column existed has it asked of
Civitai the first time the panel asks.

**A refresh replaces a gallery whole, as many images as it is asked for.**
A model's Sync button, the metadata sync "with images" and a force sync
fetch either the first page (the gallery page size) or as many images as
the version has stored - the person chooses, told what each costs and how
many stored images the first would delete (#103; `refresh_size`,
`fetch_gallery`) - and replace every gallery row of the version with them,
in one transaction (`db.replace_first_page`): Civitai's order changes, so old
pages kept beside a fresh first one would duplicate and leave gaps. An image
is stored once (#283): the fetch is its record for every gallery showing it,
and one no gallery shows any more goes. Pages past what was fetched come again
when someone pages there. A download's sync takes the first page: nothing is
stored to keep.

**What Civitai fails on during a sync is tried again at its end, patiently.**
A model's details are stored before its gallery is fetched, so a gallery
Civitai cannot serve costs only the gallery - 21 files of one force sync had
kept their old details and levels when it cost both. Once every file has had
its turn, what failed is asked again under `CivitaiClient.patiently()` - six
retries, waiting 2, 4, 8, 8, 8 and 8 seconds, on that thread alone: the whole
model where Civitai could not say what the file is, its images alone where
only they failed (`SyncResult.civitai_failed`, `.images_error`). What fails
the second time is an error, and a gallery that failed keeps the stored one.
A refused key is never asked again: it would refuse again. A metadata sync
tries again only its galleries; a models fetch that fails is not tried again.

**A version's stored NSFW level is Civitai's rating** - or, for a model
Civitai no longer has, its sidecar's rating for the version. Scan Disk stored
the higher of that and the worst showcase image, so the level meant two
things (#104); rows it wrote keep that until a sync refreshes them. The grid
judges live from the model, the version and the worst stored image
(`nsfw.model_level_sql`), so it is right either way. That level is the
largest of three numbers - the model's rating and the version's, each
Civitai's set of levels (R, X and XXX at once is 28), and its worst stored
image's, always one level - not their union. Only its highest level is
reliable: the most explicit of the three, on every file of one library. Its
lower levels survive only when a set was the largest number: on 863 of one
library's 1,732 files with a Civitai version, the value differs from the
three merged. #398's first fix read the value as a set ("any ticked level")
and would have shown models rated up to XXX under PG alone; it was undone
(2026-11-13). A rule that reads the value's lower levels reads levels
partly lost.

**A long job is one of its kind, in `jobs.py`.** A sync (full or metadata)
and a restamp of stored image levels each run one at a time; what the
page polls is the service's own progress, and a job that raises calls
`fail()` on it. It used to write the error where the poll never read, and the
job showed as running for ever. A restamp asked for while one runs is not
refused but run once more after (`again`): a settings save made meanwhile has
words the running pass did not see. And a long job says on the page what it
is doing as it does it - the console's lines in a log, a count while it has
no total, what a cancel still waits for, errors, and how it ended - never a
"0/0" or a silent wait (0.48.5).

**The download queue is the service's own.** `DownloadService` runs as many
as the setting says (How many downloads in parallel, 2 unless changed, #279) - a change
applies at once, and a lower number stops nothing - and when a place frees up
starts the first waiting one from the top; Start now runs one over the limit.
A download is one file, found by its Civitai file id (#374): a file asked
for again while on its way - queued, coming, being added, paused - is
answered with the download it has, never started over (`ON_ITS_WAY`); a
finished one is queued afresh. Another file of the same version is a
download of its own; one file several versions list - a shared VAE, 13 file
ids in one library's stored lists, one under 26 versions - is one. The page
keeps the same rule (`onItsWay(fileId)` in `downloads.mjs`): a Resources row
or a chip whose file its hash names follows the one coming and asks nothing;
with no file, the server names it and answers with the one coming (#119).
Until 0.73.0 every download was found by its version: once one file of a
version had finished, every other file's Download read Downloaded. Pause keeps the `.partial` and frees the place;
Resume first reads what is there, for the SHA-256 (`_read_kept`, the one read
for every way of resuming: the row says so, and Pause, Cancel and a `.partial`
another program holds are met there, before anything is asked - #492). It
then asks Civitai's download address again (its storage link is signed and
expires) with `Range: bytes=<size>-`, and checks the finished file as ever. A large file comes
over several connections (#282), written in order since 0.105.1 (#492):
`_download_in_order` cuts it into stretches of 16 MB (`STRETCH`), each
connection takes the next one nobody has, and the download's own thread alone
writes and hashes them, one after another. What comes before its turn is held
in memory: a stretch for each connection and 2 more (`AHEAD`), 96 MB at 4; the
row and its speed count it as it comes (`DownloadProgress.arrived`), as what is
written alone read 0.6 MB/s on a line of 3. So
a byte is written once, the `.partial`'s size is how far it got however many
connections there were, and the settings are read again at each resume. One
file sized up front, each connection writing at its place, does not save the
second writing: Windows first fills what lies before such a place with zeros -
a file of 12,288 MB made the drive write 21,343 MB so, 21,526 in parts joined
at the end, and 12,354 in order. A version before 0.105.1 left a large file in
parts: part N in `.partial.N` beside the `.partial`, each as far as its file's
size - `restore` adds the sizes up, and every removal takes the parts too
(`_remove_partial`). Such a download is still finished the old way
(`_download_parts`, then `_join_parts`), and a stretch that keeps failing -
refused three times, or 60 s of a line down or a busy server (429, 5xx) - sends
the rest of its file that way too (`_in_parts_instead`): the owner's fallback,
never to be removed as unused. The part files alone say the split: the last
number is how many parts there are, and the `.partial` holds every part before
the first number, so a fallback begun half way and a join cut short both go
on from their files. A gap between two numbers starts the download over. One connection keeps a failed try's `.partial` too, and the next asks
for the rest; after three, a download with bytes kept pauses, saying why,
and a 416 starts it over (#291). Civitai's storage holds
each connection to 55-69 MB/s (four runs), and its signed link lasts 24
hours (`X-Amz-Expires=86400`). Other tools fetch in pieces too: 8 MB in
boto3, 10 in `hf_transfer`, 32 in Google's, 64 in rclone. Civitai's storage was
Cloudflare R2 for the six public checkpoints asked on 2026-12-15; its limits
page names no cap on reads a second. What is not over - running,
paused or waiting - is kept in the `downloads` table, one row per file in the
list's order, keyed `(install, file_id)` since v47, under this install's key
(`INSTALL_KEY`) - a row with no file there goes by a stand-in, its version id
negated, until its turn names it (`stand_in`): a restart or a crash
leaves it paused, and a WebUI sharing the database never takes it up. Each
save replaces the install's rows whole (`_save`), so the table cannot miss a
change: from 0.43.0 (7a01e81) only a download with a `.partial` was kept, in
`schema_info`, and a restart forgot every one still waiting (#187). A kept
download whose file the library has by then - its Civitai file id, on disk,
in this WebUI's folders (`_held`) - is not brought back, and a resumed one is
asked again before anything is fetched. Never by its version alone: a
version's other file is not this one.

**A Download that names its model and version is queued by its ids** (0.59.2,
#223) - the job a restart brings back - and Civitai is asked at its turn
(`_fetch_job`): paid, no file and gone are Error rows there, with Retry,
which waits again at the end of the queue and asks afresh. Asking first cost
each press 333 to 484 ms, median 416: ten queued in 4.2 s, now 129 ms. Only
the Resources dialog's `newer_if_gone`, a version without its model, and a
press naming no file whose version the library's stored list
(`models.versions`) does not name still ask first: a download is queued under
its file (#374), so with no file sent the route takes the stored list's
primary, a database read. The library check alone stays at the
press - it reads the database. While its turn fetches, 0.3 to 0.7 s, a
running download still reads `pending`, with no place in the queue: its row
says "Waiting...".

**Every sync ends by asking which versions allow downloads** (#229): a full
sync, a metadata sync, a model's Sync and a download's sync ask Civitai's
lookup by hash about every version of the models they read, 100 a request,
and keep it (`look_up_listed_versions`). A caller syncing several files passes
`look_up=False` to each and asks once after the last. The bar counts these
requests from the sync's start (`_reserve_lookups`): counted only once they
ran, it first sat at 100% for 45 requests and 35 s on one library, then -
counted late - stepped back.

### The page

**A gallery switch's number holds when it is flipped.** An image both the NSFW
and the prompt filter hide is counted apart (`hidden_both`), not credited to
either: credited to NSFW, "Show NSFW" said 51 while hiding and 49 once ticked.
The NSFW switch says what it alone hides; the prompt switch every image with an
unusable prompt (`promptless_total`). The database's counts, a page's, the
Civitai Browser's and your generations' are kept to the same meanings.

**A tab's view of the settings window lists a setting by its `listed_in`:
the tabs among its tags, and for `SEND` each tab whose images Send sends
(`SEND_TABS`).** Opened from a tab's ⚙, the window lists those, and All
settings beside them. Until 0.82.5 it matched a view by `tags`, and `SEND`
is no tab's id: 14 settings tagged Send alone were in no tab's view (#427),
and #357's Keep past notices, tagged so at first, was missing from every one
- the owner: "keep notices not shown in any tab mode, it should be shown for
all tabs". A setting that acts on every tab is tagged with all five, as the
database path, Check for updates and the two Access settings are; one that
also acts in a tab outside Send is tagged with that tab too - the presets,
which the Queue's press of several checkpoints reads, and Queue several,
whose Select several box starts that press.

### Your generations

**A generation's result is known by the object Forge hands every script.**
`postprocess_image_after_composite` gives each script the same
`PostprocessImageArgs`, and Forge saves the image it holds once they are all
done - not necessarily the image our hook saw: forge-helpers' hires cap
replaces it. So the object is kept, and a save matched to it in
`on_image_saved`. Masks, grids, ControlNet's maps and the "before" copies
never match. The prompts are read in `before_process`, before styles are
merged and Dynamic Prompts overwrites `p.prompt`; the LoRAs per iteration,
since Forge loads only the first prompt's for a whole batch. Nothing is
recorded when Forge saved nothing ("Always save all generated images" off),
or for a video (#8). See `model_manager/generations.py`.

**A synced image is the recorder's second witness** (#233, v38). Sync images
reads what Forge wrote into the file, so a synced generation has a
`source_id` and lacks what only the recorder sees - the script arguments,
the inputs. The recorder wins: saving a file a sync holds replaces the
synced row. The synced rows go first, in a transaction of their own
(`replace_imported_images`, `generations.py:636`), then the recorder writes
(`:637`): a write that fails loses both. A seed of 2^63 did so, the file
left with no row (a run on the code before 0.81.2); any other failure of
the write still would, until the next sync adds the file back. The presses
are rebuilt by settings alike, seed +1 and running number +1: 630 of 630
recorded generations came out exactly. A delete that
keeps the file puts it on `generation_images_removed`, with its size and time, or the
next sync brings it back. A checkpoint the library lacks is kept by its
name, a resource row with no path: Send stops on it and opens Resources.
A sync skips every image it holds, so a fix to reading or matching reaches
old images only through Force sync ("Read every image again", #246): each
chunk's synced rows are rebuilt in one transaction, and what the person
added is carried over by path - a rating, and the level an image without
infotext got at its first sync - while what came from the image is
replaced. A file name is read back by *this* WebUI's naming settings: a
folder named by another WebUI's joined none of its 12,871 images without
infotext, where the WebUI that saved them joined them into 639 (#247). An
image without infotext, and without a prompt another tool wrote into the
file, has nothing for Send to paste: its Send is disabled, saying why - it
was enabled, and did nothing. One with another tool's prompts (#408) is
sent: the server builds its text from its data, and where it names no
checkpoint - any generation that names none - Send stops for a pick. One read
from ComfyUI's workflow (#232) names its VAE and text encoders in its data
(`Module N`), each kept whether Forge listed it or not, while its recorded
`modules` hold only those Forge listed at the sync: Send plans the names,
as a Civitai image's are (`send.with_named`, `plan_modules`), not the
record - a Forge generation plans its record.

**A thumbnail belongs to its image's path, never its id** (#5, v39). Force
sync and the recorder write an image's row anew, with a new id; the path
stays, so `generation_thumbnails` is keyed by it, and a thumbnail survives both.
Its row holds the image's size and time when it was made: a changed image
is offered its full file until a sync makes it again. A thumbnail goes only
with the last row naming its path - every removal the app makes calls
`thumbnails.forget` with the paths a delete hands back. Nothing is made
unasked: a sync makes them when its box is ticked, the recorder only with
the setting on.

**The queue and the recorder keep a press through one `_keep`**
(`scheduler/capture.py`): a task with `Keeper`, a recorded generation with
`NoFiles`, which writes no file and keeps an image, an array or an upload as
missing - and a missing part makes a whole dataclass missing when restored,
a ControlNet unit with it. So a change to `_keep` or `Keeper.keep` changes
what the recorder stores: #396's wider list of upload controls (0.80.4)
reached recorded generations without the plan saying so; a build review
found it and the owner accepted it. 0.80.5 kept its copying of text naming a
file in Gradio's upload folder off the recorder (`NoFiles._held_upload`).

**Files the extension keeps go beside the database, in two-letter
subfolders** (#5, #34). Thumbnails (`thumbnails`) and the images an img2img
press started from (`generation-inputs`) sit beside the database unless a
setting names a folder, read with quotes stripped, each file under its
name's first two letters: two WebUIs sharing a database share them, and no
folder holds them all. #34's plan put its store in each WebUI's folder, all
files in one, copying `queue-inputs` (a task's files are its install's); the
owner had it moved (R6).

**Nothing stored of an image differs from the image, its reading
included** (#315). A fix its text needs - a weight Forge cannot read - is
offered at Send (the weight question) and changes only what is pasted,
never what is stored. #315's posted plan read such a text through a copy
with each weight mended, then put each bracket back; its build review
showed the put-back could store `(sky:.1.1)` in a negative prompt that never
had it, or swap two brackets. The owner: "i thought we agreed to not to
change source data in any way, this include derived data. we evaluate the
issue and suggest fix on clicking send." What Forge's reader refuses is
read verbatim instead, and only then.

## Two WebUIs: everything has to work in both

- **No `blake3` package in the original Forge.** BLAKE3 is never read there
  (`hashing.BLAKE3_AVAILABLE`): a file's BLAKE3 comes from Neo, or from
  Civitai's list once the file is found. Until #140 another tool's
  `.cm-info.json` BLAKE3 was asked of Civitai in its place.
- **The detector's helpers moved.** Neo keeps `convert_diffusers_mmdit` in
  `modules_forge.packages.comfy.utils`, the original Forge in
  `huggingface_guess.detection`. Asking only Neo's place failed there, the
  failure was caught as "not recognised", and every checkpoint scanned in the
  original Forge was stored as unknown - for Neo too, since they share a
  database. `forge_host.diffusers_converter` tries both.
- **Neo adds UI presets, and a family is named here in many places:**
  `PRESET_BY_CLASS` and `PRESET_BY_BASE_MODEL` (`architecture.py`); `_layout`
  and the module kinds, `classify` (`file_identity.py`); `FILES`,
  `CLASS_FILES`, `CLASS_LABELS`, `FAMILY_NAMES`, `MODULE_PRESETS`,
  `CLASS_FOR_PRESET` and, for a shared VAE, `NAME_HINTS` (`forge_modules.py`);
  `DEFAULTS` (`forge_host.py`); `_PROPER` (`settings_registry.py`); and the
  page's `MODULE_KIND_NAMES` (`send.mjs`). Before saying Forge has no preset
  for a model, read each WebUI's own: Neo's `modules_forge/presets.py`
  (`PresetArch`) and the `models` list of its `huggingface_guess`. #439's plan
  said so of most of 40 base models from the extension's table alone; Neo had
  had `qwen21` since 7 October and `moss` since 21 October 2026. Both are here
  since 0.84.2 (#441).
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
  3.37.2 also refuses a `HAVING` with no `GROUP BY`, which 3.50.4 takes: #108's
  migration failed there, and no suite showed it. A suite with new SQL is run
  under both Pythons.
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
- **A Gradio request argument has no default.** With `request: gr.Request =
  None`, the original Forge's Python 3.10.6 hands the function None and Neo's
  3.13 the request, both on Gradio 4.40.0. Put first, with no default, it
  arrives in both (#108).

**A shared library holds the other WebUI's files.** Its sync files them in
the same `files`; this WebUI may not have been given their folders and
cannot load them. Anything that acts on a file - Send's choice of a version's
file, the chips' "in library" - takes one in this WebUI's folders
(`model_dirs.folder_of`; the chips by `lora_folders`, the folders Forge loads
LoRAs from); anything that shows one says whose it is (a whole path).

## Known gaps

- **Local-only models cannot be bookmarked.** They have a row now, but
  bookmarking is keyed on a `models` id and they have none. They can be
  pinned: a pin names the file's path.
- **They also show as blank cards** — the grid takes previews only from the
  cached Civitai images, and never looks at the `.preview.png` beside the file,
  though the delete path knows about it.
- **`checkpointType` is only known for models Civitai still serves.** Anything
  delisted stays Unknown; nothing can recover it.
- Usage history and manual collections are unimplemented.
- **A several press does not check the files of a checkpoint of the selected
  family that needs what the selected one needs** (#400): one whose needs
  differ - an all-in-one beside a UNet-only file, Chroma beside Flux - is
  picked for and checked as another family is since #464. Ticked first, a
  Z-Image checkpoint whose text encoder and VAE a WebUI lacks is queued and
  its run fails ("You do not have Qwen3 state dict!", 7880, 2026-11-24); Send
  names them missing. A refusal was planned
  and left out, the owner's decision: a family told from layer names alone is
  checked against its preset's default model, and a module selected by a path
  Forge no longer lists still loads, so presses that work would be refused
  (read from the code, not run).
- **Sort by "Scanned At" means first found or last synced.** Scan Disk stamped
  every row at each scan (`scanned_at`); the walk stamps nothing.

## Learned the hard way

### Proving a change

- **prove.12** **A disk cost is measured cold.** Warm, Windows holds the
  folder listings. Sysinternals RAMMap empties the cache without a restart,
  from an admin prompt: `-Ew`, `-Es`, `-Et`. A second run straight after shows
  whether the first was cold.
- **prove.13** **A prototype times the whole answer**, not the query that
  picks a part: what is built on top of it can be most of the time.
  `tools/measure_generations.py` times the Generations tab's requests at
  scale.
- **prove.15** **A refactor is checked on real data, before and after.** Run
  every real sidecar through the old code and the new, read-only, and compare
  every field; then make one deliberate change and see the comparison catch it
  - a comparison that cannot fail proves nothing. A schema change the same
  way: HEAD's package beside the tree's, on an in-memory copy of the live
  tables, the migration's backup pointed at memory (a local script, under the
  git-ignored `tests/work/r133/`; what it once found:
  `model_manager/db/AGENTS.md`, "Saying nothing is not a value").

### The data

- **Civitai's labels are the uploader's.** VAEs and text encoders filed as
  "Checkpoint" or "LORA"; SDXL files labelled Anima; an image's `baseModel` is
  every resource's base model run together ("OtherAnima"); versions get
  deleted and 404; other tools write the version payload into `.civitai.info`
  instead of the model payload (`storage.as_model_payload`).
- **The file is the reliable witness.** Tensor names and shapes identified
  1,254 of a 1,262-file library; the rest were families Forge Neo cannot run.
- **A rule measured on one library knows only what it holds.** That library
  had no ControlNets, and its folder was not walked until 0.44.1: a ControlNet
  - shaped like the UNet it steers, refused by Forge's checkpoint detector -
  read as a bare diffusion model, and from 0.44.10 a download of one was
  moved into Stable-diffusion (#118). Found by comparing the code before and
  after the 0.44 round, not by any suite. Twelve of nineteen published
  ControlNet-folder files were taken for checkpoints; their headers are now
  a fixture (`tests/controlnet_headers.json.gz`).
- **A model trained on a library forgives that library's mistakes.** Trained on every
  image, the NSFW prompt model raised 25 of the library's 33,730 PG/PG-13 images at the
  "2%" setting, not 670: it had learned the under-rated explicit ones as PG. Out-of-fold
  scores (each image by a model that never saw its post) showed the real behaviour, and
  leaving the ones they flag out of the final training fixed it - 669 raised. Measure a
  model on its own training data before believing a number it gives there.
- **Civitai's storage now and then ignores a byte range.** With an API key, 1
  of 8 resumes got the whole file (`200`) where the rest was asked for; asked
  again, through a fresh redirect, it answers `206`. A resume asks up to three
  times before starting over.
- **Images key their hashes in either case.** `hashes` holds `"lora:name"` and
  `"LORA:name"` (5,561 of one library's keys, and 35 `"EMBED:"`); reading the
  first only lost those hashes, and a LoRA came out as two chips.
- **Civitai's image ratings miss some.** 256 of 31,745 PG/PG-13 images in one
  library had explicit prompts; Civitai rates 95% of the images using those
  words X or XXX.
- **Civitai's CRC32 is not always in zlib's byte order.** For `supe10` its list
  gives `8EAD4C97` where zlib gives `974CAD8E` (2 of 1,190 files compared; the
  other one's sidecar was another tool's). A CRC32 lookup misses such a file;
  SHA-256 finds it.
- **A version Civitai allows only for generating on its site says so in
  one place.** Its `usageControl` comes with `/model-versions/{id}` and the
  by-hash lookup, not with a search or `/models/{id}`; any value but
  `Download` makes its download answer 401, "The creator of this asset has
  disabled downloads on this file". Our 401 branch
  (`download_service.py`, since 2220995) blamed a missing API key whatever
  Civitai said (#224). A sample of about 2,000 versions found none; one
  library's sync of 4,496 found 3 `Generation` and 5 `ExternalGeneration`
  (#226), kept in `version_records` (`model_manager/db/AGENTS.md`). A lookup
  of the 20 shown versions of Civitai's Highest Rated checkpoints of the
  month found 1 `Generation` (2026-12-17); the 20 Most Downloaded LoRAs of
  the month and the 50 newest found none.
- **A generation's stored data is Forge's reading of its infotext, not the
  infotext.** `infotext_meta` stores what Forge's `parse_generation_parameters`
  hands back: the infotext's Seed, Steps, Sampler and CFG scale renamed to
  Civitai's `seed`, `steps`, `sampler`, `cfgScale` (`_META_NAMES`); `Size`
  beside the `Size-1` and `Size-2` the parser splits it into; and defaults the
  infotext never held - Hires checkpoint, Hires sampler, Hires schedule type,
  Hires resize 0 and 0, RNG CPU, Emphasis Original, and from extensions
  MaHiRo False and Rescale CFG 0, each on 47,795 to 70,097 of one library's
  70,097 images with infotext. An image without infotext stores its file
  name's fields under Forge's own names (`Seed`, `Steps`, `CFG scale`). So a
  count by key counts the stored name and the parser's defaults: #409's issue
  counted `Seed`, missed `seed` on all 70,097, and said the seed was not
  listed twice; its plan's first count took any `Hires` key for hires, and
  called hires 1,016 images whose size Forge had rounded down to a multiple
  of 8. Except a text Forge's reader refuses - a prompt weight it cannot
  read as a number, `(sky:.1.1)` (#315, 0.88.2): it is read from its own
  lines (`read_as_written`) - the prompt and negative prompt as written, the
  last line's settings by `image_text.line_params` - renamed by
  `_META_NAMES` as ever, but with no `Size-1` / `Size-2` and none of the
  parser's defaults. On 7880 such a synced image's meta held `prompt`,
  `negativePrompt`, `steps`, `sampler`, `Schedule type`, `cfgScale`, `seed`,
  `Size` and `Model` alone (2026-11-30).

### The code

- **`picked_model` reads a file and stores what it finds** - and reads,
  without storing, one the library has no row for (#404). #406's first
  plan said its window's answer "reads no file, writes nothing" while
  sharing the press's decision, which reads each family through
  `send_plan.picked_model` -> `_read` -> `record_architecture`: a header
  read, and an UPDATE of `files`, whenever the file changed since its
  stored read time. A read-only answer takes the row alone
  (`send_plan.row_model`). And `usual_settings.usual` from an image reaches
  `local_checkpoint`, which does the same for the image's own files:
  `send_usual`'s docstring said "no file" from #378 until #406.
  It reads when the row's `architecture_checked` differs from
  `identity_store.file_modified(path)`, both ISO text: a live check that
  must write nothing compares the two first, read-only, for every file the
  route names, the checkpoint it replaced included. #489's live check asked
  the pick's route on the live database before comparing them, its first
  comparison reading the text as a number (`ValueError`); compared as text
  afterwards, all ten files matched, so nothing had been written
  (2026-12-10).
- **An import inside a function hides a cycle; it does not break it.**
  `architecture` imported `file_identity` that way while `file_identity`
  imported it at the top: one moved line from failing at startup. The cut was
  in the wrong place - the database part sat in the header reader - and
  `tests/tools/check_import_cycles.py` now counts every import, wherever it is.
- **A bool is an int.** An enum checked `isinstance(value, int)` before
  `bool`, so a model's `nsfw: true` read as bitmask 1 - PG - and its own
  branch for booleans never ran. Test for `bool` first.
- **Forge Neo's Seed box is a number field**, so a seed past 2^53 reaches
  Forge rounded: 9223372036854775808 typed became 9223372036854776000 in the
  infotext (7880, twice). A replay that sets a seed through it, or a fix that
  hands one back, cannot be exact there; `--use-textbox-seed` makes it text.
- **Forge Neo:** T5 and UMT5 files load only in Hugging Face's layout; switching
  a UI preset brings back that preset's checkpoint; Flux.1 and Flux.2 share
  block names and differ in MLP width, which a LoRA's shapes show. It lists
  VAEs and text encoders by file name (`refresh_models`,
  `modules_forge/main_entry.py`): a name in two folders shows once. It writes
  `Module N` as the file's stem, untrimmed, and its parser strips the value:
  `sdxl-vae-fp16-fix .safetensors` became `sdxl-vae-fp16-fix`, which matched
  nothing - Neo's own paste misses it too - and 9 synced generations lost
  their VAE until names were compared trimmed (#246). A checkpoint's name in
  its list changes the first time it loads the file: `calculate_shorthash`
  renames its title from `x.safetensors` to `x.safetensors [abcd1234]`
  (`replace_key`, Neo's `modules/sd_models.py` 105-110, called on load at
  375). A name kept from before - a queued task's row - still loads, as an
  alias, but no longer matches the list by name. #400's Load to UI hands
  Forge's name for the file now, and the press finds the task's row by its
  file (`scheduler/several.py`); handed the new name alone, the press looked
  the task up by the old one and gave the checkpoint its usual settings - a
  side agent caught it before the commit. And Neo fills
  `sd_models.checkpoints_list` from a set of the files it found
  (`list_models`, its `modules/sd_models.py` line 133), so the order changes
  at every start; the original Forge keeps its loader's order. A list the
  extension shows sorts itself: the Resources dialog's checkpoint list showed
  Forge's order until 0.76.12. And Forge's checkpoint list keeps a file
  whose drive went after its last refresh: `checkpoint_name` names it, and its
  load fails. On 7880 (2026-11-12), the drive letter removed after the
  start, a checkpoint's own gallery Send would have selected it, and the
  Resources dialog pre-picked it ("The image comes out as made"). Send asks
  the file first (`send.away_here`); the dialog's list shows it but never
  picks it to begin with (0.78.8). With "Add network to prompt" (`sd_lora`)
  set, Neo's LoRA activation raises on a batch whose list lacks its tag - it
  appends the setting's weight as a number where its schedule check (`"@"
  in`) expects text, `extra_networks_lora.py` - and the previous run's LoRAs
  stay loaded and applied; the original Forge's has no such check. Forge
  appends that tag to a list built for the call, not to
  `p.extra_network_data`, and writes it into `p.all_prompts`, so what a
  batch loaded is read from its first prompt (#392). Read in the code, not
  seen.
- **A UI preset's slider is not what a run used.** `forge_host.extra_cfg`
  answers which slider Neo's settings show beside the CFG scale for a preset
  (`use_distill`, `use_shift`, `modules_forge/presets.py`), and Neo lists
  Shift for `xl` (-9.0, hidden by default) and Distilled CFG for `flux`. The
  loaded model decides what a run uses: an SDXL uses Shift only as a
  rectified-flow model (`backend/diffusion_engine/sdxl.py`), Flux schnell
  takes no Distilled CFG (`flux.py`), and Neo writes either into the
  infotext only when it is used (`modules/processing.py`, 720-723). #403's
  first build read the family, and would have shown a Shift on every SDXL
  task's Queue row; its suite's stand-in for `extra_cfg` left `xl` out, and a
  build review caught it. What a run used is in its infotext; `usual_settings`
  takes a Shift for an SDXL pick only where 5 or more uses recorded one.
- **Forge's paste takes a schedule type by its exact name or label, never an
  alias** (`schedulers_map`, `modules/sd_schedulers.py`, both WebUIs):
  `karras` and `sgm_uniform` are found, `SGMUniform` becomes Automatic.
  `send.match_scheduler` knows the aliases too, so what it names is not
  always what a paste sets (#506; read in the code, not run).
- **"Leave as is" is not nothing in Gradio 4.** For each output an event
  answers with `gr.update()`, Gradio swaps into the session a copy of that
  component, rebuilt from its constructor arguments. In Neo a ForgeCanvas
  copy reads pictures as arrays, and the next picture any event handed it
  raised a TypeError (`modules_forge/forge_canvas/canvas.py`, line 65) -
  Forge's own PNG Info -> Send to img2img included, after any of our sends
  into img2img since 0.56.0. A hidden loader hands a component a value, or
  leaves it out of its outputs (`scheduler/load.py`, #299). The copies cost
  less than they look: 285 controls rebuilt in about 106 ms off the WebUI,
  yet a loader with only the 225 of 316 outputs any of 107,465 stored
  images' pastes sets saved nothing - 36 ms faster at the median, 5 ms
  slower on average, a spread of 146 ms, over 51 paired Sends (#302, R10).
  Fewer outputs is not the way to a faster Send.
- **A JavaScript string function ported to Python keeps JavaScript's
  rules.** `String.replace` reads `$&`, `` $` ``, `$'` and `$$` in a
  replacement string, where Python's `re` reads `\`; `/i` without the `u`
  flag matches no character past ASCII to an ASCII one - `ſ` is not `s` -
  where `re.IGNORECASE` does. In #302's port of the chips' rename
  (`send.rename_lora_tags`), 67,112 of 134,240 renames differed without the
  `$` handling; the case rule changed none on one library, so its suite's
  own cases guard it.
- **ADetailer hands Generate one State per tab.** Its detector dropdowns
  are only among the fields Forge's paste sets (`paste_fields`,
  `forge_host.paste_outputs`), in both ADetailers (`components =
  [ad_enable, ad_skip_img2img, *states]` in each `ui.py`). #328's first
  build read the choices from Generate's inputs, found none, and changed
  nothing: five Sends on Neo looked as before.

### The environment

- To run Neo's detector outside the WebUI, put Neo's root and its
  `modules_forge/packages` on `sys.path`: with the packages alone, every
  checkpoint came out without a class.
- **A script judging NSFW levels outside the WebUI judges by the
  defaults:** `forge_host.setting` answers `DEFAULTS` when Forge's
  `modules.shared` cannot be imported. #232's measure said "0 level
  changes" without saying so, and a side agent asked. Read the owner's
  values from the WebUI's `config.json` (the same keys), and check the
  restamp's stored fingerprint (`nsfw_prompt_words`) matches before trusting
  a count: they matched there, the owner's settings being the defaults.
- **A share whose server does not answer costs its first question, not
  every one.** Windows took 42 s for `os.path.isfile` on the first file of an
  unreachable server, and answered every later one, and every `isdir`, at
  once; a server name that does not resolve took 2.6 s; an unmapped drive
  letter, nothing (#389, `tests/work/i389/probe/unc_time.py`). How long
  Windows remembers the dead server was not measured. Code that asks about
  each kept row - `held_here` on every Civitai Browser search - pays the
  first wait again once it has forgotten.
- **A junction whose drive is away reads as no folder, and `os.rmdir`
  deletes it.** On Windows `os.path.isdir` is False for it, `os.makedirs`
  inside it raises `FileNotFoundError`, and `os.rmdir` succeeds, taking the
  link itself (probed under 3.13.15 and 3.10.6, 2026-11-24). A cleanup of
  folders "we made", told from which were missing before, takes such a link
  for one of them (#436); `download_dir` hands out `models\<type>` whether
  it is there or not.
- **A file another program holds is refused its rename and its deletion
  alike.** Opened without delete sharing - an antivirus scan, the search
  indexer, a backup tool - it answers both `os.rename` and `os.remove` with
  `[WinError 32]`, under Neo's 3.13.15 and the original Forge's 3.10.6
  (probe, 2026-11-12). #390, drafted from the code on 2026-11-04, said a
  refused rename deleted the checked download; the handler's deletion was
  refused too, and the file was left on disk with nothing naming it - a
  review caught it, and the live check on 7880 showed it. Only the parts
  join, removing an unheld file, really deleted. A path that cleans up after
  a refusal is read for what Windows refuses it too. The file's shortening is
  refused too where that program shares reading alone: `os.truncate` raises
  `PermissionError` (errno 13) under both Pythons, and goes through where it
  shares writing as well (probe, 2026-12-24, #221).

## Kept elsewhere, and true here too

Rules whose main code is in another folder, which this folder's code must
keep as well:

- `model_manager/db/AGENTS.md`, "A version is one row; its files are rows of
  their own".
- `model_manager/db/AGENTS.md`, "A file is known by its path".
- `model_manager/db/AGENTS.md`, "Absent is not empty".
- `model_manager/db/AGENTS.md`, "Forge and the library spell one path two
  ways".
- `model_manager/civitai/AGENTS.md`, "`checkpointType` is inferred, not read".
- `model_manager/civitai/AGENTS.md`, "Civitai's `nsfw` search parameter has two
  states".
- `javascript/AGENTS.md`, "Markup names what it does, the same way".
- `javascript/shared/AGENTS.md`, "A gallery's Send sets up its own model
  first".
- `model_manager/api/AGENTS.md`, "A check in one route and an act in another
  race".
- `javascript/AGENTS.md`, "One stylesheet, one definition": the markup
  `ui/` builds takes the shared classes too.
