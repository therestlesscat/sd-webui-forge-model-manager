# `model_manager/db/`: the database

Everything that touches SQLite: the tables, the migrations, the queries.
`model_manager/AGENTS.md` applies here too; Claude Code loads it with this one.

## What the pieces assume about each other

### Where each rule lives

**A migration does not import today's rules.** v14 once imported the live
`nsfw.image_level`, which later learnt to read the person's settings: it
applied a rule it was not written with, during startup, and renaming the
function would have broken every older database. It carries a frozen copy.
An index is a migration too (v30), versioned like any other. Since v32 an
older copy refuses a newer database (the root `AGENTS.md`, "Two WebUIs"),
so any migration means updating both copies.

**A migration that reshapes tables keeps every value, and proves it.** "It
has to be lossless", the owner said of v37 (#231). Its first draft turned
each image's files into rows keyed by name, and lost a LoRA loaded twice in
one image (20 images in one library), the order of a generation's modules
(333 generations), and the difference between hires modules `NULL` ("Use
same") and `[]`. v37 keeps every list and path as Forge recorded them, makes
its index rows from them, and before dropping anything rebuilds every old
row from the new tables and compares each column, value and `typeof()`;
any difference raises, and the transaction leaves the old tables as they
were (`migration_v37_test`, a migration dropping a LoRA's `pass` among its
breaks).

**A migration runs at startup, in a thread of its own, and says so** (#285).
It ran when something first opened the database: with the queue on, the
queue's recovery opened it inside `app_started` and held the WebUI's start
for the whole migration; with only the Civitai Browser on, nothing did. Now
`on_app_started` starts it whatever tabs are on, and `migration_state()` -
about to run, how far it has got, or its error - is read without the
database, by ui-options and `GET /model-manager/database/migration`: the page
covers its tabs until it ends, and whatever reads the database waits. A
failed one is not run again in the same process, each request with a backup
of its own. A long migration calls `progress(text)` where it prints.

**Each migration step is committed with its version** (#391). The runner
opens a transaction for each step, writes the step's version into
`schema_info` and commits, so a run that fails keeps every step before the
one that failed, and the next start goes on from it. Before 0.80.7 the version
was written once, at the run's end, while a step backing up (`_back_up`, and
v25, v32, v37 on their own) or opening its own transaction (v48) committed
the run so far: a failure after one left those steps committed under the
start's version, the next start ran them again over the tables they had
changed, and a library at v26 or older failed at every start. Every suite had
passed: each ran a step twice on the shape it left, never after a later step
had changed it. A new database's `created_by` is written before its first
step for the same reason. #285's notice first said "the database is as it
was" - true of v42 alone - and says the update "stopped before it finished".
Each backup is the database's size: 7880's v40 library made two of 357 MB,
two seconds apart.

**A compact holds this WebUI's writes, never its reads** (#287). A VACUUM
holds the database's write lock for its whole length - 17 s for 1.8 GB on
an NVMe drive - and a writer gives up after its busy timeout, 30 s: on a
slower disk a generation recorded meanwhile would be lost. Readers go on, in
WAL mode, on the file as it was. So `_cursor`, the step every call passes
through, sets its connection's busy timeout to an hour while
`database.compacting` is up, and back on the first call after; the other
WebUI's connections cannot be told, and the question before a compact says
so. The space comes back only at a TRUNCATE checkpoint, which needs a
moment with nothing reading: SQLite's own checkpoints copy the pages back
and leave the WAL at its full size. SQLite builds the new copy in the
system's temp folder (`etilqs_*`, `tempfile.gettempdir()`), then writes it
through the WAL: the room needed is what the file keeps, twice. A new
database has a 4 KB backup from the first run: v4 copies the file before it
changes anything, whatever it holds. VACUUM kept a `files`-shaped table's
implicit rowids, gaps and all, in both WebUIs' SQLite, and packs part-filled
pages too: 7880's file kept 27,044 pages and came out at 26,208.

### The library: files, versions and rows

**A lookup by hash reads every file's row and parses its hashes, and stays
so** (#433, the owner's decision, 2026-11-24): about 10 ms live at 2,610
files, 4 to 6% of the Resources dialog's opening. Columns with indexes (0.03
to 0.15 ms, a migration) and each text parsed once in memory (2.3 ms for 7.2)
were both measured and left. What asks it for every item of a list asks it
once: `several.AskedOnce`.

**A version is one row; its files are rows of their own** (#133).
`versions` holds a Civitai version once - its details, its gallery's cursor
- and `files` each file, naming its version by `version_id`, NULL for a file
Civitai does not know, which has no row anywhere else: no table is named for
Civitai (`models`, `versions`, `files`). `model_versions` held
both in one row per file: a version with an fp16 and an fp32 was fetched,
counted and read as two, and the copies drifted - 26 of one library's 36
such versions disagreed on their gallery's cursor, and the gallery read
whichever copy came first. Reads that want a file with its version go
through `db/library.py`'s `LIBRARY`, which gives the row `model_versions`
did; writes go to the table that holds the column. What is per version -
a gallery, its cursor, a card's count - is done once per version: a sync
over several files fetches a version's gallery once (`galleries_fetched`),
and the page draws one pill per version, with a Files list under it to read,
not to pick from. Which of a version's files Send uses is decided by what each
is and where it is (`send_plan.send_files`), and the list says which.

**A table of your own images says so; Civitai's catalogue does not.** No
table is named for Civitai, as above. Your generations' tables each start
with `generation` - `generation_prompts`, `generation_thumbnails` and the rest
(v41, #284) - so `images` and `image_*` are Civitai's images alone. Until v41,
`prompts`, `image_details`, `image_thumbnails`, `image_sources` and
`removed_images` held yours beside `images`, and read as Civitai's.

**A file is known by its path; Civitai's id for it is a fact about it.**
`files` is keyed by `file_path`: what Forge loads, what a sync walks, and what
`pins` and `generation_resources` name - on purpose, so a pin or a generation's
link outlives the file going and coming back. `civitai_file_id` (with
Civitai's type for the file, fp, size, format, primary) is matched by hash,
else by name (`payload_rows.file_row`), by every sync and a download.
It is no key: a file Civitai does not know has none, one Civitai file can be
on disk twice (in both WebUIs' folders), and it is learned late and can be
corrected - a key that changes is rewritten wherever it is named.

**Absent is not empty.** Both `upsert_version` and `upsert_civitai_model` keep
what they hold when handed `NULL`, `'[]'`, `0` or Unknown. Scan Disk, reading
a thin `.civitai.info`, could not tell "this model has no trigger words" from
"this file does not mention any", and it used to write the second over the first —
blanking trigger words, dates, licences, vote counts and stored hashes. Both
are generated from one list per table (`MODEL_COLUMNS`, `VERSION_COLUMNS`,
`FILE_COLUMNS` in `db/models_ops.py`), each column with how an update treats it - overwritten,
kept when the new value says nothing, or a rule of its own - and given its
value by name. Adding a column means an entry there, or in the list of
columns written elsewhere; `upsert_columns_test.py` fails on one in neither.
It used to be four places by hand, and a column missed from the `SET` list
was written once and never updated. Nor is a value assumed where nobody said
one: a model's `nsfw` is true, false or NULL. A payload without it - a thin
sidecar's - wrote 0, over a stored 1 too, until #141; a model only sidecars
describe now takes a silent one's silence (`keep_once_civitai_said`).

**A card shows one version, chosen in one fixed order:** newest published, then
Civitai's own order (`index` in `models.versions`, whose first its page
shows), then version id and file (`SHOWN_ORDER` in `db/query.py`). Versions
share a date to the millisecond, or have none; without the tie-break SQLite
returned either, and a cover changed between loads. Anything that picks one of
several needs an order that cannot tie.

**Civitai's record of a version is kept whole, in two halves** (#229, v43).
`version_records` holds a row for each version a model's stored list names,
held or not: what the model's answer said of it (`listed`) and what the lookup
by hash said (`looked_up`, the one with `usageControl`), each with its time,
neither with the showcase images. A list written again keeps the other half
until it is asked afresh; a version the list no longer names loses its row,
and a forgotten model takes its rows (`prune_orphans`). On one library, 4,498
rows in 15.4 MB, about 3.6 KB each: both halves carry the version's notes.
Only the lookup half keeps each listed file's hashes and the name on disk;
the model's stored list (`models.versions`) keeps no hashes, 0 of 5,750
listed files on one library: count files by hash from `looked_up`.

### Civitai's images

**A Civitai image is stored once, whatever galleries show it** (#283, v42).
An image is in the gallery of every resource it used, and was stored again for
each: 7,742 of one library's 117,142 images had copies, 1,333 of them
differing - each gallery fetched at another time. `images` holds what search
and grouping read of it, narrow; `image_records` Civitai's record, whole, the
source; `image_resources` and `image_prompts` are made from the record when it
is written, never the source; `image_galleries` which versions show it, where,
and its level - on each gallery row, as every filter by level starts from a
gallery and the grid asks each version's worst level at once. The newest fetch
is the record for every gallery, except that a fetch without generation data
keeps the stored record's (`carry_generation_data`): Civitai's image list
carried no prompts, and the website route that added them is asked no more
(#459), so a fetch for one gallery would have emptied every other's. A gallery replaced or
cleared takes only the images no other gallery shows (`forget_unshown`). The
Civitai Images tab reads a level once, into a temporary table in memory, as
the Generations tab does (`GalleryOps.level`).

**A version's images are those that name it and those its gallery shows.**
`image_resources` has rows only for what an image's `civitaiResources` lists,
and many uploads list nothing: in one library 7,642 gallery images with
settings, over 68 checkpoint versions, named no checkpoint. A read by
`image_resources` alone misses them, as the usual settings did until 0.110.3
(#506); the Civitai Images tab reads both (`_BY_VERSIONS`, #336).

**The rows made from a record follow the ComfyUI switch; the record does not**
(#232). Its prompt rows, settings row and level are worked out by
`images_ops.derived_rows`, from the record's data filled from its ComfyUI
graph once `comfy_judged` is set in `schema_info` - in a new database at once,
in a library from before only once it is turned - and from Civitai's alone
before. The record stays Civitai's: a fill stored in it
would be carried over by a sync as Civitai's, and the image never looked up
for Civitai's own prompt. `insert_images` reads the switch on its own
transaction's cursor once it holds the write lock (`BEGIN IMMEDIATE`, where
its caller has not taken it): read before, a store that waited for the lock
while Fill turned the switch wrote its rows unfilled after Fill had passed
them. The restamp reads it once a pass. Fill (`ImagesOps.fill_stored`)
rewrites a library's rows from before with `UPDATE` and an `INSERT` of a
missing settings row, never `INSERT OR REPLACE`: an image a gallery removed
while Fill ran would come back. And the restamp writes a level only where the
image still holds the one it read: its pass reads every record, then writes,
and a restamp the other WebUI started before Fill wrote its older levels over
Fill's, with no notice left to put them right.

### Your generations

**Your images are narrow rows; their details are kept apart** (#231, v37).
Lists, groups and filters read `generations` and `generation_images`, about
45 bytes a row; `generation_details` and `generation_image_details` hold what one tile
or one Send reads, the lists and paths exactly as recorded; `generation_prompts` holds
each text once, with `grouped_as` - the row holding its text with its
spacing tidied, 0 when nothing is left - and its trimmed `length`.
`generation_resources` is an index made from the recorded lists - each file
an image used, by role and place, in the library's spelling, followed when
the sync moves a file - never the source. A read picks its part in SQL
(`Scope` in `db/generations_ops.py`) and only then reads its tiles. Rows of
33 KB a generation and 4 KB an image, as v36 had, cost a page each to read
whatever column a list wanted.

**A prompt row lives as long as something names it** (#248, v40): a
generation's or an image's prompt or negative prompt, or a prompt it heads.
Every delete collects the prompts its rows named and drops those left
unnamed, at the end of its own transaction (`drop_unused_prompts`) - after
Force sync's new rows are written, so a prompt they name again keeps its
number. Until 0.58.9 no delete did: a Remove folder of 75,618 images left
5,266. One index per naming column makes each look one lookup; without
them a Remove folder freeing 2,235 prompts took 36 s. A writer that looks a
prompt up takes the write lock first (`_write_lock`), or a delete between
the lookup and the write leaves a row naming nothing. Civitai's images take
it in `insert_images` before its first read (`BEGIN IMMEDIATE`, where the
caller holds no transaction), so the ComfyUI switch and the prompts are both
read under it: until 0.81.5 a gallery's next batch looked its prompts up
before taking it, and `image_galleries_test` checks it now (#382).

## Learned the hard way

### Proving a change

- **A harness that runs the migrations opens its connection as
  `_get_connection` does** (`row_factory = sqlite3.Row`). v37 reads each row
  by name (`_v37_row` falls back to `cursor.description`, which is None
  there): #391's real-data runs on a plain connection failed at v37 under the
  old runner and the new alike, `TypeError: 'NoneType' object is not
  iterable`, while every empty-database case passed - v37 had no row to read.
  `migration_rerun_test` opens its connections so.
- **Measure on a database file, not in memory.** For #231, reading today's
  columns with indexes measured 37 to 153 ms on an in-memory copy and was
  recommended; on a file the same queries took 158 to 747 ms. A side agent
  caught it.
- **Gate what is costly on the case that needs it.** The tie-break read
  Civitai's order from JSON: for every version, +13.6 ms a grid query;
  counting ties with a window, +25 ms; asked only where an indexed `EXISTS`
  finds a tie, +3 ms. Time each part. A window sorts every row it numbers,
  with every column: numbering a version's files in the grid's wide rows took
  a 50-card page from 40 ms to 70; the same count from a narrow grouped CTE,
  joined, to 43.
  A subquery per row inside a `GROUP BY` runs again for each use: the
  Generations tab's LoRA combination took 4.5 s at 10,000 images, and 55 ms
  as a CTE joined once (#231).
- **A join order is fixed for a level, not case by case.** Grouped by base
  model, SQLite joined the part before each image's key was known, and
  looked the key up once per group of the part: 431 ms against 64 for the
  images alone, at 75,682 images in 14 groups. `CROSS JOIN` fixed that level
  (1,583 ms to 735) but took a part found by index from 1 ms to 136, and
  sectioned levels 21 to 47 ms slower. Asked "aren't there better answers?",
  the owner was right: four reads each worked the level out again, and one
  indexed pass replaced them (Single pass, #259).
- **A migration's check is held to the library's size.** v42's first check
  of each image's date asked each row about its image's other copies, and
  read the whole old table again per row: every suite passed, and at 127,000
  rows the migration never finished. A work check holds it now
  (`migration_v42_test`: four times the images, under six times SQLite's
  virtual machine steps); the live library migrated in 13.0 s, 117,142
  images.
- **A migration meets databases it was not written for.** Suites build
  partial ones: `image_galleries_test` has no `models` table, and v46's
  `ALTER TABLE` raised there until it checked. An older migration's suite
  migrates to `SCHEMA_VERSION`, not to its own version:
  `generation_inputs_test`'s "every other table as it was" broke on v46's new
  column, the first later migration to change a table. Its dump now lists
  what later migrations add (#262).

### The data

- **Forge and the library spell one path two ways** - case, which Windows
  ignores and SQL does not. Compare paths with `COLLATE NOCASE`
  (`library_spelling`), never `=`. A version's row by its path goes through
  `_stored_spelling` (`db/models_ops.py`) - the exact spelling first, then
  ignoring case: 0.44.8 did that for the upserts alone, and every other read
  and write by path missed a file a walk spelt another way, which a sync then
  hashed and looked up on every run (#120).
- **Civitai's meta holds whole numbers past 64 bits.** 25 of one library's
  stored seeds are past 2^63, and `sqlite3` raises `OverflowError` binding
  them: v48 would have failed on them, and every later fetch of those images.
  `db/params_table.py` keeps such a value, and a meta that is not an object,
  as no value (#378). A new column filled from a record's meta needs the
  same guard, `sqlite_whole`. So do your images' `seed` and `subseed`
  (`_record`, #232): Forge takes a typed seed of 2^63, ComfyUI's run to
  2^64 - 1, and the recorder lost such a generation whole.

### The code

- **Stamp what SQL filters on.** A per-image check is cheap in the browser, on
  a page of images; across the grid's queries it was 2.7 s against 4 ms.
- **`library_files` asked for models and versions at once scans `files`.**
  Each alone is found through its index; the two in one `OR` are not
  (`EXPLAIN QUERY PLAN`: `SCAN f`): 3 to 6 ms on a library of 3,504 files,
  against 0.01 for either alone. The Civitai Browser's ownership and the
  Resources dialog's MM ask so. #268's posted plan called it "one indexed
  read", unmeasured (2026-12-26).
- **Choose the page, then look up its details.** Filter, group, sort and limit
  first; per-row lookups after. With an index in the order the lookups read.
- **SQLite reads a row's whole page, whatever column is asked for.** Every
  image's level, from v36's 3 KB rows: 262 to 375 ms; with the small columns
  first in the row, 286; through an index holding it, 2.6; from a narrow
  table, 7. A row larger than a page spills to overflow pages, read only as
  far as the column asked for: there, small columns first is what helps (10 KB
  rows, 12 ms against 44). And it may pass over a covering index for a lookup
  by row id: each image's prompt looked up by id read the prompt's text row,
  130 ms at 76,000 images, and 26 with
  `INDEXED BY idx_generation_prompts_lookup` (#231). The same `INDEXED BY` on
  a LEFT JOIN nothing reads keeps it: SQLite drops an unused LEFT JOIN only
  when the lookup it picks returns at most one row - the rowid, or a UNIQUE
  index with every column matched by `=` - or the query is DISTINCT.
  `INDEXED BY idx_image_prompts_lookup (id, grouped_as, length)` forces a
  lookup on its first column alone, which SQLite does not count as one row
  though `id` is the rowid; declared UNIQUE, the same index kept the join too
  (3.50.4 and 3.37.2). The Civitai Images level joined `image_prompts` so in
  every build until 0.82.10, and read it nowhere in the fill: 382 to 388 ms
  with the join, 181 to 184 without (#434). Each read names what it joins now
  (`_joins`).
- **A CTE read by two `IN`s is worked out once for each, if SQLite can flatten
  it.** Each `x IN hitN` is a subquery of its own, and a plain CTE is
  flattened into each: until 0.82.11 the Civitai Images search's
  `prompt_id IN hitN OR negative_id IN hitN` scanned `image_prompts` twice a
  word, 798,828 `LIKE` calls for 399,414 prompts, and the Generations tab's
  its table four times a word, 8 to 12 in its view of tasks. SQLite's
  default of materializing a CTE used more than once does not reach one it
  can flatten, in either WebUI. `AS MATERIALIZED` stops the flattening in Neo's
  SQLite 3.50.4 (399,414 calls; the fill 1.67 s to 1.10 s), and the original Forge's
  3.37.2 accepts it and ignores it (798,828; 1.55 s either way). A body SQLite
  cannot flatten is materialized once in both:
  `AS MATERIALIZED (SELECT DISTINCT id ...)` made 399,414 calls in both (1.16
  to 1.19 s), with the same rows for one to three words. Elsewhere
  `MATERIALIZED` costs: read once, or narrowed by the outer query's filters, a
  made-up 200,000-row table took under 0.1 ms flattened and 53 to 67 ms
  materialized. Read the plan under both WebUIs' SQLite (`MATERIALIZE hits0`
  once) and time both ways. One scan for every word of a search is quicker
  where every word is found (11 words 3.1 s, four a scan 3.6), but it pays
  for all of them where the first is found nowhere, 30 words 5.1 s for 1.2
  until 0.82.11, and preparing it grows with the square of the words - so a
  scan answers for four, 1.0 s there, though 62 ms for 39 on 60,000 texts of
  100 characters
  (`PromptTable.scans`, #434).
- **A table holding another source's facts is built from that source's
  fields, not from the old table's columns.** v32 split `model_versions` into
  what it held, and Civitai's own id for each file - which a sync, a download
  and a scan all had in hand - was found missing only once a column wanted it.
- **Saying nothing is not a value, in a merge or a view.** v32's merge of a
  version's copies took "the first that says something", and a version whose
  only copy said Unknown came out NULL - read as PG; `LIBRARY` defaulted every
  NULL stat to 0, meant only for a file with no version. Where no copy says
  more, keep what they hold; default only the rows the default is for.
- **Temporary data is not in memory by default.** Both WebUIs' SQLite
  (`TEMP_STORE=1`, `cache_size=-2000`) keep 2 MB of a temporary table, a
  materialized CTE or a sort in memory and write the rest to a file in the
  system's temp folder: Single pass's table in a file was 21 to 26% slower
  than in memory (base model 343 ms against 272). `PRAGMA temp_store =
  MEMORY` is per connection; changing it deletes every temporary table and
  frees their memory (a held table, 73 MB of the process to 57), and setting
  the value it already has deletes nothing. "Temporary tables live only in
  memory" was said in #259 until a side agent checked.
- **A materialized CTE has no index of its own:** SQLite may build an
  automatic one for an equality join on it, for that statement alone
  (`AUTOMATIC COVERING INDEX` in the plan, both WebUIs), never for a range or
  an order. One statement holding a level's images lost to an indexed
  temporary table by 14 to 66 ms a level (#259).
- **Top N of each group: a cutoff through an index, not `IN (... LIMIT)`.**
  `lv.id IN (SELECT ... WHERE x.u = part.u ORDER BY sk DESC LIMIT 4)` read
  the table again for each part row: 3.8 s at the top level. `sk >= (SELECT
  sk ... ORDER BY sk DESC LIMIT 1 OFFSET 3)`, on an index on (u, sk): 1 ms
  (`_TableLevel.previews`).
- **`x IN (SELECT key FROM a wide table)` can read the whole table first.**
  The Civitai Browser's marks of stored images alone, written
  `image_id IN (SELECT image_id FROM image_records)`, made a list of every
  record before answering: 916 to 934 ms at 333,212 records for 100 or 400
  ids, under 3.50.4 and 3.37.2 alike. At 20 ids SQLite took another plan
  (0.010 ms), so a small check never shows it. `EXISTS (SELECT 1 FROM
  image_records c WHERE c.image_id = t.image_id)` looks each one up by its
  key: 0.04 to 0.20 ms, the same answers (#440, 0.87.5). A work check that
  counts SQLite's steps with thousands more rows stored catches the slow
  form (`image_ratings_test`).
- **A facade call inside another's transaction commits it.** Each
  `ModelsDatabase` method opens a `_cursor` on the thread's one connection,
  and `_cursor` commits when it exits (`database.py`, `_cursor`). #232's
  first plan read a setting through `get_info` from inside `image_level`,
  which runs inside `replace_first_page`'s one transaction: the half-done
  gallery replace would have been committed. A build reviewer found it. A
  read in there goes through the caller's own cursor, or a connection of
  its own.
- **A database is read read-only through `_read_only_address`, never
  `Path(p).resolve().as_uri()`.** That address puts a share's server in
  the host, which SQLite refuses whatever its version - "invalid uri
  authority: server", or through `\\localhost\...` "unable to open
  database file" (3.50.4 and 3.37.2 alike, probed 2026-11-21). Nor by plain
  path: even with `PRAGMA query_only = ON`, it copies a `-wal` a killed
  writer left into the file (#431). The helper's docstring has the rules.
  `_read_comfy_switch` still reads by plain path (#428's "Not in this
  plan").
