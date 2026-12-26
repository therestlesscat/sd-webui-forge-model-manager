# `javascript/shared/`: what the tabs share

Each shared module, and the rules for the parts of the page they draw.
`javascript/AGENTS.md` applies here too; Claude Code loads it with this one.

## Layout

### `javascript/shared/`

What the tabs share, one module per job (#93), each asked for under one
version (see `javascript/AGENTS.md`, "The WebUI's rules, which are not
obvious"). None does anything as it is imported: one
with work - a listener, a hook, a request, an action offered - does it in its
`start(scope)`, once for the page, and a tab starts what it uses (`STARTS`, #182).
The scope is the loading module's, as a tab's is, and stops with the last tab
that uses the service (#186): with the Model Manager off, the sync still asked
for its progress whenever the page came back into view. One that only relies
on others names them in a `STARTS` of its own (`send`, `image_card`).
A module imported for another's sake starts nothing: the notes once imported
the sync's module, and the Queue alone asked for the sync's progress
(`import_work_test.mjs`, `queue_alone_test.mjs`):

| | |
|---|---|
| `loading` | the loading module (#183): which tabs run - `boot()` loads only the tabs that are on and built, and follows their switches, saved in the settings window or on the WebUI's Settings page (`onOptionsChanged`: the way back with every tab off) - and each tab's scope, which takes back all it added when it stops (`createScope`); what a tab's script declares to do once started (`tabWork`); and the only way between tabs (#184) - `available(tab)`, `showing(tab)`, `open(tab, entry)` at what a tab's script `entries` offers, `linkTo` for a link to one; the shared services, each started once with a scope of its own and stopped with the last tab that uses it (`useServices`, `leaveServices`, #186); and the popup when a switch cannot fully take effect in the page - Restart WebUI, the cleanest slate, beside a page reload, or Settings -> Reload UI for a tab this start did not build (#185, #186) - the tab showing kept for the new page; and the tabs held under a notice, none started: a database newer than this copy (#136), one migrating (#285), or a page whose first answer is the server's refusal - reached by a name the WebUI does not know - whose switches then only hide or show a tab under the server's own words |
| `calls` | what one part of the page offers the rest, by name: `provide`, `ready`, `call`, `withdraw`; and the page's one listener calling what markup names in `data-action` |
| `tabs` | the WebUI's tabs by id: `showTab` (resolves once Gradio shows it), `tabButton`, `tabShowing`; and `goToTab`, the one way a jump shows a tab (#263) - at its tab bar at once, then a place, an element, or what an entry answers, unless the person scrolls meanwhile; img2img's modes by Forge's number, as panel ids (`IMG2IMG_MODES`) and as their tabs' names (`IMG2IMG_NAMES`, #432), from which the ⋯ menu's `IMG2IMG_SENDS` is built |
| `core` | what every part uses: `TIMING`, `apiCall`, `escapeHtml` (the one escape), `dataAttributes` (what an action reads), `holdPage` (the page held still while the viewer, a dialog or the settings window is open over it - the one place that sets `mm-modal-open` - and as wide as it was: the hidden scrollbar's room is kept in `--mm-page-bar`, which the page's padding and each part pinned to the window's right edge take, #510), `setText` / `setTitle`, `safeId` / `safeUrl`, `sanitizeHtml`; numbers, sizes and dates as a person reads them |
| `ui_options` | the server's ui-options, asked once a page: the API-key banner, which judges NSFW, how a gallery opens, whether your generations are shown |
| `notes` | notes to the user, at the top of each tab; a button is drawn only while what it opens is there - a Sync, while the Model Manager is available |
| `jobs` | the long job, Sync with Civitai: its dialog, starting, following and cancelling one, and finding one still running; the Model Manager connects it to its status line and grid (`connectJobs`), a note's button opens its dialog by name (`sync.showDialog`, offered once the Model Manager starts it) |
| `update_notice` | "vX available" beside each tab's version |
| `feedback` | Feedback in each tab's header (#443): its action, `feedback.open`, opens the ⋯ menu's two items - a GitHub issue, the feedback form - each in a new browser tab, their addresses read from the button (`ui/header.py`, the repository's from `version.py`); a second press closes it. A service: its stop closes its menu, as a tab's stop closes only the menus it opened |
| `nsfw` | an image's level as the server stamped it, its badge, and the levels one can rate; the page's one table of levels and their names (`NSFW_LEVELS`), a copy of `nsfw.py`'s held to it by `page_constants_test.py` |
| `media` | Civitai's images and videos: the copy for a width - or an image's upload, where the settings say so (`asUploaded`, #192; a video stays a copy) - the fallback, loading them as they come into view |
| `grid` | cards, the grid and its page strip, its rows kept even, and the card size the server gave a tab (`createCardSize`) |
| `image_card` | a Civitai image's card and its Show All window, the same in both tabs; your generations' cards show its text; the card's text, `imageDetailsHtml`, the card's alone since the viewer's panel became `image_info`'s (#495); its sampler and schedule type as the server stamps them beside the level (`mm_sampler`, `mm_scheduler`, `send.stamp_readings`, #302) |
| `image_info` | the viewer's panel, the same in every gallery (#495): an image's prompts whole, its resources as chips, the gallery's own rows, then every field of its data drawn by the shape of its value - plain, a list joined, an object of plain values a table titled with its name, anything deeper its name and Show JSON - with Hires fix and each ADetailer unit in a table of their own, Forge's paste parser's Hires defaults left out (`imageInfoHtml`). Show JSON's action is its `start(scope)`'s, so each tab that draws the panel names it in `STARTS` (`tab_markup_test.py` holds them to it); the JSON is written at the press from the panel drawn last, never carried in the markup, as a ComfyUI graph made a panel's markup megabytes. It imports the viewer's window, never the reverse: through `chips` and `resources` the viewer would import it back |
| `gallery` | a gallery's loading bar, filter banner and page notes, and its pages - kept, drawn and paged through by one object per gallery (`createPagedGallery`), each tab keeping only how it fetches a page; and scrolling to a gallery's top |
| `filters` | what both filter bars share: base models in order, the size boxes, a saved search and Save Search's flash - a tick or a cross in its icon's place, said to a screen reader (#497) - Reset filters' state and tooltip (`drawResetButton`, #113), the Options button's count and tooltip (`drawOptionsButton`, #497), the checkpoint-type filter, usable while Checkpoint is among Type's ticked types |
| `tick_list` | a list of checkboxes behind a box - NSFW Levels, Commercial Use and Type (#341): open and close; a click outside, heard on the document's way down, as Sync and Load Models stop their click (#497); Esc while one is open and showing, with no dialog or viewer over it - heard on the document's way down from the list's making, so before the Civitai Browser's own Esc and the WebUI's, and stopped there (#497); kept inside its tab as it opens (menu's `placeToolbarMenu`, #497); a box that is a menu button says whether its list is open (`aria-expanded`), and its whole text on hover (`titleMenuButton`); the box's text; with a Select several box, one row at a time unless it is ticked; a row of several values comma-joined; `replaceRows` swaps rows, the ticks carried over |
| `pick_menu` | a dropdown drawn as a menu (#497): a button saying the filter's name and what is chosen, its list of the dropdown's choices under it, placed in the tab; the dropdown kept in the page, hidden, as what is read - a pick sets its value and fires its own change; one list open at a time with the tick lists, closed by a click outside or Esc as theirs are; its parts found by id each time (`<id>`, `<id>_btn`, `<id>_list`), so it does not matter when the markup came; a menu over two dropdowns - Sort and its order - lists each under its heading (`sections`), its button saying both; the button drawn again by `draw()` wherever code sets the dropdown, and after every update as a net |
| `tiles` | the tile grid the Generations and Civitai Images tabs draw (#209): a wide image's columns, a level's header and Back, the next part as the end nears; and how the tiles are placed, a setting per tab (#240) - Classic, the browser's grid, or Fast, the default: the tab places each tile by the browser's own dense rule (`placeTiles`) and keeps on the page only the rows within 3,000 px of the view (`placedGrid`) |
| `search_menu` | a list to choose one thing from, with a search over it (#507): the settings window's Send as. The caller draws the button and hands `openSearchMenu` the choices and what to do with a pick; the list goes inside the open dialog, as nothing outside a modal one can be pressed, and holds the focus in its search, so its Esc closes it and not the dialog. `nameMatches`, the rule it searches by - every word typed, `_` as a space, `dpmpp` as `DPM++` - is the one for any search over sampler names |
| `grouping` | Group by and search for the tabs of tiles, the Generations and the Civitai Images tabs alike (#283): what a Group by value groups by, one grouping or two; its menu, each grouping with what to group its groups by then - kept inside the tab by menu's `placeMenu`, read from the left: where the list fits it opens where the stylesheet puts it, below the button from its left edge, and a "then by" list to the right of its grouping (#444); the Civitai Images tab's Order and Filters menus placed in the tab by the same rule read from the left, their right edge on the button's only where the tab has no room (`placeToolbarMenu`, menu's since #497, handed on from here); each menu button's words in its text part, which the stylesheet cuts with "…", and on hover the whole of them over what the button does (`showButtonText`); the search box as it starts. Each tab says its groupings and what a choice does; neither imports the other's script |
| `generations` | your generations, as a model's gallery and the Generations tab both show them: a thumbnail, the rating and delete requests, a shift-click's range, the select bar and bulk delete, the rating row it re-exports from `rating`, and the image one was sent from (#108): the viewers' row (`sentFromRows`), the menu's items (`sentFromItems`) and the jump (`showSentFrom`). Each tab draws its own cards or tiles |
| `rating` | the row of levels an image is rated with (`ratingRowHtml`), alone in a module since the Civitai Images tab draws it too (#361): that tab imports no module of your generations' (#283), and `gallery_tab_test.mjs` holds it to that |
| `downloads` | a version's Download button, and the downloads panel both tabs show; the list runs once a tab that downloads starts it, and stops with the last; Send's Resources and chips offer Download only while it runs |
| `forge` | what the page does with Forge's own page, the server's `forge_host.py` on this side (#321): the watcher of Gradio's calls to Forge - its straight-to-server calls, and apart from them its posts to the queue - on the page's fetch while a tab that uses it runs; the two waits for a control's own calls, none open and the one just made answered (#3); and Forge's refreshes, one at a time in one line for every caller (a batch landing, a sync's end, a delete, Send's): the checkpoint refresh, its answer waited for, then the extra networks refresh, ended when the step Forge chains after it is posted. Pressed together, the first read Forge's checkpoint list half rebuilt by the second, and the Checkpoint box went empty. A read of Forge's list waits for the line too (`afterRefreshes`): each refresh empties `checkpoints_list` while it walks the folders, and the Resources dialog's `send/checkpoints`, asked during one, answered success with 0 checkpoints - on 7880, 2 answers of 0 against 18 during the checkpoint refresh, a window of about 50 ms, and the dialog showed All 0 in 3 runs of 4 (#425). Send's helpers for Forge's controls move here in #325 |
| `send` | Send to txt2img / img2img, from any tab: which of your generations' images can be sent, and why not (`generationSendRefusal`, #410 - with infotext, or another tool's prompts in its data, #408 - the Send buttons both tabs draw and the stops behind them ask it, so what can be sent changes in one place - but the ⋯ menu's send into img2img, which sends the picture whatever the rule answers, #299); Forge's VAE / Text Encoder control, its UI preset, the one send plan (`/model-manager/send/plan`, `send.py`) and the source it hands the tab's loader, which builds the infotext on the server and sets the schedule type and Hires fix in the paste's own event (#302), an image-to-video model's start frame (`sendGalleryImage`, `sendInfotext`); and, with `into`, the picture itself into one of img2img's modes (#299, `IMG2IMG_SENDS`, the ⋯ menu's items) - put in by a canvas button of the mode's own, never the settings' loader (an answer that leaves a canvas as it is breaks it for the session: `scheduler/load.py`), its layer emptied, a missing checkpoint said rather than a stop; the Resources dialog's Send line it hands each dialog (`civitaiSendLine`, `generationSendLine`; for the Resources button `gallerySendLine`, `generationResourcesLine`, #377), with `choose` from a tab's own box or Send as… - which it never reads itself: the dialog's own Send comes back through it |
| `sent_from` | which image a tab's prompt was sent from (#108): noted by Send once the tab is filled (`noteSent`), kept while any of the text it put in is left in the prompt box - followed through each change, a text Gradio writes with no event seen at the next key or press - and asked for by the buttons' own page code (`scheduler/capture.py`) with the page's `mm-sent-from` event. The rule is the owner's: words added or changed keep it, all of them gone lets it go, however they went |
| `notices` | the notices in the page's corner that say what a Send did or could not do (`showNotice`), Send's own until #357: one column, newest at the bottom - four shown, "+N more" above, counted from the page; a × each, with no text of its own; every clock held while the pointer is over the column, or focus is on a ×; and a notice that stays (`stay`) until its end, its words, bar and edge updated in place, no × until then - the settings window's progress while stored images are judged again is one; and Past notices: each kept as it appears - one that stays, at its end - as its words and each link's setting, never markup, the last 50 in the browser tab's `sessionStorage`, read back at the next page; a button under the column, and "+N more", open them. Unless Keep past notices is off: then nothing is kept, the list is emptied, and "+N more" is disabled - followed at load (ui-options), at every `mm-settings-saved` whatever its `changed` says (a tab that missed another's change saves what the server holds, and hears "nothing changed"), and at an Apply on the Settings page naming it (ui-options asked afresh, not the page's first answer). The window's box saves it through `settings.save`, which `settings` offers: notices cannot import settings, which imports it. Send and the settings start it (`STARTS`); its stop takes the column away |
| `chips` | an image's LoRAs and embeddings as chips under the prompt, after a send: their rules, and the chips on the page |
| `resources` | an image's resources and the Resources dialog every gallery opens, each passing the version its gallery is of (`own`), first among the rows that are not a checkpoint (#479): which Civitai versions they are, whether the library has each, and a Download into it - through the downloads list, which polls for it, as for every download; and each row's way to its model: CB, the Civitai Browser, and MM, the Model Manager, where the library has a file of its version or else of its model on record (`resources.listed_here`, #268) - by the row's ids, never a hash |
| `several_runs` | What each runs with (#400, #406): the column beside a list of ticked checkpoints, asked of the press's own decision (`POST /model-manager/queue/several/runs`) and drawn alike by the Resources dialog and Change's window - one ask out at a time, the newest list asked once it answers (#433). The settings' names and how a value is written, the one-pick view's too. Imports `core.mjs` alone, as `resources` and `several` both import it |
| `wan` | a video's frames and size as Wan makes them |
| `dialog` | every question the page asks, and the container any dialog opens in (#292): the browser's <dialog> opened as modal - above everything, the page behind held and out of reach, Esc and a click beside it closing the top one alone and going no further, focus in and back - with what the caller may turn off (`openDialog`); a question laid out from parts handed as data, never markup, its buttons by type, `primary`, `secondary` or `danger` (`ask`); the progress popup (`showProgress`); whether a dialog is showing (`dialogShowing`). No templates: each caller lays out its own question, Cancel first and the main action last by convention, so the default focus - the first button - is the safe one. Every window is in the container too, its content its own: the settings window, both Sync windows (their <dialog> in the tab's markup), and Show All, Resources and a task's details (`openMetaModal`, which draws an open one again in place) |
| `menu` | the ⋯ menu a tile opens, in the Generations and the Civitai Images tabs (#298), and Feedback's in every tab's header (#443): drawn from items each opener hands it - an item may add an icon of the caller's own code, a line on what it is for and a ↗ (`menu-rich`); one that adds none draws as it did before; measured, and placed inside the window - below its button, else above; growing left, else right; moved in, and capped with a scroll of its own, where neither fits (`placeMenu`, numbers in and out); closed by a click outside it, Esc - caught on the document's way down, so neither tab's keys nor the WebUI's interrupt hear it - a scroll of the page, a resize, or its own ⋯ again (`closeMenuOf`, which each tab's action asks first: the click-away listener closed it, and the same click opened it again); one for the page, its listeners through the opener's scope - a tab's or a service's; an opening button with `aria-haspopup` shows it open (`aria-expanded`) until it closes, whichever way; and an item to another tab, greyed while that tab is not available (`tabItem`). Placed by its right edge alone before, it ran past the window's left edge and below its bottom. And the rule that keeps a toolbar's list inside its tab, read from the left (`placeToolbarMenu`, `placeFromLeft`, `frameOf`), moved here from `grouping` (#497) so a tab places one without the tile tabs' module |
| `settings`, `viewer` | the settings window, and the image viewer every gallery opens - with the modal the metadata and Resources windows open in. The viewer itself is a `<div role="dialog">`, not modal: the page behind it stays live, and what it adds to the page goes in the page's body (#130's plan assumed otherwise) |
| `previous_position` | Previous Position (#250): the place a tab's action noted before it took the page to another tab - a Send, a link to the Model Manager, the Civitai Browser or the Civitai Images tab (#501) - and the button back to it, in the Model Manager, the Generations and the Civitai Images tabs, and the Civitai Browser since 0.91.4 (#458). Noted by the action, never by scrolling: the way up to the tab bar would be noted too. Each keeps it in the browser's storage, so it survives a reload (the tile tabs since #264). In the tile tabs the place is the tile left, not a height, and the button says ↓ Back to image (#264): the Generations tab lists the newest first, and each batch generated after a Send pushed every tile down. It is named by what it shows - the image, its batch, the groups opened to reach it - and the button looks for it in the grid shown, the image or the batch or group that holds it: through the parts loaded, then loading more up to 20 (`SEEK_PARTS`), then on only if the person says so; while it loads, the button reads Looking... and a press stops it - but over a grid started since, a press looks again in the new grid once that search ends (#476); not found, the page stays (`seek`, over the grid each tab hands it). They keep it until its right-click or the next place noted, whatever the grid does - Refresh, a filter, a group opened, Back, a search: the clears each grid start made dated from when the place was a height (#476) |

## What the pieces assume about each other

### The page

**The Resources dialog's Send line offers your checkpoints** (#377), handed
by Send to every dialog - the Civitai Browser's too since #458, its image
fetched by the server for each request (`live`): a box, Choose the
checkpoint to send with - ticked in every stop, by the tabs' box and Send
as…; opened with the Resources button, as the image's checkpoint row says
Installed or not, no plan asked - over a list of what Forge lists, asked of
`send/checkpoints` only once the dialog's missing-resources lookup has
answered, which is where the suggestions come from. Every pick is sent by
Forge's name (`use_checkpoint`). #278's tick and dropdown offered another
file or version of the image's model, and nothing when neither was held:
Send stayed grey for ever. Closing the dialog ends nothing: `resourcesSend`
is reset only by its Send or by the dialog opening for another image, so an
ask waiting in `askPickList` still goes out after Esc, its answer drawn
nowhere. #425's plan said a closed dialog asks nothing, and the build
review's suggested check was built on that; a check of "replaced during the
wait" opens a second dialog, which shares a version with the first and gives
it other row data: with no version shared, a redraw from the late request's
own row passed (0.83.1).

**While the list shows, it is asked again only by a download landing or
Send's timed check** (#417). Check again is drawn only with Choose the
checkpoint unticked - `sendLineStatus` gives the choosing line text alone -
and pressed then it asks no list: `askPickList` returns while not choosing.
With Choose ticked, the list is asked again when any download batch from the
dialog lands (`listAfterDownloads`); when Send's check finds the image's
checkpoint ready, only for `missing` and `not_listed`, every 1 s for up to
10 s (`TIMING.sendRecheck`); and when Choose is ticked again after a download
landed while it was off. An away checkpoint (`gone`, `unseen`) is asked once,
then given up. #417's issue steps and its first plan's live check - a
checkpoint the library lacks or renamed aside, Untick all, Check again -
could not reproduce the fault: with the image's own file away the list picks
nothing, Untick all stays disabled with nothing ticked, and no Check again is
drawn. The plan review found both. On 7880, an embedding's download landing
from the dialog asked the list again 0.2 to 0.3 s after (2026-11-21).

**The settings window holds every section's fields, and shows those of the
tab it was opened from.** Opened from the Model Manager, the Civitai
Browser's page-size field was hidden and a Playwright fill timed out; another
section's setting is saved through `POST /model-manager/settings` (#230).

**Every row the settings window draws as `.mm-settings-field` carries a
`.mm-settings-error`.** `refreshModified` writes into each one's, and a row
without it threw inside `open`: the window said only "Could not read the
settings: Cannot set properties of null", which named no row. #368's waiting
line did, until it got an empty one.

**One downloads list for both tabs.** `downloads()` in
`javascript/shared/downloads.mjs` polls once and draws into each tab's panel -
started by the Model Manager and the Civitai Browser, null before. It
is module state: the tabs share one copy of the module (see
`javascript/AGENTS.md`, "The WebUI's rules, which are not obvious"), and so do
the notes, the update notice, the Your generations switch
and the settings window - none of them on `window` since #93. The list's order is the server's - the order downloads were added in, which ↑/↓
change - and a state never moves a row; the page keeps that order apart
(`sequence`), as an object's number keys come out sorted. Its rows are kept
by file id (#374), and a key below 0 - a stand-in for a kept download whose
file its turn has not named - is a key too: `downloadKey` reads one, never
`safeId`, whose null for it would make that row's Cancel send 0, which
cancels every download. It asks for the list
when the page loads, and draws it again once Gradio has drawn the panel: a
paused download polls nothing, and the panel used to stay hidden after a
restart. Its poll stops once nothing runs, so a finished download stays in the
list until it is dismissed (`dismiss`, Clear finished). Between two looks,
while the open Resources dialog shows a row of one that is coming, a quick
look (`quickLook`, each 250 ms, #477) draws that row's Download cell alone:
redrawn as often, the panel's buttons and the chips would be replaced under a
press, and their changes would hold off `onAfterUiUpdate`
(`javascript/AGENTS.md`). A suite that
empties its stand-in's progress answer never makes the list forget one -
#402's check waited for that in vain, and `downloads().dismiss(fileId)`
did it.

**A gallery's Send sets up its own model first** (#134) - but the Civitai
Browser's (#458), whose version the library usually lacks: it hands Send
the version's id and base model alone, no file, and the image's own data
decides. The gallery's file is the primary: a checkpoint is loaded, a VAE
or text encoder takes its kind's place (`pick(own=)`), an upscaler becomes Hires fix's, a LoRA or embedding a
chip. The rest is picked as before, never over it. The image's checkpoint is
the one thing Send cannot go without: one the library lacks, or this WebUI
cannot load, stops the send and opens the image's Resources, where one of
yours can be picked, and whose own Send, its box unticked, works once the
server says the image's can be loaded (`checkpoint_problem`). Any image that
names no checkpoint - a Civitai one outside a checkpoint's gallery, or one of
your generations - stops all the same, and its dialog's Send into txt2img
waits for a pick, never for the server (`not_named`, #408, #455). A Civitai
one had Send and Send as… disabled until 0.88.6, Choose checkpoint ticked or
not (`cannotSend`): the server's
plan answered no problem for it, and a press that got through went out on
whatever Forge had loaded; it answers `not_named` now, before any lookup.
Before, a LoRA's or VAE's gallery left Forge on whatever it had loaded.
Opened by a stop, the dialog shows its list, and its Send waits for a pick
whatever the server answers (`sendAgainButton`: `line.choosing ?
Boolean(line.chosen) : own`). A check of the stopped Send's wait unticks the
list first: #408's break that let the re-check through failed no check until
it did.

**Send sets a field through Forge's paste wherever the paste has one** (#138).
Gradio 4's dropdown takes a value only from a choice pressed in its open
list: writing its text and firing its events changes nothing, and Gradio
puts the text back once the field loses focus. A control in a closed
accordion is hidden, takes no focus and opens no list - Hires fix's upscaler
sits in one, and pressed there it was never set, the text left blank. So a
field the paste knows goes in the infotext the server builds
(`send.civitai_infotext`: the upscaler, ADetailer's switch, a video's
frames), which sets it hidden or not, and turns Hires fix on only with
`Denoising strength` too. Send presses an option itself (`chooseOption`)
only for a control the paste does not cover and that is always shown - the
UI preset, the VAE / Text Encoder control - and gives up, the text as it
was, when no list opens. The schedule type the loader sets in the paste's
own event (#302); the page presses it only where Forge's own paste button
pasted instead. A
suite's stand-in has to behave so: a plain `<input>` stood in for the
upscaler, and the suites passed while it was never set.
Gradio opens a dropdown's list only in its focus handler (`handle_focus`),
and a browser refuses the focus to anything outside an open modal dialog:
under Send's progress popup, or the settings window, every file the VAE /
Text Encoder box had to add was left out and Neo's UI preset was not
switched (#493). So the page opens and closes Forge's dropdowns through
`openDropdown` / `closeDropdown` (`send.mjs`), which hand the input the
focus or blur event where the browser refused it - only to a rendered input
(`offsetParent`), so a control in a closed accordion still opens nothing -
and Send's progress popup covers one fetch at a time (`underPopup`), never
a change of Forge's controls.

**Forge's paste reads the infotext by its own rules.** The last line is
read as settings only when it holds 3 or more `key: value` fields;
otherwise it becomes part of the prompt (Neo's `modules/infotext_utils.py`,
line 365). And `, width:` and `, height:` are rewritten to `Size-1` and
`Size-2` (line 389), so a metadata `width`/`height` the infotext passes on,
as it does every field it has no rule for, overrides its `Size`: a 2304 x
1664 picture whose metadata said 512 x 512 went in at 512 x 512. That rewrite
is Neo's alone: the original Forge's paste ignores `width` and `height`, and
`Size` wins - an image whose data gives its size only as width and height
came out there at the picture's size until 0.78.16 (#333: 11 of 151 Civitai
Sends in the original Forge, 2026-10-22; 11,150 stored images). So
`send.civitai_meta` takes Size from them where the data gives no Size, and leaves
them out where they form no size, where their shape is not the picture's
(0.67.0, #302), and after a Wan model's rounding. A line of two
fields became prompt text, so a short one writes `Size-1` and `Size-2`, and a
value with a line break is quoted as Forge quotes it (0.67.5, #313). A sampler
Forge does not know becomes its first, DPM++ 2M, without a word
(`get_sampler_and_scheduler`): Send matches by Forge's own names - aliases and
k-diffusion function names (0.67.6, #309) - and names what this WebUI lacks,
setting nothing (0.67.7, #307). Neo's parser turns `Sampler: Undefined` into
Euler and Simple whatever the text (`infotext_utils.py`, line 388); the
original Forge's only in a text naming both `Civitai` and `FLUX` (line 286),
else it is a sampler like any unknown one and becomes DPM++ 2M - a Flux
image's Send there showed DPM++ 2M (2026-10-22, #306). The original Forge's
parser writes `Schedule type: Automatic` where the text gives none - no
schedule type given. Neo's drops `Clip skip` from every paste
(`e447ffe1`, no reason given), where the original Forge makes it an Override
settings entry - except in a text naming both `Civitai` and `FLUX` (line 286,
the same check as for `Sampler: Undefined`), which Send's text for a Flux
image does not: there the entry is made too, harmless as Flux takes no clip
skip (2026-10-22, #306). An Override settings entry applies to each
generation and is put back after (`processing.py`, 802-846):
setting Forge's Clip Skip itself carried one image's value into later
generations, other models' included, so Send adds the entry (#318). And Neo's
Apply settings sends every field the Settings page shows (`run_settings`): a
setting changed on the server, and not on the page, is written back.

**A grid placed by the tab (#240) has the browser's habits to reckon with.**
Fast (`tiles.mjs`, `placedGrid`) keeps only the rows within 3,000 px of the
view on the page, and that changed four things the browser's grid never
showed:

- **A removed image keeps downloading.** The browser does not stop a
  download for an image taken off the page. `media.mjs` freed its place among
  the 64 loading at once (#213) as it was removed, and with Civitai's answers
  held 2 s a fast scroll had 214 in flight. A place now frees at the image's
  own load or error, or after 30 s.
- **The browser's scroll anchoring stays on.** `overflow-anchor: none` on the
  grid made the browser anchor on what is below it - the grid's end - and
  follow it as each part made the grid taller, which brought the end near and
  loaded the next: 145,153 px when the drag stopped, 2,195,453 px a minute
  later. No suite can see it; the test pages have no anchoring.
- **Measuring a collapsed grid pulls the page back.** A reset collapsed the
  grid, and placing measures it: Rate at 6,000 px down put the page at 0. A
  redraw of the same tiles (`reset({ keepHeight: true })`) keeps the height
  until they are placed again; new data still collapses it.
- **`display: contents` has no box.** A tile's set is one, so
  `scrollIntoView` on it scrolled nothing, and closing the viewer left the
  Classic grid where it was (#253): `showTile` asks the tile itself.

## Two WebUIs: everything has to work in both

- **The UI preset control.** Neo's is a dropdown; the original Forge's a row
  of radio buttons (`sd`, `xl`, `flux`, `all`). `switchForgePreset`
  (`send.mjs`) presses the matching radio; typing into it as a dropdown
  cleared the first radio's value.
- **The Checkpoint box.** Neo's is `#setting_sd_model_checkpoint`; the
  original Forge's has no id, and is found by its label in the quick settings.
  Its block has no `elem_id`, but Gradio gives every such block an id of its
  own, `component-<n>`: a lookup for "the block with no id" finds nothing.
  0.100.1's top-bar boxes were never drawn in the original Forge for that
  reason, with every suite passing, since the suite's stand-in block had no
  id; the live check on the original Forge found it (#489).
  Forge's `selectCheckpoint` matches a name loosely. Neo
  (`get_closet_checkpoint_match`) takes an alias, else the shortest title
  holding the name, and warned "Failed to find model" for none until its
  30 October change (`1f2f068d`) - since then it asserts, and answers 500;
  the original Forge (`match_checkpoint_to_name`) takes the first title that
  holds the name or sits inside it. So Send hands it Forge's own name
  (`checkpoint_name`): a guessed one can select another file (#323; read
  from the code, not seen). That change gave `selectCheckpoint` a second
  argument, a list of VAE / text encoders, which its server step requires
  (`json.loads` of the hidden `change_modules_text` box,
  `modules/ui_settings.py:337`): called with the name alone it answered 500
  and changed no checkpoint - every Send on such a Neo until 0.81.4 (#430).
  Once a checkpoint card has been clicked, the box keeps that card's list,
  and a one-argument call passes, inheriting it. Send passes `[]`; every
  earlier Neo `ui.js` (128 of the 130 commits that touch it) and the
  original Forge define `selectCheckpoint(name)` alone, and drop the second
  argument in the browser.
  Passing the image's own modules there instead does not work: with short
  names on (Neo's default) the server turns each name into its path inside
  the module folder (`main_entry.module_map`) - `flux\ae.safetensors` for a
  file in a subfolder - which the short-name box does not offer, and a name
  Forge does not list raises `KeyError`: the 500 again, and no checkpoint
  (#430's option B, not taken).
- **The checkpoint list.** Both WebUIs refresh it at every page load
  (`Context.root_block.load(...)` in `modules_forge/main_entry.py`: Neo line
  65, the original Forge line 96), so a checkpoint Forge does not list is one
  added after the page loaded. Its VAE / Text Encoder list is filled by the
  same call (`refresh_models`), so a module put in a folder by hand is listed
  only after a page load or that refresh: closing and opening the settings
  window lists nothing new, and its Refresh presses Forge's first (#368).
  Send presses Forge's refresh for a checkpoint not listed and asks again
  (`whenListed`, #323). A live check of that case adds the file while
  the page is open, and syncs from outside the page: reloaded, #323's second
  link was listed before its Send; a sync started from outside, with the page
  open, left the third unlisted.
- **The VAE / Text Encoder control.** Neo's has the id `setting_sd_modules`;
  the original Forge's has none, and is found by its label. Every change to
  it is a request of Forge's own carrying the whole selection. Neo binds its
  `input`, whose trigger mode is `once`: Gradio's page drops a change made
  while one is open, and each carries the list as it then stood, so Forge
  kept a list from partway through and the control showed the rest: 5 of 5
  Sends of 2 or 3 changes with the answers held 1 s (2026-11-25, #3), and
  Neo saved that list as the preset's own too. Over 488 Sends in October, 4
  of 13 that made 2 or 3 changes ended so, against 0 of 88 of one; what was
  asked of Forge was not recorded then. A dropped change also sets a pending
  mark that only a good answer takes off, read in Gradio's code: the open
  request failing then, the control ignores every later change of that page.
  So Send patches it - takes out only what is
  extra, adds only what is missing, touches nothing when nothing differs -
  and waits for the answer to each change (`answered`, `forge.mjs`, 0.84.4),
  10 s in all, past which it makes no more; and then asks the server what
  Forge's setting (`forge_additional_modules`) actually holds. Of
  two Sends the older stops changing the box: a new way to send takes a turn
  (`takeTurn`) after its own stops and before the UI preset, stops where
  `replacedBeforePaste` says so - after its checkpoint's press and right
  before its paste - passes the turn to `switchForgePreset`, `pasteInfotext`
  and `applyModules`, and calls `turnFailed` where it fails before the paste,
  as the check the older Send skipped is then made. The original Forge binds
  `change`, which is `always_last`, read in its code: it keeps the last
  change. Neo's checkpoint step (below) is another event that writes the same
  list, from the control as it stood as the step began: held 2 s, it put the
  old list back after Send's changes, 3 of 3, and with no notice; at its own
  speed it was never seen to (2026-11-25). So a checkpoint is pressed through
  `pressCheckpoint`, its answer passed to `applyModules` as `pressed`, and
  waited on before the first change (0.84.5). A hand pick in Neo's
  Checkpoint box is one straight call, `ui_checkpoint.input(checkpoint_change,
  ...)` (`modules_forge/main_entry.py:77`), with no step chained after it,
  unlike Send's press of `change_checkpoint`: a patch that starts once that
  call has answered meets no later write of the list. The original Forge's
  box (`change`, queued) runs `checkpoint_change`, which writes no list
  (`main_entry.py:242`-`255`). The
  control can also be stale
  before Send acts, so a patch with nothing to change leaves Forge holding
  something else: a page loaded fresh draws it as the UI was built, while
  Forge keeps the last selection, and a switch to the flux preset brings
  back that preset's saved list (`forge_additional_modules_flux`). Over 397
  Sends on Neo (2026-10-21), 9 ended so: 4 after a fresh page, 4 after the
  flux switch, 1 of two changes. So with nothing to change Send asks Forge
  (`heldByForge`), and where the two differ takes the box's last file out and
  puts it back, or - none needed - puts one Forge holds in and takes it out
  (0.84.6, Neo only). Putting in the file the fresh box hides as its only
  value makes no request; taking it out does, 6 of 6 (2026-11-25). On a Neo
  with its 30 October change each Send runs Neo's whole checkpoint step (`_load_presets`): it first copies
  the page's box, and its Diffusion in Low Bits value, into Forge's settings
  without saving, and refreshes what Forge will load only when the
  checkpoint changes. So with the checkpoint already loaded and the box
  stale, Forge's settings take the box's list, Send's check agrees - it reads
  the settings (`forge_host.current_modules`), not what will load - and the
  old list loads: on 7870 no "Model Selected:" line followed such a Send,
  the last still naming the VAE (#430, left as Neo's own). That line, or a
  Generate's "Loading Model:", is the only witness of what will load.
  Since 0.84.6 a Send makes the box's request in the fresh page's case too:
  a Generate after one, the checkpoint already loaded, loaded it again with
  `'additional_modules': []` (2026-11-25).
  Neo's checkpoint click (`_change_model`), the step after it
  (`_load_presets`) and the box's change (`modules_change`) are
  `queue=False` and take no lock: a running generation does not hold them.
  Measured on 7880 during an SD 1.5 generation, and with Forge's refreshes
  pressed just before: 5-46 ms each, a Send's whole box step 1.5-1.9 s
  (#493). "Forge did not take the VAE / Text Encoder change" is not Forge
  being busy.

## Learned the hard way

### Proving a change

- **prove.18** **Two pages side by side share one Forge and one browser.**
  Each page is brought to the front before it sends - Chromium slows a
  background tab's timers - the first page alternates, times are compared only
  between sends in the same place, and a picture is waited for until it
  changes. Where the old code's clock stopped early, its times are not
  compared.
- **prove.19** **A paired check sends from every place the code is reached
  from** - each gallery, and each extra it adds (an upscaler, a video's
  frames, img2img for an image-to-video model, a LoRA renamed) - and picks its
  targets as the tab shows them: the tabs hide what is rated above PG by
  default, and a batch has no ⋯ menu.
- **prove.24** **A stress test compares the page with the source data, never
  with the code's own plan**, with Forge's own paste of the file's infotext as
  a second witness. A difference the code makes on purpose is listed as an
  outcome of its own, "on purpose", counted toward the stop rule and never
  marked "same". A check after the Resources dialog reads the file the dialog
  offered. Such a test cannot see data that contradicts itself.
- **prove.29** **A generation recorded with its press is replayed, not
  pasted**: a live check of what Send pastes uses a Civitai image, or a
  generation Sync images added.
- **prove.33** **A whole-tab fingerprint is not stable across a restart**:
  ADetailer's checkpoint box takes a value per process, and ForgeCanvas names
  its elements with a uuid per process. Compare control by control, against a
  second process of the same code.

## Kept elsewhere, and true here too

Rules whose main code is in another folder, which this folder's code must
keep as well:

- `model_manager/AGENTS.md`, "`nsfw.py` is the single source of truth".
- `model_manager/AGENTS.md`, "Two rules for one thing drift".
- `model_manager/AGENTS.md`, "A path is shown from where Forge was told to
  look".
- `model_manager/AGENTS.md`, "A refresh replaces a gallery whole".
- `model_manager/AGENTS.md`, "A long job is one of its kind".
- `model_manager/AGENTS.md`, "The download queue is the service's own".
- `model_manager/AGENTS.md`, "A gallery switch's number holds when it is
  flipped".
- `model_manager/AGENTS.md`, "A synced image is the recorder's second witness".
- `model_manager/AGENTS.md`, "A shared library holds the other WebUI's files".
