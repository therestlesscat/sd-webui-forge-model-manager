"""The Model Manager's filter toolbar (#497): one row, the buttons at its end."""

import os
import sys

# The extension and the test helpers, found from this file rather than from a
# working directory, so a suite runs from anywhere.
HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import fixtures                                       # noqa: E402

WORK = os.path.join(TESTS, 'work', 'toolbar_test')
import io
import re
import sys

UI = io.open(os.path.join(ROOT, 'model_manager/ui/tab_model_manager.py'), encoding='utf-8').read()
CSS = io.open(os.path.join(ROOT, 'style.css'), encoding='utf-8').read()
# The Model Manager's page code: its script, and the jobs it connects (shared/jobs.mjs).
JS = io.open(os.path.join(ROOT, 'javascript/tabs/model_manager.mjs'), encoding='utf-8').read() \
    + io.open(os.path.join(ROOT, 'javascript/shared/jobs.mjs'), encoding='utf-8').read()

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


def block(html, start_marker, nth=0):
    """The nth <div ...> block starting at a marker, by brace-free tag depth."""
    idx = -1
    for _ in range(nth + 1):
        idx = html.index(start_marker, idx + 1)
    depth = 0
    i = idx
    for m in re.finditer(r'<div\b|</div>', html[idx:]):
        depth += 1 if m.group(0) == '<div' else -1
        if depth == 0:
            return html[idx:idx + m.end()]
    raise AssertionError('unbalanced: ' + start_marker)


# One toolbar (#497): Search, the filters, Sort, then the buttons in a group
# of their own at the row's end - Sync, Log's place, Save Search, Load Models.
# Every place is found first: a missing one is -1, before everything.
check('there is exactly one toolbar', UI.count('<div class="filter-toolbar">'), 1)
# Each block found, not indexed: a missing one fails the lines after it,
# rather than stopping the suite.
def found(html, marker):
    return block(html, marker) if marker in html else ''


row = found(UI, '<div class="filter-toolbar">')
TOOLBAR_ORDER = ('mm_search', 'mm_type_dropdown', 'mm_base_model', 'mm_nsfw_dropdown', 'mm_options_dropdown',
                 'mm_sort_btn', 'mm_sync_btn', 'mm_sync_log_btn', 'mm_reset_btn', 'mm_save_search_btn', 'mm_load_btn')
places = [row.find('id="%s"' % i) for i in TOOLBAR_ORDER]
check('it holds Search, Type, Base model, NSFW, Options, Sort, then Sync, Log, Reset filters, Save Search and Load Models, in that order',
      (min(places) >= 0, places == sorted(places)), (True, True))
buttons = row[row.find('<span class="filter-tool-group filter-tool-buttons">'):] if 'filter-tool-buttons' in row else ''
check('the buttons are a group of their own', bool(buttons) and all('id="%s"' % i in buttons for i in TOOLBAR_ORDER[6:]))
check('and no filter is in it', any('id="%s"' % i in buttons for i in TOOLBAR_ORDER[:6]), False)
check('and no box around the sync', 'mm-button-group' in UI + CSS, False)
check('the button says Sync, and only that', '>Sync</button>' in row)
check('Sync keeps its strength while disabled - only while a sync runs - and no other button does',
      ('class="mm-btn secondary mm-sync-btn"' in row, '.mm-btn.mm-sync-btn:disabled {\n    opacity: 1;\n}' in CSS,
       CSS.count('mm-sync-btn')), (True, True, 1))
check('Save Search is an icon, its words in its tooltip and its label',
      ('class="mm-btn secondary filter-icon-btn"' in row, 'class="filter-save-disk"' in row,
       'title="Save Search: save these filters' in row, 'aria-label="Save Search: save these filters' in row,
       '>Save Search</button>' in row), (True, True, True, True, False))
check('and what a press did is said to a screen reader', 'id="mm_save_search_btn_said" class="filter-said" role="status"' in row)
# A running sync's Cancel is at the right end of its progress line (#497).
progress = found(UI, '<div id="mm_sync_progress"')
check('Cancel is on the sync\'s progress line, after its bar and text, not on the toolbar',
      ('id="mm_sync_cancel_btn"' in progress, 'mm_sync_cancel_btn' in row,
       0 <= progress.find('id="mm_sync_text"') < progress.find('id="mm_sync_cancel_btn"')), (True, False, True))
check('inside a line of its own, as the panel\'s display is the script\'s',
      '<div class="sync-progress-line">' in progress and 'id="mm_sync_progress" class="model-manager-sync-progress" style="display: none;"' in UI)
# Every sync walks the library (0.48): Scan Disk, once Refresh DB, is gone.
check('there is no Scan Disk button, nor its dialog',
      ('mm_refresh_btn' in UI, 'mm_scan_' in UI, 'Scan Disk' in UI, 'Refresh DB' in UI), (False, False, False, False))

for gone in ('mm_sync_meta_btn', 'mm_sync_meta_images_btn'):
    check('%s is gone from the toolbar' % gone, gone in UI, False)
check('Force is no longer in the toolbar row', 'mm_sync_force' in row, False)

# --- every control survived the move, exactly once --------------------------
CONTROLS = ['mm_load_btn', 'mm_save_search_btn', 'mm_sync_btn', 'mm_sync_cancel_btn', 'mm_sync_log_btn']
for control in CONTROLS:
    check('%s appears exactly once in the markup' % control, UI.count('id="%s"' % control), 1)

