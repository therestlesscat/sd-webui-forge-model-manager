# `model_manager/civitai/`: talking to Civitai

What Civitai's API does that its documentation does not say. The sync and
the downloads that use it are in `model_manager/AGENTS.md`.

## What the pieces assume about each other

### Civitai: sync and downloads

**`checkpointType` is inferred, not read.** Civitai accepts it as a filter and
returns it on neither the model nor the version. `get_checkpoint_types()` asks
which ids are Trained, then which are Merge, and takes the answer from set
membership — discarding any batch whose answer does not partition the request,
because that would mean the assumption no longer holds.

## Learned the hard way

### The data

- **`image.civitai.com` answers each address with one redirect**: a 301 to
  an absolute `https://blobs-b2.civitai.com/...`, no query, no `%` (18 of 18
  real images and videos, 2026-11-10). A fetch that stops following
  redirects breaks the video stills and the img2img sends; a rule held to
  today's host names breaks the day Civitai moves its storage - the owner
  turned one down for S4 for that reason.
- **Civitai's search has no random order, and pages by cursor alone** - `page`
  is ignored. A fair random draw goes by model ids (`random_draw.py`): `ids`
  takes about 4,000 in one request, bounded by the URL's length (some 32 KB),
  not their number - so its commas go unencoded, as `%2C` they made 3,500 ids
  35 KB and a 431. Civitai's own filters apply to the ids; a text query
  ignores them. More than 100 matches come back as the first 100 by the sort,
  with a cursor: a draw that kept only those favoured the most downloaded.
