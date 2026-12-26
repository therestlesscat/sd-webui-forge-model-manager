# `javascript/`: the page

How the WebUI loads the page's scripts, and what the tabs' scripts and the
shared modules assume of each other. `javascript/shared/` has a file of its
own; `javascript/tabs/` has none, and this one is its.

## What the pieces assume about each other

### The page

**Calls between files go through `shared/calls.mjs`.** A shared module that
offers something to the page - the settings window's `settings.open`, a
tab's `cardPreview.<setting key>` - provides it by name; the others `call`
it. They reached each other through window globals (`window.mmShowModel`),
and a caller found out what was missing its own way, or not at all.
`check_js_references.mjs` fails on a file that reads another's window
global, and on a call to a name nothing provides. Events stay window events
(`mm-settings-saved` and the others named `mm-`).

**A tab reaches another only through the loading module** (#184):
`available(tab)` - on, and started in this page - and `open(tab, entry,
...)`, which shows it and calls one of what its script `entries` offers
(the Model Manager's `showModel`, `showFile`, `showVersion`,
`showSyncDialog`; the Civitai Images tab's `showSearch`, #501). Tabs called
each other's actions by name, each checking `ready()` its own way, and drew a
link whether its tab was there or not. A
link to another tab is disabled, saying why, while that tab is not
available - `linkTo(tab, title)` draws it so, and the loading module keeps
every `data-needs-tab` element so after each update. `check_js_references.mjs`
fails on a tab, or a shared module but the loading module and `tabs.mjs`,
naming another tab's area in `call`, `ready`, `provide`, `showTab`,
`tabButton` or `tabShowing`, or importing its script.

**Markup names what it does, the same way** (#95):
`data-action="modelManager.selectModel"`, with what it needs in `data-*`,
which one listener for the page calls - a field on its change, anything else
on a click, the innermost action alone, with the element's data, the element
and the event. Inline handlers reached window globals by names in strings, in
the modules' templates and the tabs' Python, and no check followed them
across: `check_js_references.mjs` fails on markup with an inline handler and
on an action name nothing provides, in the JavaScript and the Python alike -
within an area some file provides: a misspelt area passes (#147) - and on any
window global but `mmSharedVersion`, which every tab needs before
the registry has loaded. A suite presses what the page draws (`act`, `tick`,
`press` in `tests/js/harness.mjs`), through the real listener.
The listener stops nothing, and no action does: a stop in the metadata window
once kept Copy JSON's click from the listener that copies. Listeners outside
the actions stop their own events - a gallery's selection mode takes a tile's
click in the capture phase. An action runs as the click reaches the
document, after anything around its element has heard it - an inline handler
ran first: the viewer, which closes on Send, closes once the click is done.

**A request names what the person picked, never what the server handed the
page.** The sync dialog fetched the files its filters select
(`/models?paths_only`, gone since #466), then sent them back comma-joined to the sync and its
cost: a comma in a path cut the file out, and a long list broke the address
(#355). It now sends the filters, `scope=results`, read by `grid_filters`; a
model's Sync sends its id, and the server finds the files. The owner, on the
plan: "all information are calculated in the server, why does client has to
send this info back?"

**A box with a setting starts from it at every page load, and keeps nothing
in the browser.** #377 kept the Civitai Images and Generations tabs' Choose
checkpoint box in the browser's storage, like Preserve order, with its
setting only where nothing was kept: once ticked, it stayed ticked across
sessions while the setting stayed unticked, and the setting decided nothing
more (#383). The owner: "idea of settings is to set default value for the
checkbox". A tick now lasts until the page reloads (0.75.8). A box with no
setting may still be kept.

**A window that asks the server at opening and on a press gets the answers
in any order.** #232's Fill window: its question at opening, answered
after the press, put "idle" back over "running" - the page suite's first
run showed it; its rework found a lost press's follow-up question skipped
while the opening one was still out. An answer to a question asked before
the latest press is dropped and asked again (`presses` in
`javascript/repairs/comfy_fill.mjs`).

**An answer that swaps a card finds the page as it is then, not as it was at
the press.** #257's rating answers with the card, and the page puts it in
place of the old one. Two presses made while the answer was on its way broke
it, both found by its build review: the gallery's Civitai images tab, since
`redrawGenerationCard` draws the whole list where it does not find the card,
and drew your generations over it; and the viewer's Delete, which changed the
card it was handed at the press, replaced by then. After an await, the tab
showing is read again and the card is found again by its id
(`drawnGeneration`). A plan whose answer changes the page lists what else can
be pressed before it comes: another tab, model or switch, Show images, Delete,
Load More.
And what is left by the press: #502's press on a grid of groups marked the
groups above it to be asked again on Back, and not the grid it was pressed on;
a group opened meanwhile, then Back, brought the old groups back (its build
review, 2026-12-17).

**What a press sets before its answer is in is wrong when the answer fails,
finds nothing or is called off.** Four faults of #275 were this one. The drawn
pages were forgotten as Draw was pressed, so a draw under other filters that
found nothing lost them (its plan review). The ticks' filters were set at the
press, so ticks made on the page put back went at the next draw (its build
review). A search said at its press that there were more pages, long before
#275, and once it failed it could leave a Next that did nothing. And a draw
called off cleaned up, in its `finally`, a grid a newer draw had begun, which
said "No models found." while that one ran. What the answer decides is set
where it lands; what a press changed is put back where it brings nothing; and a
`finally` asks first whether its request is still the latest (`drawModels`,
`javascript/tabs/civitai_browser.mjs`). A plan that keeps something over a
request goes through its ends: an answer, an empty one, an error, and called
off by each other press.

**A job that changes rows a tab has drawn tells that tab.** The Generations
tab asks for its tiles as the page starts. #108's search then named 49,225
images, and the tab showed none of it: its window said "Press Refresh in the
Generations tab to see them", and the owner took the rows and menu items for
missing. It sends `mm-sent-from-found` at its end now, and the tab asks again
where it is, once it shows and no viewer is open over its tiles
(`showSources`, `javascript/tabs/generations.mjs`).

**A filter added to a tab's bar goes into its Save Search too** -
`currentSearchFilters` and `applySearchFilters` in the Model Manager,
`currentSearch` and `applySearch` in the Civitai Browser. Clearing the results
when a filter changes (#512) and Reset filters (#113) read the bar through
those alone. A filter left out of them changes the next page while the old
results stay, and a reset leaves it as it is. No check finds it by itself:
`filter_clears_test` and `filter_reset_test` name each filter by hand, so a new
one is added to both. Save Search in the Model Manager had left out Checkpoint
Type and Commercial Use, and no suite noticed (2026-12-26).

## The WebUI's rules, which are not obvious

- **Both WebUIs tell their page to send no Referer**
  (`<meta name="referrer" content="no-referrer">`, Neo's
  `modules/ui_gradio_extensions.py:60`, the original Forge's `:58`), and
  browsers send Sec-Fetch-Site only to https and this computer's own
  addresses. So the page's GETs carry no Origin, no Referer, and over a
  plain-http network address no Sec-Fetch-Site either; its `fetch` POSTs
  keep their own Origin (a Chromium probe, 2026-11-10). S1's round-3 name
  check looked for an https Origin or Referer, and refused all 18 of the
  page's requests through an https tunnel, seen on 7880. A rule about where
  a request came from is read against these headers as the page really
  sends them, probed first.
- **Esc that reaches the page interrupts a generation.** The WebUI's
  `script.js` (line ~199) listens for Esc on the document and presses
  Interrupt while one runs - on 7870 it logs "Cannot read properties of null
  (reading 'style')" when its button is missing. So a dialog stops Esc at
  itself (`shared/dialog.mjs`) and keeps focus inside: with focus fallen to
  the page, Esc reached that handler (#292).
- `javascript/*.js` become classic scripts, `*.mjs` become
  `<script type="module">`, **in filename order**. Subdirectories are not
  scanned: `list_scripts` uses `os.listdir`. So there is one, `loader.mjs`:
  the tabs' scripts are in `javascript/tabs/`, where the WebUI loaded each of
  them, whatever its switch said, until #183; the loading module
  (`shared/loading.mjs`) loads those that are on. A tab's script does nothing
  as it is imported: it declares what it will do (`tabWork`) and exports
  `start(scope)`, and all it adds outside its own markup - a listener on the
  document or the window, a timer, a hook, an observer, an action - goes
  through the scope, which takes it back when the tab is switched off
  (`tab_stop_test.mjs`), as each service's scope does with the last tab that
  uses it (`service_stop_test.mjs`). Back on in the same page, a tab built at
  this start and never started starts at once - unless a service it needs has
  stopped; one that ran here comes back only in a new page: a reload, or
  Restart WebUI (`POST /model-manager/restart`, the WebUI's own
  `restart_program`), which the popup offers. Only a new page is sure to hold
  nothing a stop missed; restarting a tab in place was weighed and dropped
  (#186). Restart WebUI is offered only where `is_restartable()`: started any
  other way than by `webui.bat` or `webui.sh`, the WebUI would exit and stay
  down.
- Nothing in the WebUI versions `javascript/shared/`, and Gradio's file route
  sends no `Cache-Control`, so a browser may keep a copy without asking. A
  plain import resolves to a URL that never changes, and a newly exported name
  becomes a link error that kills the entire tab. The tabs used their own
  `?mtime` - which stayed the same when only a shared file changed (15 of 60
  releases that touched shared/). They now ask `/model-manager/asset-version`
  for the newest mtime among the shared files, the tabs' scripts and the
  repairs' (#241: a new folder of page scripts joins `shared_version`'s list,
  or a browser keeps its old copy - `asset_version_test` checks each), once a
  page, in the loader (`window.mmSharedVersion`) - an area of `tabs.py`'s
  `ALWAYS`, like ui-options: gated `any`, it refused with every tab off -
  and import every module with it: one URL, so each also **runs once**, not once per tab. It is asked until it
  answers: both WebUIs serve the page, then add their own routes (the
  `/internal/ping` a restarted page waits on), and only then run the
  extensions' `app_started`, which adds ours - a page reloaded by "Apply and
  restart UI" asked too early, fell back to each tab's own version, and ran a
  copy of every shared module per tab, page state and all, for the session
  (#121). A 404 or no connection is waited out; any other answer is taken, one
  without a version as the loader's own. A wait that ended
  on any answer without a version once hung four suites, whose fetch
  stand-ins answer `{success: true}`, until their processes were killed.
  A shared module that needs another imports it the same way, under its own
  `import.meta.url`'s version. Both go through a helper, `const shared =
  (name) => ...`, and `await shared('core.mjs')`: a plain `import` is
  a URL without the version, and a second copy (`page_state_test.mjs` records
  every URL a shared module is asked for under, and fails on a second).
  `check_js_references.mjs` holds what is taken through it to what the module
  exports. A tab asks for every module it needs at once (`SHARED_MODULES`),
  then awaits each: awaited in turn, each module waited a round trip before
  the next was asked for. The check holds the list to the awaits. What it
  uses that has a `start()` it names in `STARTS`, which the loading module
  starts before it (#182).
- **A module is asked for once a page** (#465). WebKit before Safari 27
  resolves a second `import()` of a module still at its top-level awaits
  before it has finished, and the caller reads exports that do not exist
  yet: on an iPad no button of any tab worked (`Cannot access 'pickLists'
  before initialization`). The page made 336 `import()` calls for 38
  modules, `core.mjs` 40 times. So the one `import()` of each address is kept
  in the page's map, `globalThis.__mmModules` - every `shared()`, the
  loader's ask for the loading module, and the loading module's for a tab's
  or a repair's script (`askFor`) - and every later ask waits on that
  promise; one that fails is dropped, so the next goes to the browser again.
  The map is on `globalThis`, as `calls.mjs`'s map of offered actions is:
  a suite that imports a module with no window (`resource_chips_test`)
  failed on `window.`. `page_state_test.mjs` fails on a module asked for
  twice while the tabs load, `check_js_references.mjs` on an `import()`
  outside the map's ask, whole - a map of a file's own, a `has()` on
  another, a failure kept for good each failed it in the build review. Desktop browsers made a second ask wait already; Node
  does too, so no suite can show WebKit's early hand-over.
- **Gradio writes a `gr.HTML` block's markup when it mounts, and again only
  when its `value` changes** (4.40.0, `Index-DNGLAMyK.js`, the same compiled
  file in both WebUIs; read, not tested live). Nothing changes our tabs'
  value: no event has a tab as its output. Until 2026-12-15 this line said
  Gradio re-renders the block wholesale, from a banner whose style was lost
  at startup (52babfa), which a script running before the markup is there
  explains as well; #498 was filed on it and closed. What is drawn at load is
  still drawn again from `onAfterUiUpdate`, as the markup can come later.
  This says nothing of Forge's own controls.
- **A tab is found by its id, never its label or place.** Gradio 4 gives a
  tab's panel the id it registers with (`tab_<id>`: `tab_txt2img`,
  `tab_model_manager_tab`) and its button that id and `-button`, the same in
  both WebUIs. Labels are translated by a localization and the tab bar can be
  reordered; the label lookups and "img2img is the second button" broke on
  both. Gradio shows a tab by setting its panel's display as it draws, and a
  hidden tab's grid measures nothing: `showTab` (`shared/tabs.mjs`) resolves
  once the panel shows, where a fixed 100 ms wait searched a hidden tab on a
  slow machine. A tab asked to show a model switches to itself and waits; the
  caller only calls.
- **Gradio draws the tabs after the scripts have run.** A module's top level
  finds none of its tab's markup; something drawn from there - an answer that
  comes back at load - is drawn again once the container is there, from
  `onAfterUiUpdate` (the downloads panel, the notes). A tab is started once
  its markup is there (`scope.markup`, in the loading module): the Civitai
  Browser's start did not wait, and in one load of three on Neo it bound Save
  Search, Enter and the Type box to nothing (#128).
- **A click on a tab's button never reaches the document from it.** Gradio's
  Tabs replace the button clicked with a selected one first, so a listener
  on the document sees a detached target (seen 3 of 3 on Neo). Watch for the
  tab showing - `tabShowing` from the scope's `tabChange` (the WebUI's
  `onUiTabChange`: 3 to 5 ms after the press, where `afterUpdate` came 151 to
  272 after, #435) - not the click (#128). It does not run for two presses
  within one script: the WebUI looks once they are over.
- **A page reload starts on the first tab, every field as the UI was built.**
  A prompt typed in txt2img was gone after one on 7870. So a popup that
  offers a reload says unsaved input is lost, and the loading module brings
  the page back to the tab that showed (`mm-return-to` in sessionStorage,
  #186).
- **`onAfterUiUpdate` runs once the page has gone 250 ms without a change**,
  200 ms in the original Forge (`scheduleAfterUiUpdateCallbacks` in the
  WebUI's `script.js`): each change starts the wait again, so one redrawn
  more often than that holds off every extension's callbacks. Only changes
  inside Gradio's app count; a dialog is added to the page's body, outside
  it, and its redraws do not. A callback
  that writes even the same text again changes the page and schedules itself:
  four of ours did, and every extension's callbacks ran four times a second,
  without end. Write only what differs - `setText` / `setTitle` in
  `core.mjs` - and `quiet_updates_test.mjs` finds any that does not. Markup
  with a button is compared as the browser reads it back, through a detached
  element (`redrawOpen` in `resources.mjs`): `disabled` comes back as
  `disabled=""` and `&#39;` as `'`, so `el.innerHTML !== html` can be true
  every time. linkedom keeps `disabled` bare, so a suite does not show that
  one (headless Edge, #268).
- **A tab switch keeps the page's one scroll.** A jump from deep in a gallery
  opened the other tab at that depth: its loading bar shrank the page to
  about 2,100 px, the view was clamped to its bottom, and Chrome's scroll
  anchoring carried it back to 3,730 as the images came in. The first visit
  lands at 0 only because the empty tab is one screen tall. Every jump goes
  through `goToTab` (`shared/tabs.mjs`, #263), and an entry answers where it
  lands.

## One stylesheet, one definition

All three tabs share `style.css`, and draw the same things: a filter bar, a
grid of cards, a details panel, a pagination strip, buttons. They were built
separately, each with its own class prefix, so for a long time each of those
had two definitions.

So:

- **css.1** **A component is defined once.** If both tabs draw it, one rule
  names both classes: `.mm-btn, .cb-btn { ... }`. Do not scope a copy to a
  tab: a copy at the same weight, later in the file, overrides the shared rule
  unseen - when a fix to the shared rule changes nothing in one tab, look for
  one.
- **css.2** **A `cb-`, `mm-` or `gen-` class is for something only that tab has** — the
  manager's sync dialog and its log. Not for a variation on
  something shared, nor for a state both have: a disabled filter is
  `.filter-disabled` in either (#84).
- **css.3** **A tab that needs a variation extends the shared rule**, with a modifier
  class and a variable where there is one (`--mm-btn-height`, `--mm-btn-bg`),
  rather than restating the box.
- **css.4** **State what decides a box; never let it be derived.** A
  `<select>`, an `<input>` and a `<div>` compute three different heights from
  the same padding, and Gradio's preflight resets `margin`, `background` and
  `padding` on every button inside a `gr.HTML` block, and its font, at a
  specificity one class cannot beat: each needs `!important`.

`tests/py/css_test.py` fails when a `cb-` rule and an `mm-` rule say the same
thing, so the next component that would have been copied has to be shared. It
does not yet look at `gen-` rules.

### Light and dark, every style

- **theme.1** **Every style covers light mode and dark mode. No exceptions.**
  A colour, a background, a border, a shade, a shadow: each is decided for
  both, and seen in both before it is done.

- **theme.2** **Take the theme's colour where there is one** - `--body-text-color`,
  `--background-fill-primary`, `--border-color-primary`,
  `--checkbox-background-color-selected` - with a fallback. Where it does
  not do in one mode, give that mode its own rule. This theme leaves
  `--input-background-fill` white even in dark mode, which is why the dark
  was once set outright, for both.
- **theme.3** **A colour of its own for one mode goes under `.dark`**: the light rule
  first, `.dark .x { ... }` after it. A `.dark` rule outweighs a later
  `:hover`, `.active` or `[data-state]` rule of the same weight, so it goes
  before them, or names the state itself (`.dark .x:hover`).
- **theme.4** **A shade is not a colour.** `rgba(0, 0, 0, 0.2)` darkens a dark page and
  greys a light one: a light mode gets a lighter shade (0.03-0.06), and the
  dark one moves under `.dark`.
- **theme.5** **Text on a dark badge over an image** - a date, a count, a button on a
  tile - is dark in both modes, and says its own text colour.
- **theme.6** **A grey is weighed on white.** `--body-text-color-subdued`, the
  version's grey (`#9ca3af`), is 2.54:1 on white: under 4.5:1 for text and
  3:1 for an icon. A control always shown takes `--neutral-500` (`#6b7280`,
  4.83:1) in light mode and the subdued grey under `.dark`, as the gear and
  Feedback do since 0.85.0. #443's plan gave them the version's grey; its
  fresh review found it. A colour is weighed on the darkest background it is
  drawn on too: an image card is 0.03 black, and 0.06 hovered.

**What the WebUI does to our markup, and what wins against it:**

- **theme.7** **Gradio colours every element in an HTML block** -
  `.gradio-container-4-40-0 .prose * { color: var(--body-text-color) }` - at a
  weight one class cannot beat. A colour of ours is set with `!important`, and
  so is every state rule that sets a colour on the same element, so their
  order among themselves holds. It reaches an icon's `<path>` too: an icon
  takes the button's colour with `svg, svg * { color: inherit !important }`.
- **theme.8** **Gradio's form reset draws every checkbox in its container itself**
  (`appearance: none`, and once ticked a white tick) with no fill: a ticked
  box is filled in our tabs (`#model_manager_app [type="checkbox"]:checked`
  and the other two roots). The settings window and the dialogs are added to
  the page's body, outside the container, and keep native controls.
- **theme.9** **It resets a `<button>`'s font, and not a link's**, so a button
  that opens a page is a `<button data-open-url>` (`core.mjs`), not an `<a>`:
  `link_buttons_test.py` fails on any `<a>` with `mm-btn` or `cb-btn`. A
  button opens on a click alone: no middle click, no "Copy link".
- **theme.10** **It gives an input and a button a bottom margin**
  (`.gradio-container-4-40-0 .prose input` and `button`, 4px), which only a
  last child escapes (`.prose :last-child`): a box with something after it
  says `margin: 0` (`.queue-select-switch > input[type="checkbox"]`), and so
  do buttons centred in a row (`.mm-page-num`), or the last sits 2px lower
  than the rest. The same rule, `.prose :last-child { margin-bottom: 0
  !important }`, takes the bottom margin of any last child in a tab, at any
  depth: room under one is its parent's padding.
- **theme.11** **It sizes a text input itself** (`.gradio-container-4-40-0
  [type="text"]`: 16px text, 8px 12px padding, a white box), beating one
  class: its type and element name under a parent class win (`.gen-sync-add >
  input.mm-settings-input[type="text"]`). A `<select>` inside a tab loses the
  same way (#243).

- **theme.12** **Seen in both modes, in a real browser, before it is done.**
  linkedom has no layout: probe in headless Edge (`tests/README.md`, "Probes")
  on a page that loads what the WebUI loads - Gradio's `assets/index-*.css`,
  the running theme (Windows' `curl.exe http://127.0.0.1:<port>/theme.css`),
  the WebUI's `style.css` and every extension's, in the page's order (its own
  `<link>`s list them) - one copy of the markup in light mode and one under
  `.dark`. Measure what the change is about with `getComputedStyle`, against
  the stylesheet before it (`git show HEAD:style.css`): what should not move,
  in either mode, must come out the same. And measure a new control against
  the same control elsewhere in the window; what it does to the box it sits
  in; a box placed against one the change resizes - a menu's list, absolute
  in its button's anchor - measured as well as the box itself; a row's fit at the width the live tab gives it; a window's fit in its
  own placement at a short window's height (headless Edge's
  `--window-size=1280,720` gives a 628 px page, a 720 px page needs
  `1280,812`), and "unchanged where it fit" at more than one height; a change
  inside Forge's own markup on the running test WebUI, not on copied markup; a
  control that switches a layout while open, switching, both ways; a list's
  room with more rows than the room holds; and alignment where the text ends,
  with a Range over the text
  (`document.createRange().selectNodeContents(el)`). The probe sets the
  page's font as the page computes it: the dialog's controls compute Arial at
  13.6 px, inside a 16 px dialog, where a 9em cell is 144 px. A line count
  from a Range's rects is taken per element: over a cell holding a button,
  the button's box and its text give two tops. And a mark drawn outside its
  box - a ring, a shadow, an outline - is seen in a screenshot of each
  container it is drawn in: `getComputedStyle` reports it whole where a
  parent's `overflow` cuts it off. The probe's markup is the change's own,
  as staged, never a mock-up's, which may hold a later commit's controls.
  A field moved out of a group loses what the group's rules drew in its other
  states: search `style.css` for every rule of the class it leaves,
  `::placeholder`, `:focus`, `:hover` and disabled included. #497's Min
  versions and File size lost their grey placeholders and their focus look in
  0.104.3, and it was found three versions later.

## Learned the hard way

### Proving a change

- **The Civitai Browser closes its details by hiding them** (`display: none`,
  `closeDetails`) and keeps their markup: a page suite's "details open"
  reads the panel's display. #456's first helper looked for a version pill,
  and passed both breaks that left the details open (its build review).
- **A service one tab leaves out of `STARTS` passes every page suite.**
  `service_stop_test` switches the tabs off in a fixed order and sees only
  the last one's list: with `feedback.mjs` taken out of the Civitai Images
  tab's `STARTS`, six suites passed (`check_references`, `service_stop`,
  `import_work`, `tab_stop`, `gallery_tab`, `page_state`), and that tab's
  Feedback did nothing on a page where it alone is on. The same held for
  the gear's `settings.mjs` before #443. `tab_markup_test.py`
  holds every tab that draws the header to both (#443's build review).
- **A trace settles a delay.** #112's viewer "closed late": the owner's
  DevTools trace (Performance, Save profile: a `.json.gz`) showed our click
  handler at 3.0 ms and the frame on screen 8.2 ms after the release - the
  65 ms was the button held. Event Timing's `duration` runs from the input to
  the frame on screen. A trace may open with a focusing click: anchor on the
  input being measured. Esc, read the same way, was 19.6 ms.
- **After a sync, its log covers the Model Manager.** The grid and the
  details are `display: none` until the log's Hide (`mm_sync_log_hide`), and
  Playwright's clicks failed as "not visible" (#229). The bar's text keeps its
  last words ("Syncing: 8/8 - Preparing..."); the sync's end is in
  `mm_status`.
- **A count of listeners is no leak until it grows.** Neo's window holds
  234 `scroll` and 234 `resize` listeners from Gradio's bundle from the
  start: one pair per dropdown, 234 `.gradio-dropdown` (2026-10-18). Group
  them by the script and line that added them (CDP's
  `DOMDebugger.getEventListeners`, with `Debugger.scriptParsed` for the
  scripts), and count again later, before calling one a leak.
- **A dropdown's choices are read from Forge's answer, not by typing into
  it.** Typed into, Gradio filters the list, and an opened box holding a
  value shows a filtered one: `juggernautXL_v8` typed found nothing on a page
  that listed it, and an opened Checkpoint box counted 0 and 1 options. The
  answer of Forge's checkpoint refresh (`/run/predict`, `data[0].choices`,
  read from the network) showed what the page was given: 42, 67 and 21 of 313
  (#321). And reading the box a few times does not clear a race: three such
  tries called #321 not reproduced, until the owner asked "are you sure way
  you check it is correct?".
- **A Gradio box emptied through its DOM value alone still holds its old
  value in Gradio.** A Send that then sets the same text changes nothing
  Gradio draws, and the box stays empty: #236's live check read "nothing
  pasted" after the card's Resources Send, which had pasted. Fill the box
  with other text through an input event first (Playwright's `fill`), then
  wait for the Send's text (2026-12-21). What Gradio holds of a prompt box is
  read from its own requests: Neo's token counter posts the box's text 1 s
  after an edit, while token counters are on (`javascript/token-counters.js`).
  #294's live check compared those posts with both boxes after each press
  (2026-12-26).
- **The settings window hides the settings of tabs that are off.** On 7870
  it showed 30 of 62, the Send group disabled, and a first measurement of
  name wrapping missed the longest name, 62 characters. Each name written
  into one visible row's label, measured and put back covered all 62 without
  changing a setting (#346: 416 px at most, against a 547 px column at a
  1024 px screen). Opened from a tab's ⚙, it shows that tab's settings
  alone - its band says "Showing Civitai Images Tab settings 10 · All
  settings 63" - and the rest are in the page, hidden: a Playwright wait for
  the Queue's switch timed out at 30 s (#269). Press All settings first.
- **Send's notices stay 12 s** (`.mm-notice`, `showNotice` in
  `shared/notices.mjs`, `TIMING.notice`), and longer while the pointer is
  over their column (#357). A check that sends again sooner and reads the newest
  notice reads the previous Send's: in the rc test of 0.68.10, Clip skip's
  notices came one Send behind until the check waited for the old one to go.
- **A gallery's page comes as a stream when the page asks for its status**
  (#132). The Model Manager's gallery page and the Civitai Browser's images
  answer `application/x-ndjson` - status lines, then the answer - and a test
  browser's `response.json()` throws ("Unexpected non-whitespace character
  after JSON at position 73"). Read the last line, or the page: #363's live
  check lost both answers and read the banners instead.
- **A download the page starts with `<a download>` passes `page.route` and
  `page.on('response')` by.** Chromium sends it from the browser process:
  #130's live check routed the save's address, by glob and by predicate,
  and caught nothing, and `response` never saw its headers. A failed save
  is made by changing the address the page's own control hands on (the
  viewer's `data-save-url`), so the press still runs `saveFile`; the
  headers are read with Windows' `curl.exe -D -`. Playwright's
  `download.failure()` reads `canceled` whatever the server answered, and
  Chromium names the failed file after the address's last segment with
  `.json` added (`save.json`). `saveFile` ignores a second press of the
  same address within 2 s: a check saving one image from two places waits
  past it (2026-12-06).
- **prove.10** **An empty grid: read what it asked the server.** The Model
  Manager's grid draws nothing until Load Models, and its filters are kept in
  the browser; the NSFW maximum "Unknown" hides nothing.

## Kept elsewhere, and true here too

Rules whose main code is in another folder, which this folder's code must
keep as well:

- `model_manager/db/AGENTS.md`, "A version is one row; its files are rows of
  their own".