# --- CSS --------------------------------------------------------------------
# The row of buttons under the filters is gone from both tabs (#497): the
# buttons are on the toolbar, the Civitai Browser's status line on a row of
# its own, which wraps and keeps the buttons' height.
check('no row of buttons left, in either tab\'s markup, their scripts or the stylesheet',
      'filter-buttons-row' in UI + JS + CSS + io.open(os.path.join(ROOT, 'model_manager/ui/tab_civitai_browser.py'),
          encoding='utf-8').read() + io.open(os.path.join(ROOT, 'javascript/tabs/civitai_browser.mjs'),
          encoding='utf-8').read(), False)
status_at = CSS.find('.filter-status-row {')
status_css = CSS[status_at:CSS.index('}', status_at)] if status_at >= 0 else ''
check('the status line\'s row wraps, held at the buttons\' height',
      ('flex-wrap: wrap' in status_css, 'min-height: 36px' in status_css), (True, True))
bar_at = CSS.find('.filter-toolbar {')
bar_css = CSS[bar_at:CSS.index('}', bar_at)] if bar_at >= 0 else ''
check('the toolbar is one row that wraps', ('display: flex' in bar_css, 'flex-wrap: wrap' in bar_css), (True, True))
end_at = CSS.find('.filter-tool-buttons {')
end_css = CSS[end_at:CSS.index('}', end_at)] if end_at >= 0 else ''
check('its buttons claim the slack, pushed to the row\'s end - the group, past the shared button rule\'s margin',
      'margin-left: auto' in end_css)
check('nor a rule for the old row\'s end left behind', '.mm-row-end' in CSS + UI, False)
# Shown while a sync runs: its display left to .mm-btn, as Sync's is.
# 'inline-block' was a box of its own beside it.
check('Cancel is shown with the buttons\' own display', "cancelBtn.style.display = syncing ? '' : 'none'" in JS)

# The height used to come from a descendant selector on this row, which meant
# nesting a button one level deeper silently changed its size. It now comes
# from the shared button rule, so it reaches every button wherever it sits.
base = CSS[CSS.index('.mm-btn,' + chr(10) + '.cb-btn,'):]
base = base[:base.index('}')]
check('the shared button rule sets the height', 'height: var(--mm-btn-height)' in base)
check('and pins the margin Gradio would otherwise add',
      'margin: 0 !important' in base)
# Gradio's preflight resets every button's background at (0,1,1), which beats
# any single class. The colour is declared once with !important and the
# variants move the variable, so a variant never has to out-specify it.
check('the background is declared once, past the preflight reset',
      'background: var(--mm-btn-bg) !important' in base)
for variant in ('primary', 'danger'):
    variant_css = CSS[CSS.index('.mm-btn.%s,' % variant):]
    variant_css = variant_css[:variant_css.index('}')]
    check('the %s variant sets the variable, not the background' % variant,
          '--mm-btn-bg:' in variant_css and 'background:' not in variant_css)
check('so the row does not have to size buttons itself',
      '.filter-buttons-row .mm-btn' in CSS, False)
# The browser used to wrap its actions in .filter-buttons-group; they now sit
# on .filter-buttons-row, the same row the Model Manager uses, so that class
# is gone rather than kept as a second way to lay out the same buttons.
check('the browser has no group of its own', '.filter-buttons-group' in CSS, False)

# --- JS still addresses everything by id, not by nesting --------------------
check('JS never walks up from a sync button', 'mm_sync_btn").parentNode' in JS, False)
for control in CONTROLS:
    if control == 'mm_save_search_btn':
        continue  # bound via its own lookup elsewhere
    check('JS still references %s' % control, control in JS)
check('no handler still reaches for the removed buttons',
      'mm_sync_meta_btn' in JS or 'mm_sync_meta_images_btn' in JS, False)

# --- the dialog the button now opens ----------------------------------------
dialog = block(UI, '<dialog id="mm_sync_dialog"')
# The browser's own dialog, opened modal through the dialog container (#292):
# closed until then, and a modal to assistive tech by being one.
check('the dialog starts closed: a <dialog> without open', '<dialog id="mm_sync_dialog" class="mm-window"' in dialog
      and ' open' not in dialog.split('>', 1)[0])
check('and is labelled by its heading', 'aria-labelledby="mm_sync_dialog_title"' in dialog
      and 'id="mm_sync_dialog_title"' in dialog)

# scope: four mutually exclusive choices, one group
scopes = re.findall(r'name="mm_sync_scope" value="(\w+)"', dialog)
check('466. the five scopes, Never synced first', scopes, ['new', 'all', 'results', 'stale', 'force'])
# Of the scopes alone: how many images come back is a choice of its own (#103).
check('466. Never synced is the one preselected',
      re.findall(r'name="mm_sync_scope" value="(\w+)" checked\s', dialog), ['new'])
# The markup draws the windows, the server counts them: the same ones.
from model_manager.sync_estimates import SYNC_WINDOWS                # noqa: E402
check('466. the staleness windows are the server\'s, 7 days picked',
      (re.findall(r'name="mm_sync_stale_days" value="(\d+)"(?: checked)?><span><span>([^<]+)<', dialog),
       re.findall(r'name="mm_sync_stale_days" value="(\d+)" checked>', dialog)),
      ([(str(days), label) for label, days in SYNC_WINDOWS], ['7']))
