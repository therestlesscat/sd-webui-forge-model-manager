# SD WebUI Forge Model Manager

A model manager for Stable Diffusion WebUI Forge, in both Forge Neo and the original Forge.
It lists the models on your disk with their Civitai details and galleries, keeps every
image you generate with the settings that made it, and lets you search Civitai and
download from it without leaving the WebUI.

It adds five tabs. Each can be turned off in the settings, and turning one off deletes
nothing it holds:

- **Model Manager** - your library: every model on disk, with its Civitai details,
  versions and example images.
- **Civitai Browser** - search Civitai, and download into the right model folder.
- **Generations** - every image you generate, with its prompt and settings, to search,
  group and send back to txt2img.
- **Civitai Images** - every Civitai image stored for your library, in one tab. It is off
  until you turn it on.
- **Queue** - generations kept to run later, one at a time, while you go on working.

https://github.com/user-attachments/assets/7d7a97c0-7513-42da-a954-bf23b3f74a96

[Watch it in better quality on YouTube](https://youtu.be/HCHe44Yp-QU)

## What's new

**Civitai Images (0.57, 0.60, 0.87, 0.92).** A tab of every Civitai image stored for the
models in your library, laid out as the Generations tab lays out your own. Search them by
prompt, group them two levels deep - by model, base model, type, size, prompt, LoRAs or
day - and narrow them with Filters: models by name, base models, commercial uses, types,
images or videos. Order puts them newest first, oldest first, by their checkpoint's name or
by image id, or shuffled by a seed. Rate gives an image the NSFW level you see in it, or
hides it from every gallery. The tab is off until you turn it on, in the settings window's
Tabs group.

**A queue for your generations (0.50, 0.82).** Press Queue beside Generate, in txt2img or
img2img, and the generation is kept as a task instead of run: its checkpoint, VAE and text
encoders, every setting, its scripts and ControlNet units, and the images it was given.
The Queue tab runs the tasks one at a time while you go on working, with the page closed
too; a restart keeps the tasks, and the queue waits for Start. A task's row says what it
ran with and, once it has completed or failed, how long it took.

**One generation, several checkpoints (0.76).** Press Several checkpoints… under Generate
in txt2img and tick your checkpoints, or tick Select several in an image's Resources
dialog. Generate and Queue become Generate for N checkpoints and Queue for N checkpoints:
one task makes your generation with each checkpoint in turn, each with its own usual
settings - at once with Generate for N checkpoints, which runs it next. The Generations tab
shows it as one tile, opening onto each checkpoint's images.

**Images from other tools (0.77, 0.81).** Sync images reads the prompts and settings that
SwarmUI, Fooocus, InvokeAI, NovelAI, Easy Diffusion, ComfyUI and other tools write into
their images, where it read only Forge's. From a ComfyUI workflow it reads the checkpoint,
LoRAs, VAE and text encoders too. Those images are searched, judged for NSFW and sent like
your own, with a checkpoint you pick where the image names none.

**Send from the Civitai Browser (0.91).** A model's images in the Civitai Browser have Send
to txt2img and Send as…, as in the Model Manager: try a model's examples with one of your
checkpoints before you download it. The image's data is fetched from Civitai when you
press, which needs your Civitai API key.

Every change, version by version, is in [CHANGELOG.md](CHANGELOG.md).

## Installation

1. Open SD WebUI Forge
2. Go to **Extensions** -> **Install from URL**
3. Paste: `https://github.com/therestlesscat/sd-webui-forge-model-manager.git`
4. Click **Install**
5. Restart the WebUI

At each start, until it is installed, the extension asks pip for `blake3`. It is optional
and used only as a hash fallback: without it, as in the original Forge, BLAKE3 hashes are
not read.

**Updating**: each tab's header says when a newer version is out, beside the version.
Update from **Extensions -> Check for updates**, then **Apply and restart UI**. A note at
the top of a tab says if an update asks for anything - a sync with every header read
again, say. If Forge Neo and the original Forge share one database, update the extension
in both before starting either.

## Getting started

1. Open the **Model Manager** tab. Its introduction, at the top, walks you through the
   first steps, with buttons for them.
2. Click **Sync** to read the models on disk and fetch their Civitai details.
3. Set your filters and click **Load Models**.
4. Click any model card to open its details, its versions and its example images.
5. To find new models, search in the **Civitai Browser** tab; a download is saved under its
   type's folder and joins your library.
6. Generate as usual: the images appear in the **Generations** tab, and under each model
   they used.
7. To run a generation later, press **Queue** beside Generate, then **Start** in the
   **Queue** tab.

## A look around

### Your library, at a glance

Every model on disk in one grid, with its Civitai preview. Filter by type, base model,
NSFW level, file size, licence terms and more, then sort by name, size, rating, downloads
or date. Pin the models you come back to: they get a tab of their own above the grid.
Save Search keeps the filters, and the tab opens with them next time.

![Model Manager grid with filters](docs/images/mm-grid.png)

### Everything about a model, in one panel

Click a card for its trigger words, tags, description, creator, licence terms and the
NSFW breakdown of its gallery. Versions of the same model are grouped, and a selector
switches between them - including the versions you have not downloaded, as Civitai listed
them at the last sync, each with a Download.

![Model details panel](docs/images/mm-details.png)

### Example images you can reuse

The model's Civitai gallery, with each image's prompt and settings. One click sends them
to txt2img, with the sampler, scheduler and VAE matched against what you have installed,
and the image's LoRAs and embeddings laid out as chips under the prompts: click one to
put it in the prompt or take it out, or to download it if you do not have it. A banner
says how many images are hidden as NSFW, for having no usable prompt, or both, with a
switch for each: the NSFW one is three buttons, Safe, All and NSFW, the last showing the
explicit images alone.

![Image gallery with generation parameters](docs/images/mm-gallery.png)

### Every image you generate

The **Generations** tab has every image you have generated and saved, newest first,
whatever model made it. A batch is one tile, opening onto its images; a click opens an
image large, with its prompt and settings, and the arrow keys step through them all.
**Group by** gathers images that share something - the prompt, as written or as
generated, the base model, the model, the LoRAs, the size, the day - or two of them: by
model, then prompt, each model is a row with its prompts under it. **Rate** sets an
image's NSFW level where the prompt got it wrong; **Select** ticks batches and images to
delete at once, the files too if you choose. Send puts an image back in txt2img or
img2img with the preset, checkpoint, text encoders and VAE it was made with.

![Generations tab: batches and images, newest first, with the toolbar and NSFW banner](docs/images/generations-grid.png)

![Generations tab grouped by model](docs/images/generations-grouped.png)

### Your own generations, by model

Beside a model's Civitai images, a tab of the images you have generated with it - with
the checkpoint, or with any LoRA, text encoder or VAE it used. Each generation is one
card: its image, or its batch as a grid, with the settings from its infotext. Send puts
them back in txt2img or img2img as Forge's PNG Info would; Delete, or Select for several,
removes the record, and the image files too if you tick the box beside it. Recording
starts once the extension is installed, and can be turned off in its settings.

![A model's Your generations tab: a card per generation](docs/images/mm-your-generations.png)

### Generations, queued for later

Press **Queue** beside Generate, in txt2img or img2img, and what Generate would run is
kept as a task: the checkpoint, VAE and text encoders, every setting, the scripts and their
arguments - an X/Y/Z plot, ControlNet's units with their images - and the images it was
given. The **Queue** tab runs the tasks one at a time, in the order they were queued, each
with its own checkpoint, while you go on working; it carries on with the page closed, and a
restart keeps the tasks. A bar along the running task shows how far along it is. **Pause**
lets it finish and starts no other; **Stop** ends it, keeping what it made. A click on a
task shows everything it holds, and **Load to UI** sets its tab up with it again; **Show
images** opens the Generations tab on the images it made. **Retry** queues a copy, with the
same seed or a random one, and **Select** ticks several to retry or delete at once.

![Queue tab: the running task with its progress bar, the tasks waiting, and History](docs/images/queue.png)

### Keeping it in sync

**Sync with Civitai** reads your model folders - adding new files, forgetting deleted ones -
identifies new files by hash and fetches their Civitai metadata, and says what it is about to
do before it does it.

![Sync dialog](docs/images/mm-sync.png)

### Finding new models

Search Civitai without leaving the WebUI, by name, type, base model, tag and file size.
Models you already have are marked **Owned**, with a jump to them in the Model Manager.
Four checks Civitai cannot make are done here: **Only Show Models with SFW images** leaves out models
whose first example images include anything NSFW, **Only with usable prompts** keeps
only models whose images have a prompt worth reusing, **Hide models in my library** leaves
out the ones marked Owned but for those with a newer version, and the **Paid and Early
Access** switch shows every model, hides those whose card shows a version that costs Buzz,
or keeps only the models with such a version. Results stream in as they are found.
Save Search keeps the search, and runs it the first time the tab is opened.

![Civitai Browser search results](docs/images/cb-search.png)

### Downloads you control

Downloads land in the folder for their model type, are checked against Civitai's
SHA-256, and are complete once the model is in your library, so it can be opened in the
Model Manager straight away. Two run at a time, each with its speed and the time it has
left. A waiting download can be started now, moved up or down, or cancelled; a running one
paused, and resumed from where it stopped - after a WebUI restart too. The list keeps its
order whatever each download is doing.

![Downloads panel: two downloading with speed and time left, two waiting with Start now and up / down](docs/images/downloads.png)

### Notes, and what is new

Each tab says, at its top, what is new since your last update and what to do about it -
a button does it where one helps, such as opening the sync dialog with the right box ticked.
Each tab also has an introduction, with buttons for its first steps. One click dismisses a note;
the settings window's **What's new** keeps them all. When a newer version is out, each
tab's header says so beside the version, and its **Feedback** button opens a new GitHub issue
or an anonymous feedback form.

![A tab's notes: an introduction, with buttons for its steps, on a pile of six](docs/images/notes.png)

## Model Manager

Browse and organize the models already on disk.

- **Grid view** with thumbnails, configurable card size, and paginated loading
- **Filters**: search, type (one, or several with Select several), base model, NSFW level
  (max or contains mode), Civitai data present, bookmarked, minimum version count, file
  size, and licence terms (commercial use, sharing merges or derivative models, applying a different
  license to them). **Save Search** keeps them, in the database, and
  the tab opens with them; a right-click on it forgets them
- **Pins**: pinned models get a **Pinned** tab above the grid, the rest an **Unpinned**
  one; a pin is kept by the model, or by the file for one Civitai does not know
- **Type from the file itself**: a sync reads each file's tensor names and shapes, so a
  VAE shared on Civitai as a "Checkpoint" is filed as a VAE, LoRA formats are told apart
  (LORA, LoCon, LoHa, LoKr, DoRA, LyCORIS Full), and files Civitai does not know get a
  type too. `.ckpt` and `.pt` files are read without running anything in them. Until a
  file has been read, its Civitai type is used
- **Sort** by name, file size, file modified, published, scanned, downloaded, updated,
  rating, or download count
- **Version grouping**: versions of the same model are grouped, with a version selector
  in the details panel. A card shows the newest you have; where two share a date, the one
  Civitai lists first. It lists every version Civitai has, as of the last sync, with the
  ones you have marked; one you do not have shows its details and a Download, followed in
  the same downloads panel as the Civitai Browser's
- **Details panel**: trigger words, tags, description, creator, rating, per-level NSFW
  breakdown, licence terms, and the full Civitai image gallery with generation parameters
- **Send to txt2img** from any gallery image, including sampler, scheduler, VAE,
  and resource matching against your installed models. For Flux, Qwen-Image, Wan and
  Forge Neo's other newer models it also switches the UI preset and selects the text
  encoders and VAE the model needs, read from the model file itself. In a LoRA's or a
  VAE's gallery that model is the image's own checkpoint when you have it, else the
  LoRA's, else the image's checkpoint as Civitai describes it (asked once, remembered)
- **Videos**: a Wan text-to-video example is sent with its frame count and size, read
  from the video. An image-to-video model goes to img2img instead, starting from the
  video's first frame (or the still, in its gallery), with denoising at 1
- **LoRA and embedding chips**: after a send, the image's LoRAs, LoCons and embeddings
  appear under the negative prompt, named as your files are - one chip per LoRA, however
  many ways the image names it. A click puts one in at the
  image's weight (0.5 when it gives none) or takes it out at any weight; an embedding
  goes to the prompt the image used it in. A LoRA the prompt names differently from
  your file is renamed to it, unless *Update LoRA tags in the prompt to your file names*
  is off. **Clear** removes the chips and leaves the prompts alone
- **Missing resources** can be downloaded from their chip or from the image's
  **Resources** dialog: the version the image used. Where Civitai has deleted that
  version, the chip says so and a press downloads the model's newest; the dialog says so
  and offers the newest by name, on a button of its own. Resources Civitai does not know
  are shown as such, with nothing to click. A checkpoint's row, held or not, says the family
  and the base model of the version the image used, when they are known
- **Bookmarks**, per-model force re-sync, and model deletion (removes the model plus its
  sidecar metadata and preview files)
- **Sync** finds new model files on disk, and fetches their Civitai metadata by file hash

## Generations

Every image you generate, in one place. Recorded as Forge saves it, with the prompt as you
typed it and as each image was made, the infotext, every setting, and the LoRAs each
image of a batch used.

- **Grid** of batches and images, newest first, loading on as you scroll; **Preserve
  order** keeps every tile one column, strictly newest first
- **Search** the prompts and negative prompts, as generated or as typed: every word must be
  there, and a quoted phrase counts as one; `task:17` shows what task 17 of the queue made
- **Group by** prompt (as written or as generated), base model, model, LoRA combination,
  size or day - or two at once, from the menu's "then by" list: the first grouping is a
  row across the grid, the second its groups under it
- **Viewer**: the image large, its prompt and settings beside it, the arrow keys or the
  wheel through every image
- **Rate** an image's NSFW level, or a whole batch's, where its prompt misled the filter
- **Select** batches and images - shift-click for a range, Select all loaded - and delete
  them at once, asked once, the files too if you choose
- **Send** to txt2img or img2img, with the preset, checkpoint, text encoders and VAE the
  image was made with; **Show model in Model Manager**, from a tile's ⋯ menu, opens it there

## Queue

Generations kept to run later, one at a time, while you go on working.

- **Queue**, beside Generate in txt2img and img2img: what Generate would run, kept as a
  task - the checkpoint, VAE and text encoders, every setting, the scripts and their
  arguments, ControlNet's units with their images, and the images it was given
- **Start** runs the pending tasks in the order they were queued, each with its own
  checkpoint, VAE and text encoders, through Forge's own Generate: its progress, scripts and
  saving all apply. A task whose checkpoint or VAE is gone fails rather than run on another.
  The queue carries on with the page closed; a restart leaves it stopped, the tasks kept
- **Pause** lets the running task finish and starts no other until **Resume**; **Stop**
  ends it, keeping the images it made. Forge's own Interrupt stops the task, and the queue
  goes on
- **Active** and **History**: what each task asks for - checkpoint, VAE, size and hires
  fix, sampler, steps, batch - and how many images it made; the running one has a bar
  showing how far along it is
- A click on a task shows everything it holds; **Load to UI** sets its tab up with it
  again, checkpoint and VAE included; **Show images** opens the Generations tab on what it
  made
- **Retry** queues a copy, with the first run's seed or a random one; **Delete** removes a
  task, with the images it made or without; **Select** ticks several, shift-click for a
  range; **Clear history** hides the ended tasks
- A task that uses an extension no longer installed asks before it runs: without it, or
  not at all
- **Generate asks first** when it would make more than 4 images - batch count times batch
  size, a setting: generate, queue the run instead, or cancel
- Your own generations go first: the queue waits for them before each task
- Two WebUIs sharing one database each keep a queue of their own

## Civitai Browser

Search Civitai and download directly into the right model folder.

- Search by query, type, base model, tag, period, file size and sort order, with results
  streamed in as they are found; **Save Search** keeps the search, and runs it the first
  time the tab is opened
- **Ownership detection**: models you already have are marked as owned, with a
  "Show in Model Manager" jump
- **Usable-prompt filter**: only show models whose images carry a prompt plus
  steps/sampler/CFG
- **Hide models in my library**: leave out the models marked Owned, the page filled from
  the rest; one Civitai has a newer version of stays, marked New version - pick a Base Model
  to keep only those with a newer version for it
- **Paid and Early Access**: **Hide** leaves out the models whose card shows a version that
  costs Buzz, the page filled from the rest; **Only** keeps just the models with such a
  version, the one the card shows or an older one. Under Only a card stands for its
  model's newest paid version, and with a Civitai API key its badge says the price -
  "Paid · 7,000 Buzz", a sale's list price struck through - and a model opened from it
  shows the price of the version picked
- Image gallery read live from Civitai, a page at a time, with Load More
- **Downloads**, shared with the Model Manager: as many at a time as the settings say -
  two unless changed - with progress, speed and time left; a waiting one started now,
  moved up or down, or cancelled; a running one paused and resumed from where it
  stopped, after a restart too; Pause all and Resume all.
  A configurable destination folder template, a SHA-256 check against Civitai's, the
  model added to your library before the download counts as complete, and a WebUI
  model-list refresh

## Settings

In the settings window - the gear at the top right of each tab - or under **Settings ->
Model Manager**, in eleven groups by what the settings are for. Both edit the same values; each
setting is named there by what it does, and on Forge's page by a name that stands alone.
Inside a group, a setting for one tab sits under that tab's heading, and one that depends
on a switch sits under it, greyed while the switch is off. The window lists the groups on
the left, each with the count of settings it shows; pressing one shows it alone. A tab's gear
opens on that tab's settings, beside All settings; All / Changed lists only the settings
that differ from their default, each with Reset; the search finds a setting by every word
typed, in its names, its description and its tabs. Each tab's switch comes first,
in the Tabs group: a tab switched off does nothing at all, and the window shows only the
settings of the tabs that are on. One switched back on that
needs a page reload or Reload UI to return says so, and offers it - beside **Restart WebUI**,
which starts the server and the page afresh for the cleanest slate, where the WebUI was
started by its own script. With every tab off, the window goes with them: the switches come
first under **Settings -> Model Manager** too.

The settings, with their defaults and what each does, are listed in
[docs/settings.md](docs/settings.md).

### Text encoders and VAEs for newer models

Flux, Qwen-Image, Wan and the other newer models Forge Neo runs need text encoders and a
VAE that an image's generation data never names. Put text encoders in
`models/text_encoder` and VAEs in `models/VAE`. Forge Neo's
[Download Models](https://github.com/Haoming02/sd-webui-forge-classic/wiki/Download-Models)
page lists them all.

| Preset | Needs |
|--------|-------|
| Flux.1 / Chroma | CLIP-L, T5-XXL, Flux VAE (`ae`). Chroma: T5-XXL and `ae` only |
| Flux.2 Klein | Qwen3 4B (4B) or Qwen3 8B (9B), Flux.2 VAE |
| Lumina Image 2.0 | Gemma 2 2B, Flux VAE (`ae`) |
| Z-Image | Qwen3 4B, Flux VAE (`ae`) |
| Anima | Qwen3 0.6B, Qwen-Image VAE |
| Wan | UMT5-XXL (Hugging Face layout), Wan 2.1 VAE |
| Qwen-Image | Qwen2.5-VL 7B, Qwen-Image VAE |
| Qwen-Image 2.1 | Qwen3-VL 8B, Qwen-Image 2.1 VAE |
| Krea 2 | Qwen3-VL 4B, Qwen-Image VAE |
| ERNIE-Image | Ministral 3 3B, Flux.2 VAE |
| PiD | Gemma 2 2B IT; the VAE depends on the model |
| MOSS-Image | Qwen3.5 9B, Flux.2 VAE |

When nothing is set, Send to txt2img uses Forge's saved choice for the preset if it is
the right kind of file, and otherwise the file with the highest precision. A file named in
the settings comes before both. A missing module, or a named file Forge does not list, is
reported in a notice.

## Data storage

Metadata lives in a SQLite database (`models.db` in the extension folder by default),
with your generations, your pins and saved searches, the downloads waiting to be resumed,
the queue's tasks, and which notes you have dismissed. The images a queued task was given
are files in `queue-inputs`, in the WebUI's folder unless the settings name another, and
are deleted with the task.
Before an update that rebuilds one of its tables, a copy is written beside it
(`models.db.backup_<date>_<time>`). Forge Neo and the original Forge can share one
database; keep the extension at the same version in both. Sidecar files written next to
each model stay compatible with other Civitai extensions:

```
model.safetensors
model.civitai.info     <- model + version metadata
model.preview.png      <- thumbnail
```

## NSFW levels

The extension uses Civitai's NSFW levels: PG, PG-13, R, X, XXX, Blocked.

The effective level for a model is the maximum of:

- Model-level NSFW rating
- Version-level NSFW rating
- Highest image NSFW rating

Civitai's raters miss some images. An image rated PG or PG-13 whose prompt reads as
explicit is treated as X everywhere: grid previews, both galleries, and the SFW filters.
Its badge reads "X · prompt". Two things decide it - or, with **NSFW detection** set to
Word list, the words alone:

- **A prompt model**, trained on image prompts - their words, pairs of words, negative,
  ADetailer and hires prompts, and the resources they used - to tell the prompts of images
  Civitai rates X or XXX from PG or PG-13 ones. It was trained on 762,000 prompts from the
  thousand Civitai models with the most images. The setting says how far it goes, as the
  share of PG/PG-13 prompts it may raise: at the default 2 it caught about 94% of X/XXX
  prompts on a library it had never seen, where a word list caught 81%. It ships as
  `model_manager/data/nsfw_prompt_model.json.gz`, which holds no words, only their hashes;
  `tools/run_nsfw_training.sh` trains it again from Civitai, and `tools/train_nsfw_model.py`
  from a library.
- **A short list of explicit words**, in `model_manager/data/nsfw_prompt_words.txt`, plus
  any you add in the settings. Only the positive prompt is read, and only whole words.

Stored images are judged again in the background whenever the words, the model or its
setting change, from the prompts already stored, so no sync is needed. An image whose
prompt was never fetched keeps Civitai's rating.

## License

MIT License - see [LICENSE](LICENSE).
