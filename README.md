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

[![The extension in use: a video on YouTube](https://img.youtube.com/vi/1hQE4bDqg1Q/maxresdefault.jpg)](https://youtu.be/1hQE4bDqg1Q)

[Watch the video on YouTube](https://youtu.be/1hQE4bDqg1Q)

## What's new

**Civitai Images (0.57, 0.60, 0.87, 0.92, 0.98, 0.99).** A tab of every Civitai image stored for the
models in your library, laid out as the Generations tab lays out your own. Search them by
prompt, group them two levels deep - by model, base model, type, size, prompt, LoRAs or
day - and narrow them with Filters: models by name, base models, commercial uses, types,
images or videos. Order puts them newest first, oldest first, by their checkpoint's name or
by image id, or shuffled by a seed. Rate gives an image the NSFW level you see in it, or
hides it from every gallery. Civitai mode, beside Library, draws images at random from
Civitai by a seed, from those posted in a recent period or from all of it: the same seed,
filters and period bring the same images back in their order, with newer ones among them,
and nothing is stored. The tab is off until you turn it on, in the settings window's Tabs
group.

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

**A checkpoint picked in the top bar (0.100).** Two boxes beside Forge's Checkpoint box,
VAE / Text Encoder and Generation settings, make a checkpoint you pick there bring what it
needs, as Queue for N checkpoints gives it to each checkpoint it runs: the VAE and text
encoders its family needs, and the sampler, schedule type, steps and CFG scale it is
usually run with in your generations, or else in Civitai's images of its version. When it
belongs to another UI preset than the one selected, you are asked whether to switch first.
One notice says what was set, and what was not.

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

## Model Manager

Your library: every model on disk in a grid of cards, a page at a time, with its Civitai
preview, its details, its versions and its example images. The settings set how many
cards a page holds, and their size.

![Model Manager grid with filters](docs/images/mm-grid.png)

- **Sync** reads your model folders - adding the files you have put there, forgetting the
  ones you have deleted - identifies new files by their hash, and fetches their Civitai
  details. Its dialog chooses which models to refresh, and how much of each - metadata and
  images - and estimates what that will cost before you start. It can read
  every file's header again, and move files sitting in another type's folder into their
  own. A drive, a network share or a folder the sync cannot see keeps its files until it
  is back, unless you tick the box to forget them
- **The type from the file itself**: a sync reads each file's tensor names and shapes, so
  a VAE shared on Civitai as a "Checkpoint" is filed as a VAE, LoRA formats are told apart
  (LORA, LoCon, LoHa, LoKr, DoRA, LyCORIS Full), and files Civitai does not know get a
  type too. `.ckpt` and `.pt` files are read without running anything in them. Until a
  file has been read, its Civitai type is used
- **Filters**: search by name or trigger words, or exactly with `model:`, `version:`,
  `hash:` or `file:`; type, one or several with Select several; base model; NSFW levels,
  by the highest level or by any level a model has; Only Show Models with SFW images.
  Advanced filters: Civitai data present, checkpoint type (trained, merge or unknown),
  bookmarked, a newer version available, a minimum number of versions, file size, and
  licence terms (commercial use, sharing merges or derivative models, applying a different
  license to them). **Save Search** keeps them, and the tab opens with them; a right-click
  on it forgets them. **Reset filters**, the funnel beside it, puts the search text, every
  filter and the sort back to their defaults. The grid shows nothing until **Load
  Models**, and a changed filter clears it until the next one
- **Sort** by name, file size, file modified, published, scanned, downloaded, updated,
  rating, download count or image count, either way round
- **New version**: a card whose model Civitai has published a version newer than any you
  have says so, and its tooltip names them, as of the model's last sync
- **Pins**: pinned models get a **Pinned** tab above the grid, the rest an **Unpinned**
  one; a pin is kept by the model, or by the file for one Civitai does not know
- **Files your WebUI ignores**: some command-line options replace a type's own folder
  instead of adding to it - `--lora-dir`, `--controlnet-dir`, and in Forge Neo
  `--esrgan-models-path`. A file left in the replaced folder is tagged "Ignored by Neo" or
  "Ignored by Forge", with the option, and is not Owned
- **Bookmarks**, a model's own Sync, and Delete, which removes the model's file with its
  sidecar metadata and preview files

![Sync dialog](docs/images/mm-sync.png)

### A model's details

Click a card for its trigger words, tags, description, creator, rating, licence terms and
the NSFW breakdown of its gallery.

![Model details panel](docs/images/mm-details.png)

- **Versions** of a model are grouped, newest first by the date each was published, with
  a selector in the details panel; two of one date keep the order Civitai lists them in.
  A card shows the newest you have. The selector lists
  every version Civitai has, as of the last sync, with the ones you have marked; one you
  do not have shows its details and a Download, followed in the downloads panel
- **One version, its files under it**: an fp16 and an fp32, a `.safetensors` and a `.pt`
  of one version are one version, its files listed with the one Send uses
- **On-site only**: a version its creator allows only for generating on Civitai, which
  Civitai refuses to download, is marked on its pill, and its Download says so
- **The gallery**: the model's Civitai images, with each image's prompt and settings, a
  page at a time with Load More. A banner says how many are hidden as NSFW, for having no
  usable prompt, or both, with a switch for each: the NSFW one is three buttons, Safe, All
  and NSFW, the last showing the explicit images alone. Each image has **Send to txt2img**
  and **Send as…** ("Send to txt2img", below)

![Image gallery with generation parameters](docs/images/mm-gallery.png)

- **Your generations**: beside a model's Civitai images, a tab of the images you have
  generated with it - with the checkpoint, or with any LoRA, text encoder or VAE it used.
  Each generation is one card: its image, or its batch as a grid, with the settings from
  its infotext. Send puts them back in txt2img or img2img as Forge's PNG Info would;
  Delete, or Select for several, removes the record, and the image files too if you tick
  the box beside it

![A model's Your generations tab: a card per generation](docs/images/mm-your-generations.png)

## Civitai Browser

Search Civitai without leaving the WebUI, and download into the right model folder.

![Civitai Browser search results](docs/images/cb-search.png)

- **Search** by name, type (one or several), checkpoint type, base model, tag, period,
  file size and sort order, with results streamed in as they are found. **Save Search**
  keeps the search, and runs it the first time the tab is opened. A changed filter clears
  the results until the next Search. **Reset filters**, the funnel beside Save Search, puts
  the search text, every filter and the sort back to their defaults
- **Owned**: models you already have are marked, with a jump to them in the Model Manager,
  and a New version badge, as in the Model Manager, where Civitai has a newer one. A card
  stands for its model's newest version - the picture and base model it shows, and the
  version it opens on
- **Checks Civitai cannot make**, done here:
  - **Only Show Models with SFW images** leaves out models whose first example images
    include anything rated above PG-13, or not rated at all, and models with no images
  - **Only with usable prompts** keeps only models whose images carry a prompt with its
    steps, sampler and CFG scale
  - **Hide models in my library** leaves out the models marked Owned, but for those with a
    newer version, and fills the page from the rest; pick a Base Model to keep only those
    with a newer version for it
  - **Hide on-site-only models** leaves out the models whose card shows a version its creator
    allows only for generating on Civitai's site, which Civitai refuses to download, and fills
    the page from the rest
  - **Paid and Early Access**: **Show** lists every model; **Hide** leaves out the models
    whose card shows a version that costs Buzz, and fills the page from the rest; **Only**
    keeps just the models with such a version. Under Only a card stands for its model's
    first paid version, in the order Civitai lists them
- **I'm feeling lucky**: tick it, and Search becomes Draw - a page of models picked at
  random from all of Civitai, every model the Type, Checkpoint Type, Base Model, Tag,
  Period and NSFW filters allow as likely as any other; the search text, the sort and the
  checks above are set aside. Each Draw leaves out the models the draws before it showed
  and every model already in your library. The page numbers under the models go back to the
  pages drawn before; **Start over** forgets them, and what was shown
- **Select**: tick models on any page of your search, or across draws, then **Download
  selected**: each one's newest version joins the downloads queue
- A model's images are read live from Civitai, a page at a time, with Load More, and have
  **Send to txt2img** and **Send as…**, which fetch the image's data from Civitai when you
  press
- **Mark on-site-only versions**, a setting, marks the versions Civitai refuses to
  download on the cards and in a model's panel

## Generations

Every image you generate, in one place, whatever model made it. Each is recorded as Forge
saves it - from the moment the extension is installed, while the tab is on - with the
prompt as you typed it and as each image was made, the infotext, every setting, and the
LoRAs each image of a batch used. Turning the Generations tab off stops the recording, and
keeps what was recorded.

![Generations tab: batches and images, newest first, with the toolbar and the count line](docs/images/generations-grid.png)

- **Grid** of batches and images, newest first unless Order says otherwise, loading on as
  you scroll. A batch is one tile, opening onto its images; **Expand generations** gives
  every image a tile of its own, and **Same-size tiles** keeps every tile one column,
  strictly in the order chosen
- **Order**: newest first, oldest first, shuffled by a seed - the same seed, the same
  order; the die beside it picks a new one - or by checkpoint, A to Z. A batch opened
  shows its images in the order they were made
- **Viewer**: a click opens an image large, its prompt and settings beside it, the arrow
  keys or the wheel through every image
- **Search** the prompts and negative prompts, as generated or as typed: every word must be
  there, and a quoted phrase counts as one; `task:17` shows what task 17 of the queue made
- **Group by** prompt (as written or as generated), base model, model, LoRA combination,
  size or day - or two at once, from the menu's "then by" list: the first grouping is a
  row across the grid, the second its groups under it
- **Safe, All and NSFW**: the three buttons above the images show the safe ones, every
  one, or the explicit ones alone, each with its count
- **Rate** an image's NSFW level, or a whole batch's, where its prompt misled the filter
- **Select** batches and images - shift-click for a range, Select all loaded - and delete
  them at once, asked once, the files too if you choose
- **Send** to txt2img or img2img, with the preset, checkpoint, text encoders and VAE the
  image was made with ("Send to txt2img", below); **Show model in Model Manager**, from a
  tile's ⋯ menu, opens it there, and **Show model in Civitai Images** shows the Civitai
  images stored for the version the image was made with. Each LoRA has both too, but a
  group's menu leaves out the LoRAs' Civitai images
- **Sync images** adds the images already in Forge's result folders, and folders you add.
  It reads Forge's infotext, and the prompts and settings SwarmUI, Fooocus, InvokeAI,
  NovelAI, Easy Diffusion, ComfyUI and other tools write into their images; from a ComfyUI
  workflow, the checkpoint, LoRAs, VAE and text encoders too. Images without infotext get
  the NSFW level you pick, and can be put into batches by their file names. **Read every
  image again** reads the ones synced before. It can make the thumbnails tiles load: a copy
  450 pixels tall, in one folder or beside each image
- **img2img's inputs**: an img2img generation keeps the picture it started from and the
  mask or strokes painted over it, for Send to put back and the viewer to show

![Generations tab grouped by model](docs/images/generations-grouped.png)

## Civitai Images

Every Civitai image stored for the models in your library, in one tab, laid out as the
Generations tab lays out your own. The tab is off until you turn it on, in the settings
window's Tabs group.

![Civitai Images tab: the LoRAs' images, picked by Filters, with the level picks set to PG](docs/images/civitai-images.png)

- **Order**: shuffled by a seed - the same seed, the same order; **New seed**, a new
  shuffle - or newest first, oldest first, by their checkpoint's name, or by image id
- **Search** the prompts, as in the Generations tab, or by what an image was made with:
  `sampler:"DPM2 a"`, `scheduler:beta57`. **Show in Civitai Images**, in a
  model's details in the Model Manager and the Civitai Browser, opens the tab on that
  model's images
- **Load more from Civitai**, at the end of what a search for a model or a version finds,
  such as `model:12345`: more images of each version you have, stored and added to the grid
- **Group by** model, base model, type, size, prompt, LoRAs or day - or two at once
- **Filters**: models by name, base models, commercial uses, types, and images or videos,
  each by the model whose gallery an image is shown under; the counts, the groups and the
  pages follow them
- **Safe, All and NSFW**, as in the Generations tab
- **Rate** gives an image the NSFW level you see in it, or hides it with the eye after the
  levels. Your level becomes the image's own wherever it shows - this tab, a model's
  gallery, a card's level and cover - and a sync keeps it. A hidden image is left out of
  every gallery and is no card's cover; the sliders button at the end of the tab's banner
  picks levels one by one, and **Hidden** shows the images you hid, to show them again
- **Send to txt2img**, and the ⋯ menu's img2img, as in the Generations tab. Each Civitai
  image is stored once, whatever galleries show it

## Queue

Generations kept to run later, one at a time, while you go on working.

![Queue tab: the running task with its progress bar, the tasks waiting, and History](docs/images/queue.png)

- **Queue**, beside Generate in txt2img and img2img: what Generate would run, kept as a
  task - the checkpoint, VAE and text encoders, every setting, the scripts and their
  arguments (an X/Y/Z plot, ControlNet's units with their images), and the images it was
  given
- **Start** runs the pending tasks in the order they were queued, each with its own
  checkpoint, VAE and text encoders, through Forge's own Generate: its progress, scripts and
  saving all apply. A task whose checkpoint or VAE is gone fails rather than run on another.
  The queue carries on with the page closed; a restart leaves it stopped, the tasks kept
- **Pause** lets the running task finish and starts no other until **Resume**; **Stop**
  ends it, keeping the images it made. Forge's own Interrupt stops the task, and the queue
  goes on
- **Active** and **History**: what each task asks for - checkpoint, VAE, size and hires
  fix, sampler, steps, batch - and how many images it made. The running one has a bar
  showing how far along it is; a task's row says when it started and, once it has
  completed or failed, how long it took
- **Several checkpoints**: press **Several checkpoints…** under Generate in txt2img, or
  tick Select several in an image's Resources dialog, and Generate and Queue become
  **Generate for N checkpoints** and **Queue for N checkpoints**: one task makes your
  generation with each checkpoint in turn, each with its own usual settings - at once with
  Generate for N checkpoints, which runs it next. The Generations tab shows it as one
  tile, opening onto each checkpoint's images; hovering over its checkpoints in the queue
  shows what each run ran with
- A click on a task shows everything it holds; **Load to UI** sets its tab up with it
  again, checkpoint and VAE included; **Show images** opens the Generations tab on what it
  made
- **Retry** queues a copy, with the first run's seed or a random one; **Delete** removes a
  task, with the images it made or without; **Select** ticks several to retry or delete
  at once, shift-click for a range; **Clear history** hides the ended tasks
- A task that uses an extension no longer installed asks before it runs: without it, or
  not at all
- **Generate can ask first** when it would make more images than a number you set - batch
  count times batch size: generate, queue the run instead, or cancel. It never asks until
  you set the number
- Your own generations go first: the queue waits for them before each task
- Two WebUIs sharing one database each keep a queue of their own

## Send to txt2img

Every image in a gallery - a model's in the Model Manager or the Civitai Browser, and the
Generations and Civitai Images tabs - has **Send to txt2img**: Forge set up to make the
image again.

- **What Send sets**: the prompts, sampler, schedule type, steps, CFG scale, seed and
  size, with the sampler, scheduler and VAE matched against what you have installed. For
  Flux, Qwen-Image, Wan and Forge Neo's other newer models it switches the UI preset and
  selects the text encoders and VAE the model needs, read from the model file itself. An
  image you generated comes back as it was when you pressed Generate: every control,
  hidden ones too, the hires fix's own checkpoint and VAE, and the refiner
- **The checkpoint**: the image's own when you have it. One your library has but Forge has
  not listed yet - added since the page was loaded - does not stop Send: Forge's list is
  refreshed first. In a LoRA's, a VAE's or an embedding's gallery, Send loads the
  checkpoint the image was made with; from a VAE's or a text encoder's gallery, that file
  is the one selected
- **Pick the checkpoint to send with**: when you do not have the image's checkpoint, the
  **Resources** dialog lists your own, those that suit the image first, and Send waits for
  your pick. **Choose checkpoint**, in the Generations and Civitai Images tabs, and **Send
  as…**, on a model's images in the Model Manager and the Civitai Browser, open the list
  on any Send. It can be sorted - by name, file name or base model, by when a file came or
  its size, by Civitai's publish date, downloads or likes, pinned first, by how many of
  your images were made with it while Your generations is on, or how many of Civitai's
  images are stored for it - and a checkpoint whose file has the exact name the image
  names, where Civitai does not know the image's, is marked **Same file name**, for you to
  pick. A picked checkpoint is sent with its usual sampler, schedule type, steps and CFG
  scale - from your own generations with it, or else from Civitai's images of it - unless
  you untick the box under them
- **LoRA and embedding chips**: after a Send, the image's LoRAs, LoCons and embeddings
  appear under the negative prompt, named as your files are - one chip per LoRA, however
  many ways the image names it, and one for a LoRA named only in a `<lora:...>` tag. A
  click puts one in - as the image's prompt tagged it, with everything its tag held
  after the name, or, where the prompt has no tag for it, at the weight the image's
  resources give, 0.5 when they give none - or takes it out at any weight; each goes
  into the prompt the image used it in, or into both where it was in both. A LoRA the
  prompt names differently from your file is renamed to it, unless *Update LoRA tags in
  the prompt to your file names* is off. An embedding Forge would skip with the
  checkpoint being sent - an SD 1.x one under an SDXL checkpoint - says so. **Clear**
  removes the chips and leaves the prompts alone
- **Missing resources** can be downloaded from their chip or from the image's
  **Resources** dialog: the version the image used. Where Civitai has deleted that
  version, the chip says so and a press downloads the model's newest; the dialog says so
  and offers the newest by name, on a button of its own. Resources Civitai does not know
  are shown as such, with nothing to click. A checkpoint's row, held or not, says the
  family and the base model of the version the image used, when they are known
- **A weight Forge cannot read**, such as `(sky:.1.1)`: Send asks first, showing each as
  written beside the closest number for it, and sends with those in their place only when
  you press **Send with these**. **Don't send** leaves Forge as it was
- **img2img**: an image's ⋯ menu, in the Generations and Civitai Images tabs, sends the
  picture itself into img2img, Sketch, Inpaint, Inpaint sketch or Inpaint upload, with its
  settings. An img2img generation of yours goes back with the picture it started from and
  the mask or strokes painted over it, on the mode it was made in
- **Videos**: a Wan text-to-video example is sent with its frame count and size, read from
  the video. An image-to-video model goes to img2img instead, starting from the video's
  first frame (or the still, in its gallery), with denoising at 1
- **Clip skip**: an image made with a clip skip other than yours has it put in the tab's
  Override settings, and Send's notice says so (a setting turns this off)

### Text encoders and VAEs for newer models

Flux, Qwen-Image, Wan and the other newer models Forge Neo runs need text encoders and a
VAE that an image's generation data never names. Put text encoders in
`models/text_encoder` and VAEs in `models/VAE`. Forge Neo's
[Download Models](https://github.com/Haoming02/sd-webui-forge-classic/wiki/Download-Models)
page lists them all, and the [settings page](docs/settings.md#send) links each preset's
files.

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

## Downloads

One list of downloads, drawn in the Model Manager and the Civitai Browser: a download
started anywhere - a model's version, a chip, the Resources dialog, the Civitai Browser -
is followed there.

![Downloads panel: two downloading with speed and time left, two waiting with Start now and up / down](docs/images/downloads.png)

- **Where a file goes**: under the folder Forge uses for its type, in the subfolders the
  *Download folder* setting names. Once it has arrived its header is read, and a file that
  is another type than Civitai says - a VAE shared as a "Checkpoint" - is moved into its own
  type's folder
- **Checked and added**: each file is checked against Civitai's SHA-256, and a download
  is complete once the model is in your library, so it can be opened in the Model Manager
  straight away; Forge's model lists are refreshed
- **Asked of your library first**: a file you already have - moved into a subfolder of
  your own, say - is never fetched again
- **Each file apart**: a checkpoint's model, VAE and text encoder download side by side,
  each with its own row. A file several versions share, such as a common VAE, downloads once
- **The queue**: two run at a time unless the settings say otherwise, each with its speed
  and the time it has left. A waiting download can be started now, moved up or down, or
  cancelled; a running one paused, and resumed from where it stopped. **Pause all** and
  **Resume all** act on every one. After a restart, or a crash, every download not finished
  is back in the list, paused, in its place - unless you have downloaded it meanwhile
- **Large files in parts**: a large file downloads over several connections at once, each
  fetching a part of it; Civitai holds each connection to about 60 MB/s, so a fast line
  gets a checkpoint several times sooner. The settings turn it off, or set how many

## Notes, notices and updates

![A tab's notes: an introduction, with buttons for its steps, on a pile of 14](docs/images/notes.png)

- **Notes**: each tab says, at its top, what is new since your last update and what to do
  about it - a button does it where one helps, such as opening the sync dialog with the
  right box ticked. Each tab also has an introduction, with buttons for its first steps.
  One click dismisses a note; the settings window's **What's new** keeps them all
- **Notices**: what a Send did or could not do, and the bar shown while stored images are
  judged again, stand in one column in the page's corner, newest at the bottom. Each has a
  × to close it, and none goes while the pointer is over them. **Past notices** shows the
  last 50 again, until the browser tab closes; the setting *Keep past notices* turns it off
- **Updates**: when a newer version is out, each tab's header says so beside the version
- **Feedback**, beside the version: a new GitHub issue, in public, or an anonymous
  feedback form that needs no account

## NSFW levels

The extension uses Civitai's NSFW levels: PG, PG-13, R, X, XXX, Blocked.

The effective level for a model is the maximum of:

- Model-level NSFW rating
- Version-level NSFW rating
- Highest image NSFW rating

Civitai's raters miss some images. An image rated PG or PG-13 whose prompt reads as
explicit is treated as X everywhere: grid previews, both galleries, and the SFW filters.
Its badge reads "X · prompt". Two things decide it - or, with the setting *How to catch
explicit images rated PG* set to Word list, the words alone:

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

## Data storage

Metadata lives in a SQLite database (`models.db` in the extension folder by default),
with your generations, your pins and saved searches, the downloads waiting to be resumed,
the queue's tasks, and which notes you have dismissed. The images a queued task was given
are files in `queue-inputs`, in the WebUI's folder unless the settings name another, and
are deleted with the task. Beside the database, unless the settings name other folders,
`thumbnails` holds the tiles' small copies - safe to delete, a sync makes them again - and
`generation-inputs` the pictures and masks img2img generations started from.

Before an update that rebuilds one of its tables, a copy is written beside it
(`models.db.backup_<date>_<time>`). Updates and deletes leave space inside the database
file: under Database file in the settings, **Compact database** gives it back, and **Old
backups** lists the copies with the version each holds, to delete the ones you no longer
need. Forge Neo and the original Forge can share one
database; keep the extension at the same version in both. Sidecar files written next to
each model stay compatible with other Civitai extensions:

```
model.safetensors
model.civitai.info     <- model + version metadata
model.preview.png      <- thumbnail
```

## License

MIT License - see [LICENSE](LICENSE).