check('466. force sync offers its three sets, the unidentified picked',
      (re.findall(r'name="mm_sync_force_mode" value="(\w+)"', dialog),
       re.findall(r'name="mm_sync_force_mode" value="(\w+)" checked>', dialog)),
      (['all', 'identified', 'unidentified'], ['unidentified']))
check('466. each choice says what it takes, and what Start does',
      [len(re.findall(r'data-%s="[^"]+"' % name, dialog)) for name in ('hint', 'start')], [5, 5])

# depth: metadata is compulsory, the rest are choices
check('metadata cannot be turned off', '<input type="checkbox" id="mm_sync_metadata" checked disabled>' in dialog)
# Include is only about what data to fetch now; which files is a scope.
check('the dialog offers mm_sync_images', 'id="mm_sync_images"' in dialog)
check('459. and no Image prompts: a sync with images brings them', 'mm_sync_prompts' in dialog, False)
for gone in ('mm_sync_rehash', 'mm_sync_force_row'):
    check('%s is no longer a depth option' % gone, gone in dialog, False)
include = block(dialog, '<div class="mm-dialog-section">')
check('the Include section is two lines: metadata and images',
      include.count('type="checkbox"'), 2)
# What the walk every sync starts with does besides, whichever choice is picked:
# not in the picked one's side, but under both panes and over the buttons.
pane = block(dialog, '<div class="mm-sync-pane">')
every = block(dialog, '<div class="mm-sync-every">') if '<div class="mm-sync-every">' in dialog else ''
check('466. what holds for every choice is under both panes and over the buttons, in none of their sides',
      ['mm-sync-every' in block(dialog, '<div class="mm-settings-panes">'),
       0 <= dialog.find('class="mm-sync-pane"') < dialog.find('class="mm-sync-every"') < dialog.find('class="mm-settings-foot"')],
      [False, True])
check('466.     More options, then the notice that the images may be others; what First 100 deletes is in the picked one\'s side',
      [0 <= every.find('id="mm_sync_more"') < every.find('id="mm_sync_images_note"'), 'id="mm_sync_images_notice"' in pane], [True, True])
files = every.partition('<details class="mm-sync-more" id="mm_sync_more">')[2].partition('id="mm_sync_images_note"')[0]
check('466. More options, folded, has the three boxes about files',
      ['id="%s"' % name in files for name in ('mm_sync_reread', 'mm_sync_move', 'mm_sync_forget')], [True, True, True])
check('above the estimate', dialog.index('id="mm_sync_move"') < dialog.index('id="mm_sync_estimate"'))
check('and the move box starts disabled, until the list has come', 'id="mm_sync_move" disabled' in files)

# Its styles (#466, #243). Gradio's select rules weigh a class and an element
# (.gradio-container-4-40-0 select): a rule of one class lost to them.
STYLE = re.sub(r'/\*.*?\*/', '', io.open(os.path.join(ROOT, 'style.css'), encoding='utf-8').read(), flags=re.S)
def bodies(selector):
    return [body for sel, body in re.findall(r'([^{}]+)\{([^{}]*)\}', STYLE) if selector in [s.strip() for s in sel.split(',')]]
check('243. a dialog\'s list is sized by a rule heavier than Gradio\'s',
      [('font-size: 12px' in body, 'height: 26px' in body) for body in bodies('.mm-dialog .mm-dialog-option select.mm-dialog-select')],
      [(True, True)])
check('466. of the periods and the sets, only those of the picked choice show: hidden wins over their grid',
      ['display: none' in body for body in bodies('.mm-sync-picks[hidden]')], [True])
check('466. the radios are not seen, so their words show the focus',
      [['outline: 2px solid' in body for body in bodies('%s > input:focus-visible + span' % name)] for name in ('.mm-sync-scope', '.mm-sync-pick')],
      [[True], [True]])
check('466. in a short window the right side scrolls, and what the sync costs and Start stay in sight',
      (['max-height: 100%' in body for body in bodies('.mm-dialog.mm-sync-dialog')],
       ['overflow-y: auto' in body and 'min-height: 0' in body for body in bodies('.mm-sync-pane')],
       [all(rule in body for rule in ('flex: none', 'max-height: 45vh', 'overflow-y: auto')) for body in bodies('.mm-sync-every')],
       dialog.index('class="mm-settings-foot"') < dialog.index('id="mm_sync_estimate"')), ([True], [True], [True], True))
check('466. the right side is as tall for every choice, and only in a narrow window as tall as what it holds',
      [re.findall(r'min-height: [^;]+', body) for body in bodies('.mm-sync-pane > div')], [['min-height: 332px'], ['min-height: 0']])
check('466. the notice\'s room is kept where it does not apply: the dialog keeps its height',
      bodies('.mm-sync-every > .mm-dialog-notice.mm-sync-no-note'), ['\n    visibility: hidden;\n'])

check('there is somewhere to put the estimate', 'id="mm_sync_estimate"' in dialog)
check('and a Start and a Cancel',
      'id="mm_sync_dialog_start"' in dialog and 'id="mm_sync_dialog_cancel"' in dialog)