- **Civitai's search ignores a tag that does not exist**, and does not say
  so: each of four made-up tags brought the same 20 models in the same order
  as no tag (2026-12-25). The answer tells: every model of a search whose tag
  counted holds it in its own `tags` (100 of 100 for `anime`, 4 of 4 for a
  misspelling some models carry), and none did for a made-up one (0 of 100).
  The tag list (`/tags?query=`) does not: its first 200 names held neither
  that misspelling nor `anim`, and the search takes both. A check that needs a
  search with no match uses filters that count: Base model PixArt a with
  Period Day matched nothing (#275).
- **A search answers every version of a model**, in Civitai's order: 139 of
  139 and 58 of 58 versions on two models, the same as `/models/{id}` and as
  a sync's stored list (2026-10-16). A card can be judged from the search
  answer alone (#218). **Not with `baseModels` set:** the answer then lists
  only the versions on those base models. 100 LoRAs searched with Illustrious
  returned 295 versions, all Illustrious; 34 of 40 of those models, fetched
  whole, had more - every one of the 34 on several base models, one 8 in the
  search against 31 in full (2026-11-17). So with a Base Model picked in the
  Civitai Browser, a card's first version is the first on that base model,
  and the New version badge counts only its versions: a model whose held
  version is on another base model is not in the list, and gets no badge
  (#387).
- **`earlyAccess=true` keeps models with an Early Access version, not those
  paid for good.** Of the models unfiltered searches answered, it kept 11 of
  11 whose shown version was Early Access and 0 of 19 Paid, and 2 to 27 of
  each answer show a free version first (2026-11-24, no key);
  `earlyAccess=false` changes nothing (#385's plan).
- **Civitai's `nsfw` search parameter has two states, not three, and neither
  is "every model".** `true` leaves out models Civitai keeps out of its NSFW
  lists (4 of 4 seen); left out, or `false`, it returns only models whose
  `nsfwLevel` has the PG bit (56 of 100 random models, every level odd),
  whatever their `nsfw` flag - not "the safe ones alone", as this said. There
  is no "NSFW only". A batch by `ids` also leaves out some models for no known
  reason: absent is not deleted, only a 404 from `/models/<id>` is (#262).
  Which existing models a batch leaves out changes from moment to moment: one
  library's 130, asked in batches of 100 and 30, lost 31 (30 of them
  existing), and 20 minutes later only the 1 deleted one, with an API key and
  without (#262). Rapid single lookups get 429 after about 30. Every model
  payload carries `nsfw` (300 of 300); a thin sidecar may not (8 of 1,032
  here), and the flag is then stored as not said (#141).
- **A text search with `nsfw=true` comes back in short pages, and is no
  superset of one without.** With `query`, Civitai's cursor is a count of
  matches (`"20"`, `"40"`): it takes `limit` matches, leaves out the models
  it keeps out of its NSFW lists, and does not fill the gap. One search at
  20 a page answered 11, 14, 17, 19, 18, 19, 17, 20, 18, 18; "dragon",
  "castle" and "elf" 18 of 20 each. A tag search, or none, pages by another
  kind of cursor (`537055|13496|1811313`) and came full. The two lists are a
  swap: one search gave 154 models with `nsfw` left out and 189 with `true`;
  26 of the 154 never came with `true`, every one a model Civitai keeps out
  of those lists, and 61 came only with it, most rated R or above. Asked
  twice, each cursor gave the same models in the same order (36 of 36,
  2026-11-12): the fill's resume mark relies on it (#424,
  `model_manager_civitai_nsfw_fill_page`).
- **Every `CivitaiClient.from_settings()` opens a new `requests.Session`**, so
  its first request pays a new connection: `/models/{id}` took a median of 333
  to 340 ms with a new one, 63 ms with one reused - the same ten models, timed
  read-only (2026-10-15). A client made per press pays it each time; 0.59.2
  moved the request off the press rather than share a session across threads.
- **Civitai's image data can lack what the code reads.** Of 122,802 stored
  Civitai images, 13,597 had `meta: null`, and 14 of 480,615
  `civitaiResources` entries a version id with no model id. Send threw on the
  first (#266); View asks the server for the second (#260).
- **Whether a version may be downloaded has one bulk answer.** `POST
  /api/v1/model-versions/by-hash` takes up to 100 SHA-256s and answers each
  matching version whole, `usageControl` included (#229); the search,
  `/models/{id}`, `mini/{id}` and `by-hash/ids` leave it out. A version comes
  back once per file a hash matches, so one sharing a file with another
  returns in a later request too: the log first said 4,534 "of 4,496". Its
  answer is `/model-versions/{id}`'s, the same size: a median of 14 and 15 KB
  a version on two samples of 100, nearly all of it the images' generation
  data; the 5 largest of 100 carried 43 to 47% of the bytes, the largest 1.6
  MB. Say the median and the spread: "77 KB a version" was a mean, and made
  one panel sound like megabytes. 2 of the 50 newest versions had no SHA-256
  on any file, and cannot be asked. A page's worth of it, the card's version
  of each of a search's models: 1.8 to 3.9 MB for 20 versions and 5.8 MB for
  50, in 0.3 to 0.6 s without a key; a search's own answer is 1.1 MB for 20
  LoRAs and 4.4 MB for 100 (2026-12-17, #228).
- **On-site only is per version, not in the licence.** The model's licence
  fields (`allowCommercialUse` and the rest) are the model's, and set apart;
  `usageControl` is each version's. Setting it takes a Gold membership or a
  permission (Civitai's `model-version-usage-control.ts`), which is why it is
  rare.
- **A Civitai image's `meta.comfy` - the ComfyUI workflow kept beside its
  fields - is an object** holding `prompt` (the run version) and `workflow`
  (the editor version): 5,048 of 5,048 stored records of one library
  (read-only, 2026-11-19). Fixtures take that shape: a string `comfy` passes
  through `build_infotext` into the pasted text, and a check of #232's fill
  once failed on it where the real data cannot.
- **An image's size comes as `Size`, or as `width` and `height`.** Of one
  library's 120,104 stored images, 17,672 had both, and they always agreed;
  24,315 had `width`/`height` alone - 14,416 the picture's own size, 8,932
  the same shape scaled (a Hires fix), 472 another shape, 495 unreadable
  (read-only, 2026-10-18). They are the metadata's size, not noise; a rule
  for the size reads both (#302).
- **Whether the lookup by hash answers a deleted version's file is not
  known.** #205 needed it to tie an image's `<lora:>` tag to a version
  Civitai deleted; one library had no fair case (root `AGENTS.md`, "A sample
  drawn through a lookup", its counts in `BACKGROUND.md`, prove.25). The 2
  deleted files that were Civitai's own bytes - their record beside them
  lists their SHA-256 - belong to models
  deleted whole, and their hash lookups answered 404 (2026-10-31).
- **A version can list the same bytes twice, under two names.** Of 1,467
  LoRA versions in three searches, 59 list two or more files with a
  SHA-256, and 5 of those repeat one (2026-11-01). A match by hash took the
  first file for both until 0.73.1; the file's name decides now
  (`payload_rows.file_row`, #375). Check a test version's hashes before a live
  check of two files: #374's first one picked such a version, and showed
  #375 instead of the change.
- **Civitai's answer for many models at once can name a file otherwise.**
  `/models?ids=`, which the metadata sync asks, gave a version's second file
  an older name (made up: `b_bf16.safetensors` for `b.safetensors`), where
  `/models/{id}`, `/model-versions/{id}` and the lookup by hash gave the name
  a download saves it under (2026-11-02). One library's two stored answers
  (`version_records`' `listed` and `looked_up`) disagree on the name of 717
  of 5,653 listed files. So a match by name in the metadata sync reads the
  stored lookup's names (#375).
- **The extension asks Civitai's public API alone** (#474, #459): `/api/v1`
  and `/api/download`, no website route (`civitai.com/api/trpc/...`). On
  2026-12-05 those routes refused it: `image.getGenerationData` with 403,
  then 429 asking to wait 3,595 s; `/api/v1/permissions/check` with 403.
  What only a website route gave - a version's price, the bought mark, the
  resource lists of images whose public meta lists none - is gone, not
  worked around. The owner: "purpose here is to not to use civitiai website
  api at all".
- **A version's price comes from the website's route alone, and the
  extension no longer asks it** (#474: no website route for the Paid and
  Early Access switch's parts). The public API says Paid or Early Access,
  and when Early Access ends, but no amount, key or none.
  `/api/trpc/modelVersion.getById`, batched, with the API key, answers
  `paidAccess` with `terms.download.price`, `terms.generation` as `{free}`,
  `{price, trialLimit}` or `{trialLimit}`, `terms.acceptsBlueBuzz`, and
  `sale` (`listTerms`, `endsAt`, `discountType`, `discountAmount`); without
  a key it refuses, "Please use the public API instead". 29 versions came in
  one request in 0.36 s (2026-11-30): 28 the search listed paid, and one it
  listed free. None carries `permanent`: paid for good is `endsAt: null` (22
  of 29). The one listed free, its Early Access ended 2026-10-11, was still
  answered with its old terms and price: the price route read a passed
  `endsAt` as no longer paid (#437, `_price_of`, removed with the route in
  #474; `paid_access_info` now reads a passed end itself). 10 versions
  never paid answered `paidAccess: null`. No sale was met then; its shape
  was seen once. 30 a request, the prompts' route's measured cap, was
  assumed for it.
- **Which paid versions an account bought has no public answer** (#474,
  2026-12-05). `/api/v1/permissions/check` with `userId` - with the key or
  without - or `userId` alone, answers 403, Cloudflare's block page;
  `entityIds` alone answers 200 and `false` for every version, two versions
  the account bought included. The download address
  (`/api/download/models/{versionId}`), asked with the key and redirects not
  followed, tells them apart - 307 for two bought versions and a free one,
  403 `{"error":"Early Access"}` for eight paid ones not bought, four paid
  for good and four Early Access - but Civitai's source
  (`[modelVersionId].ts`, `getFileForModelVersion`, read, not run) records a
  `Download` event and adds to the account's download counter, the one that
  answers 429, before each 307. It is not a check to ask: 0.93.0 dropped the
  bought mark rather than ask it.
- **The lookup by hash can answer a version that does not list the file.**
  A text encoder's SHA-256 was answered with a checkpoint's version, whose
  file list names its diffusion model and a VAE alone (2026-11-30). The sync
  stores the version and no file id; the Civitai Browser's panel then reads
  every file of that version as held (#460). In one library, read-only: 15 of
  2,579 rows with a version have no file id - 7 with a SHA-256 their
  version's stored list does not name, 8 with no stored list.
- **The image list takes `ids`, up to 100 a request** (`GET
  /api/v1/images?ids=a,b,c`, not in Civitai's documentation; 101 answers a
  ZodError `too_big`). It answers exactly the images asked that exist and
  match the other filters: none other in 1,000. About one id in four
  answers nothing: 741 of 1,000 random ids up to the newest answered at
  every level (67 to 80 a batch of 100; 64% among the oldest sixth of ids),
  whether deleted, unpublished or withheld not told apart. `nsfw` is
  cumulative by name (`None`, `Soft`, `Mature`, `X`: 17, 24, 37, 73 of one
  batch); `false` or absent is None alone, and `true` is Mature and X alone
  (49), not every level. `baseModels` is not the image's own `baseModel`:
  `Illustrious` answered 22 Illustrious, 3 NoobAI and 1 with none. A
  `limit` below the matches cuts newest id first, with an image id as
  `nextCursor` (#481, 2026-12-07).
- **Civitai's image list allows 120 requests in a 60 s window, counted from
  the first.** With an API key, at 5, 4 and 3 a second each run got exactly
  120 answers, then a 429 whose `Retry-After` (36, 30, 20 s) ended 60 s
  after the run's first request. 120 at 5 a second, a 5 s pause, and the
  next was refused at once with `Retry-After: 31`: a pause inside the
  window frees nothing, so a slower pace changes only when the wait comes.
  `Retry-After` was exact each time; fixed or sliding window, per key or
  per address, not told apart. The draw keeps its pace and waits Civitai's
  time (`random_images.py`, #481's follow-up, 2026-12-08).
- **A version's image list takes any `limit` up to 100, and its cursor goes on
  from there.** Asked from a kept cursor for 5, then 20, 25 and 50 images,
  each of four versions sent as many, in the order one request of 100 gives
  them, with no repeat (2026-12-17, #502). So a press can ask for the number a
  setting gives; 200 is two requests. A batch of 100 then takes 1 to 13
  requests more, for the names of the resources its images list: 2 to 14 in
  all over 8 versions, median 4.
- **Image ids follow upload dates, block by block, not image by image.**
  Blocks of 100 ids at 19 points from 1,000,000 to the newest, every level
  (2026-12-08): 1,000,000 was posted 2023-06-02, 10,000,000 2024-04-16,
  50,000,000 2025-01-06, 100,000,000 2025-09-13, 150,000,000 2026-11-23,
  and 151,614,464, the newest, 2026-12-09 (UTC). From block to block the
  dates only rose; inside one, they spanned seconds to minutes, a few out of
  order by seconds in 5 of the 19. One image can be dated apart from its
  block: of the 72 answered from 45,100,000, 71 were posted on 2024-12-12
  and 45,100,000 itself on 2024-12-21 (#485's first run of
  `tools/civitai_image_dates.py`). So a block's point is its middle-dated
  image, never its lowest id (`period_starts.middle_point`, the tool's
  `point_for`). 100,000 ids were 3.5 days of uploads from June 2023 to April
  2024, 0.5 to 0.7 from then to September 2025, and 0.8 to 1.0 since.