# every id the dialog defines is one the script actually drives
dialog_ids = set(re.findall(r'id="(mm_[\w]+)"', dialog))
unused = sorted(i for i in dialog_ids if i not in JS and i != 'mm_sync_dialog_title')
check('no dialog control is left unwired', unused, [])

# --- the missing-key banner -------------------------------------------------
banner = block(UI, '<div id="mm_api_key_warning"')
check('the banner starts hidden', 'style="display: none;"' in banner)
OPENS_KEY = 'data-action="settings.open" data-focus="model_manager_civitai_api_key"'
check('it opens the settings window at the key, not the WebUI\'s Settings page (#320)',
      [OPENS_KEY in banner, 'Civitai account' in banner, 'Settings &rarr;' in banner], [True, True, False])
check('and says why it matters', 'No Civitai API key' in banner)
check('it sits above the filters',
      UI.index('mm_api_key_warning') < UI.index('model-manager-filters'))
check('the script decides when to show it',
      "showApiKeyBanner('mm_api_key_warning')" in JS)
check('CSS styles it', '.mm-banner {' in CSS)

# The buttons read left to right up to the action they exist for: Sync,
# Save Search, then Load Models last. The scroll restore button is built by
# script and lands immediately before Load Models, so that one stays rightmost
# whether or not the button is there.
ROW = buttons
check('the sync comes first', 0 <= ROW.find('mm_sync_btn') < ROW.find('mm_save_search_btn'))
check('and Load Models is the last thing on the row',
      0 <= ROW.find('mm_save_search_btn') < ROW.find('mm_load_btn'))
check('the restore button goes into the toolbar\'s button group, found within the tab',
      "row: '#model_manager_app .filter-tool-buttons', before: 'mm_load_btn'" in JS)
# The button is the shared module's since #250: the tab names what it goes
# before; previous_position_test.mjs places it so on a page.
PLACE = io.open(os.path.join(ROOT, 'javascript/shared/previous_position.mjs'), encoding='utf-8').read()
check('the restore button is placed against Load Models, not at the start',
      "before: 'mm_load_btn'" in JS
      and "buttonsRow.insertBefore(btn, (before && document.getElementById(before)) || null)" in PLACE)
check('and never at firstChild', 'buttonsRow.firstChild' in JS + PLACE, False)

# --- Basic and advanced filters ---------------------------------------------
BASIC = UI[UI.index('<div class="model-manager-filters">'):UI.index('<details class="mm-advanced"')]
ADVANCED = UI[UI.index('<details class="mm-advanced"'):UI.index('</details>')]

for control in ('mm_type', 'mm_base_model', 'mm_nsfw_dropdown',
                'mm_preview_show_nsfw', 'mm_sort_by', 'mm_sort_order', 'mm_search'):
    check('%s stays in reach without expanding anything' % control, control in BASIC)

for control in ('mm_civitai', 'mm_checkpoint_type', 'mm_is_bookmarked', 'mm_min_versions',
                'mm_commercial_dropdown', 'mm_allow_derivatives',
                'mm_allow_different_license'):
    check('%s is behind Advanced' % control, control in ADVANCED)

# Base Model is on the visible row in both tabs, right after Type, and
# Checkpoint Type behind Advanced, where Base Model was (#494).
CB_UI = io.open(os.path.join(ROOT, 'model_manager/ui/tab_civitai_browser.py'),
                encoding='utf-8').read()
CB_BASIC = CB_UI[CB_UI.index('<div class="cb-filters">'):CB_UI.index('<details class="mm-advanced"')]
CB_ADVANCED = CB_UI[CB_UI.index('<details class="mm-advanced"'):CB_UI.index('</details>')]
check('cb_base_model stays in reach without expanding anything', 'id="cb_base_model"' in CB_BASIC)
check('cb_checkpoint_type is behind Advanced', 'id="cb_checkpoint_type"' in CB_ADVANCED)


def ids_in_order(markup, *ids):
    """Each id's place in the markup, -1 where it is missing: True when all are there, in this order."""
    places = [markup.find('id="%s"' % i) for i in ids]
    return min(places) >= 0 and places == sorted(places)


# Each moved group's place in its row, by its neighbours on either side: a
# group's opening comes before its control's id, so between two neighbours'
# ids lie the moved group's opening and the second neighbour's.
# Each a menu held in a .filter-pick since #497: between Type's and NSFW's
# ids lie Base model's holder and NSFW's own.
check('the Model Manager: Base Model between Type and NSFW Levels',
      ids_in_order(BASIC, 'mm_type_dropdown', 'mm_base_model', 'mm_nsfw_dropdown')
      and BASIC.count('filter-pick"', BASIC.index('id="mm_type_dropdown"'),
                      BASIC.index('id="mm_nsfw_dropdown"')) == 2)
# Advanced filters' menus are held each in a .filter-pick since #497.
check('Checkpoint Type between Has Civitai Data and Bookmarked',
      ids_in_order(ADVANCED, 'mm_civitai', 'mm_checkpoint_type', 'mm_is_bookmarked')
      and ADVANCED.count('class="filter-pick', ADVANCED.index('id="mm_civitai"'),
                         ADVANCED.index('id="mm_is_bookmarked"')) == 2)
check('the Civitai Browser: Checkpoint Type first under Advanced, before File Size',
      ids_in_order(CB_ADVANCED, 'cb_checkpoint_type', 'cb_min_size')
      and CB_ADVANCED.count('class="filter-pick', 0, CB_ADVANCED.find('id="cb_checkpoint_type"')) == 1)

# One row of controls, the search box first, taking the room the rest leave
# (#497): no caption on a line of its own, no row of buttons under it.
check('the visible controls share a single row', (BASIC.count('<div class="filter-toolbar">'),
      'filter-row' in BASIC, 'filter-buttons-row' in UI), (1, False, False))
check('and the search box starts it', 0 <= BASIC.find('<div class="filter-search">') < BASIC.find('id="mm_search"')
      < BASIC.find('id="mm_type_dropdown"'))
check('with no width of its own to beat the rule', ('style="flex: 1;"' in BASIC, 'class="filter-group' in BASIC),
      (False, False))
search_at = CSS.find('.filter-search {')
search_css = CSS[search_at:CSS.index('}', search_at)] if search_at >= 0 else ''
check('the search box takes the room the rest leave, 200 px at least',
      ('flex: 1 1 200px' in search_css, 'min-width: 200px' in search_css), (True, True))

# Controls of three different element types sit side by side in that row, so
# the height is stated once rather than derived from padding - which is how
# the two multi-selects ended up taller than the selects beside them.
# Since #497 the multi-selects are menu buttons, whose rule states the same
# height, and the checkboxes among the buttons have one of their own.
control_at = CSS.find('.filter-search input[type="text"],')
control_css = CSS[control_at:CSS.index('}', control_at)] if control_at >= 0 else ''
check('the shared control rule covers the toolbar\'s search box', '.filter-search input[type="text"]' in control_css)
check('it states a height', 'height: 36px' in control_css)
check('and measures it from the border', 'box-sizing: border-box' in control_css)
def css_rule(selector):
    at = CSS.find(selector + ' {')
    return CSS[at:CSS.index('}', at)] if at >= 0 else ''
check('the menu buttons, the multi-selects\' boxes in both tabs among them (#341), state the same height',
      ('height: 36px' in css_rule('.filter-menu-button'),
       'filter-menu-button mm-multiselect-display' in UI,
       'filter-menu-button cb-multiselect-display' in io.open(os.path.join(ROOT, 'model_manager/ui/tab_civitai_browser.py'),
                                                              encoding='utf-8').read()), (True, True, True))
check('and the checkbox labels among the buttons', 'height: 36px' in css_rule('.filter-tool-buttons .mm-checkbox-label'))
MULTISELECT = chr(10) + '.mm-multiselect-display,' + chr(10) + '.cb-multiselect-display {'
check('the multi-select no longer sets its own box',
      'padding' in CSS[CSS.index(MULTISELECT):CSS.index('}', CSS.index(MULTISELECT))], False)

# The checkbox asks the opposite of what the API takes: it offers to SHOW
# NSFW in the preview, while preview_least_nsfw asks for the least NSFW image
# to be used. The conversion lives in two named functions so it cannot be
# applied at some call sites and not others.
check('the control is named for what it offers', 'id="mm_preview_show_nsfw"' in UI)
check('and says so', 'Show NSFW Images In Model Preview' in UI)
check('the old wording is gone', 'Hide NSFW' in UI, False)
check('nothing reads the checkbox directly', "getElementById('mm_preview_show_nsfw').checked" in JS, False)
check('the value sent is the inverse of the box',
      'return checkbox ? !checkbox.checked : null;' in JS)
# Both are called from four other functions, so they have to be declared at
# module scope. Nested inside one of their callers they parse fine and throw
# ReferenceError everywhere else, which is how they were first written.
for helper in ('previewLeastNsfwFromCheckbox', 'setPreviewCheckboxFrom'):
    check('%s is declared at module scope' % helper,
          (chr(10) + 'function %s(' % helper) in JS)
check('and the box is set as the inverse of the value',
      'if (checkbox) checkbox.checked = !previewLeastNsfw;' in JS)

# The two checkboxes are in one Options list (#497), and Sort By and its
# order are one menu, a section each, over their dropdowns, kept hidden.
options = found(UI, '<div class="mm-multiselect-panel" id="mm_options_panel">')
check('the preview toggle and the SFW box are in the Options list, the preview first',
      ('id="mm_preview_show_nsfw"' in options, 'id="mm_sfw_only"' in options,
       0 <= options.find('mm_preview_show_nsfw') < options.find('mm_sfw_only')), (True, True, True))
check('and Sort By and Order are hidden under one Sort menu',
      ('id="mm_sort_btn"' in BASIC, '<select id="mm_sort_by" hidden>' in BASIC, '<select id="mm_sort_order" hidden>' in BASIC,
       "{ id: 'mm_sort_by', head: 'Sort by' }, { id: 'mm_sort_order', head: 'Order' }" in JS), (True, True, True, True))
check('no rule left for the old groups and their kinds',
      [n for n in ('.filter-group', '.filter-row', '.filter-checkboxes', '.filter-range') if n in CSS], [])

# A <details> with no `open`: collapsed, with nothing for JavaScript to keep
# in step. Adding `open` here would quietly undo the point of the split.
check('advanced starts collapsed', '<details class="mm-advanced" id="mm_advanced">' in UI)
check('really collapsed', 'mm-advanced" id="mm_advanced" open' in UI, False)
check('it is a disclosure, not a scripted panel', 'mm_advanced' in JS, False)
check('it sits below the toolbar, the buttons included',
      UI.index('mm_search') < UI.index('id="mm_load_btn"') < UI.index('<details class="mm-advanced"'))
check('CSS styles the summary', '.mm-advanced-summary {' in CSS)

# The Civitai Browser used to carry a parallel copy of the whole filter bar -
# the row, the group, the label, the bordered box, the control box - scoped to
# .cb-filters, at the same specificity as the shared rules and later in the
# file, so every one of them won. That is why unifying a piece at a time kept
# leaving the two tabs looking different. There is now one implementation, and
# .cb-filters styles nothing but the panel it all sits in.
for restated in ('.cb-filters .filter-row', '.cb-filters .filter-group',
                 '.cb-filters .filter-group-bordered',
                 '.cb-filters .filter-group-half'):
    check('the browser does not restate %s' % restated, restated in CSS, False)
check('the panel is the only thing .cb-filters is for',
      CSS.count('.cb-filters'), 1)
check('and it shares even that with the other tab',
      '.model-manager-filters,' + chr(10) + '.cb-filters {' in CSS)
tag_input_css = CSS[CSS.index('.cb-tag-container input {'):]
tag_input_css = tag_input_css[:tag_input_css.index('}')]
check('nor does the tag box', 'padding' in tag_input_css, False)
# Its wrapper is a plain block, so without this the input stays inline-block
# and carries four pixels of descender space that the search box does not.
check('and the tag box is blockified by hand',
      'display: block' in tag_input_css)

# The browser's toolbar (#497), as the Model Manager's: Search, the filters,
# Sort, then the buttons - the lucky set, Select alone, Save Search, Search -
# then the status line, Select's bar at its end, then Advanced filters.
CB_UI_EARLY = io.open(os.path.join(ROOT, 'model_manager/ui/tab_civitai_browser.py'),
                      encoding='utf-8').read()
cb_row = found(CB_UI_EARLY, '<div class="filter-toolbar">')
CB_ORDER = ('cb_search', 'cb_type_dropdown', 'cb_base_model', 'cb_options_dropdown', 'cb_sort_menu_btn',
            'cb_lucky_set', 'cb_select_label', 'cb_reset_btn', 'cb_save_search_btn', 'cb_search_btn')
cb_places = [cb_row.find('id="%s"' % i) for i in CB_ORDER]
check('the browser: one toolbar, Search, Type, Base model, Options, Sort, the lucky set, Select, Reset filters, Save Search, Search',
      (CB_UI_EARLY.count('<div class="filter-toolbar">'), min(cb_places) >= 0, cb_places == sorted(cb_places)),
      (1, True, True))
cb_buttons = cb_row[cb_row.find('filter-tool-buttons'):] if 'filter-tool-buttons' in cb_row else ''
check('the buttons a group of their own at its end',
      [all('id="%s"' % i in cb_buttons for i in CB_ORDER[5:]), any('id="%s"' % i in cb_buttons for i in CB_ORDER[:5])],
      [True, False])
lucky_at = CB_UI_EARLY.find('id="cb_lucky_set"')
lucky_end = CB_UI_EARLY.find('id="cb_select_label"')
check('Start over in the lucky set; Select alone, in no set; Save Search an icon',
      (0 <= lucky_at < CB_UI_EARLY.find('id="cb_start_over_btn"') < lucky_end, 'cb_select_set' in CB_UI_EARLY,
       'id="cb_save_search_btn" class="mm-btn secondary filter-icon-btn"' in cb_row), (True, False, True))
cb_status = found(CB_UI_EARLY, '<div class="filter-status-row">')
check('the status line a row of its own after the toolbar, Select\'s bar at its end, Advanced filters after it',
      ('id="cb_status"' in cb_status, 0 <= cb_status.find('id="cb_status"') < cb_status.find('id="cb_select_bar"'),
       0 <= CB_UI_EARLY.find('id="cb_search_btn"') < CB_UI_EARLY.find('<div class="filter-status-row">')
       < CB_UI_EARLY.find('<details class="mm-advanced"')), (True, True, True))
cb_options = found(CB_UI_EARLY, '<div class="cb-multiselect-panel" id="cb_options_panel">')
check('the options in one list, a section each: Include NSFW models, the three checked here, the paid switch',
      [cb_options.find('id="%s"' % i) >= 0 for i in ('cb_nsfw', 'cb_sfw_only', 'cb_require_prompt', 'cb_hide_owned',
                                                     'cb_paid_switch')]
      + [cb_options.count('class="filter-pick-head"')], [True] * 5 + [2])
check('the boxes checked here in order, Hide on-site-only models after Hide models in my library, the paid switch last (#228)',
      ids_in_order(cb_options, 'cb_sfw_only', 'cb_require_prompt', 'cb_hide_owned', 'cb_hide_on_site', 'cb_paid_switch'))
# Both tabs caption the trained/merged filter the same way; the browser's
# used to say just "Checkpoint", which reads like the Type filter beside it.
# Searched, not indexed: a filter missing from where it is looked for
# fails this check rather than raising and hiding every other FAIL line.
# Each is a menu button since #497, its name inside it.
caption = re.search(r'id="cb_checkpoint_type_btn"[^>]*>\s*<span class="gen-group-text"><span class="filter-menu-name">([^<]*)</span>',
                    CB_UI_EARLY)
check('the Civitai Browser names its checkpoint filter "Checkpoint Type" on its menu button',
      caption and caption.group(1), 'Checkpoint Type')
caption = re.search(r'id="mm_checkpoint_type_btn"[^>]*>\s*<span class="gen-group-text"><span class="filter-menu-name">([^<]*)</span>',
                    ADVANCED)
check('the Model Manager names its checkpoint filter "Checkpoint Type" on its menu button',
      caption and caption.group(1), 'Checkpoint Type')
check('the browser\'s Sort and Period under one Sort menu, over their dropdowns, hidden',
      ('<select id="cb_sort" hidden>' in cb_row, '<select id="cb_period" hidden>' in cb_row,
       "sections: [{ id: 'cb_sort', head: 'Sort' }, { id: 'cb_period', head: 'Period' }]" in io.open(
           os.path.join(ROOT, 'javascript/tabs/civitai_browser.mjs'), encoding='utf-8').read()), (True, True, True))
check('and the modifier is not named after one tab',
      'mm-filter-wide' in CSS or 'mm-filter-compact' in CSS, False)

# Each tab can hand a model to the other. The Civitai Browser end existed;
# this is the return trip. tests/js/bridge_test.mjs drives the lookup itself -
# these only check the two halves are wired to each other's names.
check('the details table offers the jump, as its first row',
      'data-action="modelManager.showInCivitaiBrowser"' in JS and '${modelId ? showInCivitaiRow() : \'\'}' in JS)
check('it asks the browser through the loading module (#184), which finds its tab by the id it is registered under',
      "open('civitaiBrowser', 'showModel', query)" in JS
      and "'tab_civitai_browser_tab'" in io.open(os.path.join(ROOT, 'javascript/shared/tabs.mjs'), encoding='utf-8').read())
check('and the browser registers exactly that',
      '"civitai_browser_tab"' in io.open(
          os.path.join(ROOT, 'scripts/model_manager_ui.py'), encoding='utf-8').read())
# Both header actions are the shared small button, so they are the same size
# as each other. Sync used to be a pill of its own - 0.75em text and a height
# that came from its padding - beside a 28px button, which is what put them
# out of line.
for action in ('modelManager.syncModel', 'modelManager.showInCivitaiBrowser'):
    call = JS[JS.index(action) - 200:JS.index(action)]
    check('%s is on a shared button' % action, 'mm-btn' in call and 'mm-btn-small' in call)
check('neither carries a tab-specific class', 'cb-header-action' in JS, False)
check('and the header rule names the shared one',
      '.detail-header .header-action {' in CSS)

check('it sends the same syntax this tab takes, naming the version shown',
      '`model:${modelId} version:${versionId}`' in JS)

CB_JS_EARLY = io.open(os.path.join(ROOT, 'javascript/tabs/civitai_browser.mjs'),
                      encoding='utf-8').read()
check('the browser answers to that name: an entry the loading module opens', "export const entries = { showModel };" in CB_JS_EARLY)
check('and still offers the trip the other way',
      "provide('civitaiBrowser.showInModelManager'" in CB_JS_EARLY)

# Both tabs carry it, from one implementation rather than two copies.
CB_UI = io.open(os.path.join(ROOT, 'model_manager/ui/tab_civitai_browser.py'), encoding='utf-8').read()
CB_JS = io.open(os.path.join(ROOT, 'javascript/tabs/civitai_browser.mjs'), encoding='utf-8').read()
UI_OPTIONS = io.open(os.path.join(ROOT, 'javascript/shared/ui_options.mjs'), encoding='utf-8').read()

cb_banner = block(CB_UI, '<div id="cb_api_key_warning"')
check('the browser has the banner too', 'style="display: none;"' in cb_banner)
check('opening the window at the same setting',
      [OPENS_KEY in cb_banner, 'Settings &rarr;' in cb_banner], [True, False])
check('and it shares the styling', 'class="mm-banner"' in cb_banner)
check('the browser script shows it',
      "showApiKeyBanner('cb_api_key_warning')" in CB_JS)

check('the waiting is written once', 'export function showApiKeyBanner' in UI_OPTIONS)
for script in (JS, CB_JS):
    check('neither tab keeps its own copy',
          'function showApiKeyBanner' in script.replace('export function', ''), False)
check('and the answer is fetched once for both', UI_OPTIONS.count('/model-manager/ui-options'), 1)
# And nowhere else: Send asked for it again, for the samplers alone (#91).
PAGE = {name: io.open(path, encoding='utf-8').read()
        for name, path in ((n, os.path.join(d, n)) for d in (os.path.join(ROOT, 'javascript'),
                                                             os.path.join(ROOT, 'javascript', 'shared'))
                           for n in os.listdir(d) if n.endswith('.mjs'))}
check('the page asks for ui-options in one place', sorted(n for n, s in PAGE.items() if '/model-manager/ui-options' in s),
      ['ui_options.mjs'])

# --- the dialog's own styling exists ----------------------------------------
for rule in ('.mm-layer::backdrop', '.mm-dialog ', '.mm-dialog-option',
             '.mm-dialog-estimate', '.mm-dialog-actions', '.mm-dialog-muted'):
    check('CSS defines %s' % rule.strip(), rule.strip() + ' {' in CSS or rule + '{' in CSS)
# The dialog has to follow the WebUI's theme, including the parts of it the
# browser draws itself.
dialog_css = CSS[CSS.index('.mm-dialog {'):]
dialog_css = dialog_css[:dialog_css.index('}')]
check('the dialog sets its own text colour', 'color: var(--body-text-color' in dialog_css)

select_css = CSS[CSS.index('.mm-dialog-select {'):]
select_css = select_css[:select_css.index('}')]
check('the select sets a real colour, not inherit',
      'color: var(--body-text-color' in select_css and 'color: inherit' not in select_css)
check('the browser does not paint the closed control',
      'appearance: none' in select_css and '-webkit-appearance: none' in select_css)
check('so the arrow is drawn by us', 'data:image/svg+xml' in select_css)
check('the option list is told to be dark under .dark',
      '.dark .mm-dialog-select {' in CSS
      and 'color-scheme: dark' in CSS[CSS.index('.dark .mm-dialog-select {'):
                                      CSS.index('}', CSS.index('.dark .mm-dialog-select {'))])
# Chrome paints the open list with the select's background-color, which is a
# translucent tint - so the options need an opaque colour of their own, and it
# must not be the white variable.
check('the options carry an opaque background', '.mm-dialog-select option {' in CSS)
option_css = CSS[CSS.index('.mm-dialog-select option {'):]
option_css = option_css[:option_css.index('}')]
check('and it is not the white variable', 'input-background-fill' in option_css, False)
check('it is the one the dialog itself uses',
      'var(--background-fill-primary' in option_css)

# This theme leaves --input-background-fill white even under .dark, so the
# dialog's panels must not be coloured from it.
dialog_block = CSS[CSS.index('   Sync dialog'):]
live = [l for l in dialog_block.splitlines()
        if not l.strip().startswith(('/*', '*', '--')) and '*/' not in l]
live = '\n'.join(live)
check('no dialog panel takes its colour from the white variable',
      'input-background-fill' in live, False)
for rule in ('.dark .mm-dialog-option:hover', '.dark .mm-dialog-select',
             '.dark .mm-dialog-estimate'):
    check('%s has a dark tint' % rule, rule + ' {' in dialog_block)
check('the select keeps its chevron under .dark',
      'background-color:' in dialog_block[dialog_block.index('.dark .mm-dialog-select {'):
                                          dialog_block.index('}', dialog_block.index('.dark .mm-dialog-select {'))])

# Which dialog is on top is the browser's now: the last opened, on its top
# layer (#292). No dialog sets a stacking number of its own.
check('no dialog stacks by number', re.search(r'\.mm-(?:layer|window|question)[^{]*\{[^}]*z-index', CSS), None)

# The Civitai Browser's lucky set (#281): the checkbox with Start over,
# marked while it is ticked - an outline outside it since #497, adding no
# height. A set sits among the toolbar's buttons - not a row of its own,
# which .filter-buttons-group was - and the script still finds each control
# by its id, never by walking the row.
set_at = CSS.find('.filter-buttons-set {')
check('the set is one shared rule, not a cb- copy',
      (set_at >= 0, '.cb-filter-buttons-set' in CSS, '.filter-buttons-group' in CSS), (True, False, False))
boxed_at = CSS.find('.filter-buttons-set:has(input[type="checkbox"]:checked) {')
boxed_css = CSS[boxed_at:CSS.index('}', boxed_at)] if boxed_at >= 0 else ''
check('marked only while its checkbox is ticked, an outline in the theme\'s border colour, with no border or padding',
      ('outline: 1px solid var(--border-color-primary' in boxed_css, 'border:' in boxed_css, 'padding' in boxed_css),
      (True, False, False))
CB_SCRIPT = io.open(os.path.join(ROOT, 'javascript/tabs/civitai_browser.mjs'), encoding='utf-8').read()
walks = [m.group(0) for m in re.finditer(
    r"(cb_lucky_label|cb_lucky|cb_start_over_btn|cb_select_label|cb_select|cb_select_bar)['\"]\)?\??\.(parentElement|parentNode|closest|previousElementSibling|nextElementSibling)", CB_SCRIPT)]
check('the script never walks the row from the sets\' controls', walks, [])

# A note at the top of each tab says where the checkboxes went (#497).
import json
NOTES = json.load(io.open(os.path.join(ROOT, 'model_manager/data/release_notes.json'), encoding='utf-8'))
for tab in ('model_manager', 'civitai_browser'):
    said = [n for n in NOTES if n.get('version') == '0.104.6' and tab in n.get('tabs', [])]
    check('497. %s: a note for everyone says the filters are one toolbar, the checkboxes in Options' % tab,
          [(n.get('audience'), 'toolbar' in n.get('title', ''), 'Options' in n.get('text', '')) for n in said],
          [('everyone', True, True)])

# The two notes that asked for a sync of every model, their button on Never
# synced now: one note asks in their place (#466).
new = [n for n in NOTES if n.get('version') == '0.106.2']
check('466. the new note takes the place of the two that asked for every model, and asks for it itself',
      [(n.get('replaces'), 'All models since 0.73.1' in n['text']) for n in new],
      [(['twin-files-0-73-1', 'on-site-only-sync'], True)])

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
