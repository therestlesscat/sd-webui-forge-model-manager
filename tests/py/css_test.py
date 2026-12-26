"""
One stylesheet, one definition per thing.

The two tabs were built separately, each with its own class prefix, so
equivalent components got two definitions. They then drifted: the Civitai
Browser carried a whole parallel filter bar that outranked the shared rules,
which is why fixing the shared ones changed nothing in that tab, twice.

This is the guard. It fails when a `cb-` and an `mm-` rule say the same thing,
so the next component that would have been copied has to be shared instead.
A tab-specific class is fine - the browser's downloads panel, the manager's
sync dialog - as long as only one tab has it.
"""
import io
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)

CSS = io.open(os.path.join(ROOT, 'style.css'), encoding='utf-8').read()

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# Comments hold example selectors; they are not rules.
BARE = re.sub(r'/\*.*?\*/', '', CSS, flags=re.S)
RULES = [(' '.join(m.group(1).split()),
          tuple(sorted(d.strip() for d in m.group(2).split(';') if d.strip())))
         for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', BARE)]

check('the stylesheet parses into rules', len(RULES) > 100, True)
check('and its braces balance', CSS.count('{'), CSS.count('}'))

# ------------------------------------------------- no rule written out twice
bodies = {}
for selector, body in RULES:
    if not body:
        continue
    bodies.setdefault(body, []).append(selector)

twins = []
for body, selectors in bodies.items():
    prefixed = [s for s in selectors if '.cb-' in s or '.mm-' in s]
    if len(prefixed) < 2:
        continue
    # The same declarations under a cb- selector and an mm- selector: one
    # component, written twice. Selectors that already name both are one rule.
    cb = [s for s in prefixed if '.cb-' in s and '.mm-' not in s]
    mm = [s for s in prefixed if '.mm-' in s and '.cb-' not in s]
    if cb and mm and len(body) > 2:
        twins.append((cb[0], mm[0], len(body)))

check('no component is defined once per tab',
      ['%s and %s share %d declarations' % t for t in twins], [])

# ---------------------------------------- and the shared pieces stay shared
def without_media(css):
    """Drop @media blocks: a responsive override is not a second definition."""
    out, i = [], 0
    while True:
        at = css.find('@media', i)
        if at == -1:
            out.append(css[i:])
            return ''.join(out)
        out.append(css[i:at])
        depth, j = 0, css.index('{', at)
        while True:
            if css[j] == '{':
                depth += 1
            elif css[j] == '}':
                depth -= 1
                if depth == 0:
                    break
            j += 1
        i = j + 1


TOP = [' '.join(m.group(1).split())
       for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', without_media(BARE))]

# The captioned rows the filter bars were built of are gone (#497): both tabs'
# filters are one toolbar and one row of Advanced filters, and no rule is
# left for the old rows, their groups and their boxes - nor for a tab's copy
# of them, which once outranked the shared rules: same specificity, later in
# the file.
OLD_ROWS = r'(?<![\w-])filter-row\b|\.filter-group|\.filter-checkboxes|\.filter-range|\.cb-checkbox-label'
check('497. no rule left for the old rows, their groups, their checkboxes or their ranges',
      [s for s, _ in RULES if re.search(OLD_ROWS, s)], [])

# ------------------------------------------------- the button box is one box
buttons = [s for s, _ in RULES if re.match(r'^\.(mm|cb|action)-btn[,{ ]', s + ' ')]
base = [s for s in buttons if '.mm-btn,' in s]
check('every button family shares one base rule', len(base), 1)
check('which names all of them',
      all(name in base[0] for name in ('.mm-btn', '.cb-btn', '.action-btn')), True)

# ------------------------------------------- controls are one height, stated
# The one rule that lists the toolbars' controls: the search box's other
# rules - its colours, its width - name it alone.
control = [body for selector, body in RULES
           if selector.startswith('.filter-search input[type="text"]') and '.gen-toolbar select' in selector]
check('the control box is defined once', len(control), 1)
# Found, not indexed: a rule missing fails these lines rather than raising.
control_body = control[0] if control else []
check('it states a height',
      any(d.startswith('height:') for d in control_body), True)
check('and measures it from the border', 'box-sizing: border-box' in control_body, True)

# ------------------------------------------------------ a modal's text (#139)
# The modals - an image's metadata, Resources, a queued task - are added to
# the page's body, outside Gradio's container, whose rules colour every
# element in it. The body's own colour is dark grey in both modes, so text a
# modal did not colour itself - the Resources dialog's note - was dark on the
# dark modal. A modal states its colour, as it states its background.
modal = [d for sel, d in RULES if sel == '.mm-modal']
check('the modal box is defined once', len(modal), 1)
check('it states its text colour from the theme, as its background',
      [any(x.startswith('background: var(--background-fill-primary') for x in modal[0]),
       any(re.match(r'color:\s*var\(--body-text-color', x) for x in modal[0])] if modal else None,
      [True, True])

# ------------------------------------------------------- a ticked radio (#5)
# Gradio's form reset draws a ticked checkbox or radio in its container as a
# white mark on no fill: in light mode both looked empty, and a radio, given
# no radius, square. Every tab that fills a ticked checkbox fills a ticked
# radio the same way, and rounds its radios.
def selectors_of(declaration):
    return {s.strip() for sel, d in RULES if declaration in d for s in sel.split(',')}
filled = selectors_of('background-color: var(--checkbox-background-color-selected, #2563eb)')
roots = sorted(s.split()[0] for s in filled if s.endswith('[type="checkbox"]:checked'))
check('the tabs fill a ticked checkbox', len(roots) >= 5, True)
check('and fill a ticked radio the same way',
      [r for r in roots if f'{r} [type="radio"]:checked' not in filled], [])
check('and round their radios',
      [r for r in roots if f'{r} [type="radio"]' not in selectors_of('border-radius: 50%')], [])
# The boxes beside Forge's Checkpoint box (#489) are filled by the same rule:
# they sit in Gradio's container, outside every tab's root.
check('and the top bar\'s checkpoint pick boxes are filled by it too', '#mm_pick_boxes' in roots, True)

# ------------------------------------------------- a rating chip's margin (#251)
# Gradio gives a button in a tab a bottom margin, at (0,2,1), and takes it back
# from a last child: every chip but XXX stood 4px short of the row. The chip
# says its own margin, at a weight above Gradio's - measured in headless Edge.
chip = [body for sel, body in RULES if sel == '.mm-rate > button.mm-rate-chip[type="button"]']
check('a rating chip says its own margin, above Gradio\'s', [('margin: 0',) in [body] for body in chip], [True])

# ------------------------------------------- the selected card against Owned (#461)
# An Owned card's border is the accent (--primary-500), and so was the selected
# card's: an Owned card that was selected looked like any other. The selected
# card takes the theme's secondary colour, border and ring, in every tab, and
# outweighs both Owned rules - the grid's and the settings window's preview's.
SELECTED = {'.model-card.selected', '#civitai_browser_app .model-card.owned.selected',
            '.mm-settings-card-row .model-card.owned.selected'}
parts = lambda sel: {s.strip() for s in sel.split(',')}
check('one rule draws the selected card, Owned or not, in the grid and the preview',
      len([sel for sel, body in RULES if SELECTED <= parts(sel)]), 1)
# Read from the Owned rules themselves, so one made heavier - a tighter
# selector, an !important - is met by the selected rule too.
owned = [(p, b) for sel, body in RULES for p in parts(sel) if p.endswith('.model-card.owned')
         for b in [dict(d.split(':', 1) for d in body)] if 'border-color' in b]
check('an Owned card has a border rule', len(owned) > 0, True)
check('the selected rule names each Owned rule\'s card, selected',
      [p for p, b in owned if not any(SELECTED <= parts(sel) and p + '.selected' in parts(sel) for sel, body in RULES)], [])
check('and no Owned border says !important', [p for p, b in owned if '!important' in b['border-color']], [])
selected = [dict(d.split(':', 1) for d in body) for sel, body in RULES if '.model-card.selected' in parts(sel)]
check('the selected card has one rule', len(selected), 1)
for rule in selected:
    border = rule.get('border-color', '')
    check('its border is the secondary colour, not the Owned cards\' accent',
          ('--secondary-500' in border, '--primary-500' in border), (True, False))
    check('and so is its ring', '--secondary-500' in rule.get('box-shadow', ''), True)
# The settings window's preview row cuts what passes its edges; the ring, 2px
# outside the card, is let through.
row = [dict(d.split(':', 1) for d in body) for sel, body in RULES if '.mm-settings-card-row' in parts(sel)
       and 'overflow' in dict(d.split(':', 1) for d in body)]
check('the preview row lets a selected card\'s ring show',
      [(r['overflow'].strip(), r.get('overflow-clip-margin', '').strip()) for r in row], [('clip', '2px')])

# ------------------------------------------------- the progress popup (#458)
# Its dialog took `width: auto`, which stretches a modal <dialog> to the layer's
# cap, and its box, `width: 100%` from .mm-dialog with its padding outside it,
# ran past the window's right edge. It is as wide as its line, 40 px beside
# it, the padding inside the box's width.
def rule_of(selector):
    return [dict((k.strip(), v.strip()) for k, v in (d.split(':', 1) for d in body))
            for sel, body in RULES if selector in [s.strip() for s in sel.split(',')]]
check('the progress popup is as wide as its content',
      [r.get('width') for r in rule_of('.mm-progress')], ['fit-content'])
check('    its box 40 px beside the line, the padding inside its width',
      [(r.get('padding'), r.get('box-sizing')) for r in rule_of('.mm-progress .mm-question-box')],
      [('24px 40px', 'border-box')])

# ------------------------------------------------- a video's mark (#438)
# A video's mark on a Civitai Images tile: the model card's play button's
# circle, drawn by one rule for both. A mark, no button: the pointer and the
# tooltip go through it to the picture, which no page suite can see; and the
# card's button, which must take a press, keeps its own.
def selectors(sel):
    return [s.strip() for s in sel.split(',')]
check('438. one rule draws the card\'s play button and a video\'s mark',
      [sorted(selectors(sel)) for sel, body in RULES if '.mm-card-play' in selectors(sel)],
      [['.gen-video-mark', '.mm-card-play']])
check('    and no other rule restates the circle',
      len([body for sel, body in RULES if 'gen-video-mark' in sel
           and any(d.startswith(('background', 'border-radius')) for d in body)]), 1)
check('    the pointer goes through the mark',
      [r.get('pointer-events') for r in rule_of('.gen-video-mark') if 'pointer-events' in r], ['none'])
check('    and not through the card\'s play button, a button that plays the video (#220)',
      [r for r in rule_of('.mm-card-play') if 'pointer-events' in r], [])
check('    on a tile it sits at the bottom-left, the label holding the bottom-right',
      [(r.get('left'), r.get('right')) for r in rule_of('.gen-video-mark') if 'left' in r],
      [('6px', 'auto')])
check('    in a group\'s preview, smaller, at each cell\'s bottom-right, the count holding the bottom-left',
      [(r.get('left'), r.get('right'), r.get('bottom'), r.get('width'), r.get('height'))
       for r in rule_of('.gen-group-preview .gen-video-mark')],
      [('auto', '4px', '4px', '20px', '20px')])
check('    on a tile, a long label wraps short of it',
      [r.get('max-width') for r in rule_of('.gen-media:has(> .gen-viewable .gen-video-mark) > .gen-date')],
      ['calc(100% - 44px)'])
check('    a hidden tile fades its picture alone, never the mark',
      [sorted(selectors(sel)) for sel, body in RULES if 'opacity: 0.35' in body and '.gen-hidden' in sel],
      [['.gen-tile.gen-hidden .mm-generation-tile > img', '.gen-tile.gen-hidden .mm-generation-tile > video']])
check('438. a video\'s still fills its tile, as an image does',
      [sorted(selectors(sel)) for sel, body in RULES if 'object-fit: cover' in body and '.gen-media img' in selectors(sel)],
      [['.gen-media img', '.gen-media video']])

# ------------------------------------------------- the toolbar stacks (#444)
# The Civitai Images and the Generations tabs' toolbar never wrapped: from
# 1000 px of tab width its switches' labels stood on two lines, and from
# 760 px it ran past the tab. It wraps, its controls in groups that move as
# one, and a label stays on one line. Measured in headless Edge, by hand:
# linkedom has no layout.
check('444. the toolbar wraps onto more rows',
      [r.get('flex-wrap') for r in rule_of('.gen-toolbar') if 'flex-wrap' in r], ['wrap'])
check('    8 px between its rows',
      [r.get('row-gap') for r in rule_of('.gen-toolbar') if 'row-gap' in r], ['8px'])
check('    a row wrapped without its spacer is packed from the left, not spread across the tab',
      [r.get('justify-content') for r in rule_of('.gen-toolbar') if 'justify-content' in r], ['flex-start'])
check('    a group of controls wraps as one, and inside itself only where it is wider than the tab',
      [(r.get('display'), r.get('flex-wrap'), r.get('max-width')) for r in rule_of('.gen-tool-group')],
      [('inline-flex', 'wrap', '100%')])
check('    spaced as the toolbar spaces its own',
      [r.get('gap') for r in rule_of('.gen-tool-group')], ['8px 12px'])
check("    a switch's label never breaks inside itself",
      [r.get('white-space') for r in rule_of('.gen-toolbar .gen-view-switch')], ['nowrap'])
check("    and Group by's lists, inside its switch, wrap as before",
      [r.get('white-space') for r in rule_of('.gen-toolbar .gen-menu-panel')], ['normal'])
check('    the buttons at the right end stay there on a row of their own',
      [r.get('margin-left') for r in rule_of('.gen-toolbar-actions')], ['auto'])
NARROW = re.search(r'@media \(max-width: 699px\)\s*\{(.*?)\n\}', BARE, flags=re.S)
NARROW_RULES = dict((' '.join(m.group(1).split()), sorted(d.strip() for d in m.group(2).split(';') if d.strip()))
                    for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', NARROW.group(1) if NARROW else ''))
check('    below 700 px of window width the head scrolls with the grid, not held at the top, nor 2 px down',
      NARROW_RULES.get('.gen-sticky-head'), ['position: relative', 'top: auto'])
check('    and the blurred air above a held head is not drawn',
      NARROW_RULES.get('.gen-sticky-head::before'), ['display: none'])

# ------------------------------------------------- the Civitai Images tab's menus (#444)
# A group, a list or a panel the page hides with [hidden]: its own display
# would outweigh the attribute, and linkedom, which has no stylesheet, would
# never show it.
for selector in ('.gen-tool-group[hidden]', '.gen-order-list[hidden]', '.gen-filters-panel[hidden]'):
    check(f'444. {selector} is not drawn', [r.get('display') for r in rule_of(selector)], ['none'])
check('444. the Order list sits under its button as Group by\'s does',
      [(r.get('position'), r.get('top')) for r in rule_of('.gen-order-list') if 'position' in r],
      [('absolute', 'calc(100% + 4px)')])
# Named with .gen-menu-panel: a rule of one class, as .gen-menu-panel's later
# one is, lost to it and was drawn fixed to the window (a build review).
check('444. the Filters panel sits in its anchor, outweighing the menu panel\'s fixed, and scrolls inside itself',
      [(r.get('position'), r.get('max-height'), r.get('overflow-y')) for r in rule_of('.gen-menu-panel.gen-filters-panel')],
      [('absolute', '420px', 'auto')])
check('444.     and no rule of one class places it', [r for r in rule_of('.gen-filters-panel') if 'position' in r], [])
check('444. the Order list scrolls where it is capped', [r.get('overflow-y') for r in rule_of('.gen-order-list')
                                                       if 'overflow-y' in r], ['auto'])
check('444. a line in the panel is the readable grey on white, the subdued one under .dark',
      ([r.get('color') for r in rule_of('.gen-filter-none')], [r.get('color') for r in rule_of('.dark .gen-filter-none')]),
      (['var(--neutral-500, #6b7280) !important'], ['var(--body-text-color-subdued, #9ca3af) !important']))

# The Model Manager's licence filters, in Civitai's long words, named inside
# their menu buttons since #497: on Advanced filters' one row with the rest,
# which wraps, every control on it centred - the row of their own, its
# controls sat at its bottom under two-line labels, is gone.
MM_UI = io.open(os.path.join(ROOT, 'model_manager', 'ui', 'tab_model_manager.py'), encoding='utf-8').read()
check('497. Advanced filters are one row that wraps, its controls centred',
      [(r.get('flex-wrap'), r.get('align-items')) for r in rule_of('.filter-advanced')], [('wrap', 'center')])
# Found, not indexed: a row missing fails this line rather than raising.
row_at, licence_at = MM_UI.find('<div class="filter-advanced">'), MM_UI.find('id="mm_allow_different_license"')
check('497.     the licence filters on it with the rest',
      ['mm-licence-row' in MM_UI, MM_UI.count('<div class="filter-advanced">'), 0 <= row_at < licence_at], [False, 1, True])
check('497.     nor a rule for the licence row left behind', rule_of('.mm-licence-row > .filter-group'), [])

# One filter toolbar (#497), defined once for both tabs: Search taking the room
# the rest leave, each group wrapping as one, the buttons at the row's end.
check('497. the filter toolbar\'s rules are defined once, and no tab scopes a copy',
      ([s for s in TOP if s in ('.filter-toolbar', '.filter-search', '.filter-tool-group', '.filter-tool-buttons')],
       [s for s in TOP if re.search(r'(#\w+|\.model-manager-filters|\.cb-filters) \.filter-(toolbar|tool-|search)', s)]),
      (['.filter-toolbar', '.filter-search', '.filter-tool-group', '.filter-tool-buttons'], []))
check('497.     the toolbar is one row that wraps, its controls centred',
      [(r.get('display'), r.get('flex-wrap'), r.get('align-items')) for r in rule_of('.filter-toolbar')],
      [('flex', 'wrap', 'center')])
check('497.     Search takes the room the rest leave, 200 px at least',
      [(r.get('flex'), r.get('min-width')) for r in rule_of('.filter-search')], [('1 1 240px', '200px')])
check('497.     a group wraps as one, and inside itself only where it is wider than the tab',
      [(r.get('display'), r.get('flex-wrap'), r.get('max-width')) for r in rule_of('.filter-tool-group')],
      [('inline-flex', 'wrap', '100%')])
check('497.     the buttons pushed to the row\'s end', [r.get('margin-left') for r in rule_of('.filter-tool-buttons')], ['auto'])
check('497. a menu\'s section heading is the readable grey on white, the subdued one under .dark',
      ([r.get('color') for r in rule_of('.filter-pick-head') if 'color' in r],
       [r.get('color') for r in rule_of('.dark .filter-pick-head') if 'color' in r]),
      (['var(--neutral-500, #6b7280) !important'], ['var(--body-text-color-subdued, #9ca3af) !important']))
check('497. Save Search\'s tick and cross hidden at rest, each shown in the disk\'s place for its moment',
      ([r.get('display') for r in rule_of('.filter-icon-btn .filter-save-tick')],
       [r.get('display') for r in rule_of('.filter-icon-btn.filter-saved .filter-save-disk')],
       [r.get('display') for r in rule_of('.filter-icon-btn.filter-saved .filter-save-tick')],
       [r.get('display') for r in rule_of('.filter-icon-btn.filter-cleared .filter-save-cross')]),
      (['none'], ['none'], ['block'], ['block']))
# A box that starts with its name (#497): its placeholders the readable grey,
# as Gradio paints them like typed text; its text field, the Tag box's,
# without a box of its own inside the box.
check('497. a box that starts with its name greys its placeholders, as the search box does',
      [sorted(selectors(sel)) for sel, body in RULES if '.filter-captioned input::placeholder' in selectors(sel)],
      [['.filter-captioned input::placeholder', '.filter-search input::placeholder', '.gen-toolbar input::placeholder']])
check('497.     and its text field, as its numbers, has no border or background of its own',
      [(r.get('border'), r.get('background')) for r in rule_of('.filter-captioned input[type="text"]')],
      [('0 !important', 'transparent !important')])
check('497.     the Tag box\'s suggestions wrap, as wide as they need up to 320 px',
      [(r.get('white-space'), r.get('min-width'), r.get('max-width')) for r in rule_of('.filter-captioned-tag .cb-tag-dropdown')],
      [('normal', '100%', '320px')])
check('497.     the box marked while a field in it has the focus, the field\'s own ring off',
      ([r.get('border-color') for r in rule_of('.filter-captioned:focus-within')],
       [r.get('outline') for r in rule_of('.filter-captioned input:focus')]),
      (['var(--primary-500, #3b82f6)'], ['none !important']))
check('497. a tick list behind a menu button is as wide as its button, not the box\'s 140 px',
      [r.get('min-width') for r in rule_of('.mm-multiselect.filter-pick')], ['0'])
# The Civitai Browser's status line under the toolbar (#497): the text takes
# the room Select's bar leaves and wraps, every word shown, where it is long;
# the line keeps the buttons' height.
check('497. the status line wraps beside Select\'s bar, held at the buttons\' height',
      ([(r.get('display'), r.get('flex-wrap'), r.get('min-height')) for r in rule_of('.filter-status-row')],
       [(r.get('flex'), r.get('min-width'), r.get('white-space')) for r in rule_of('.filter-status-row .cb-status')]),
      ([('flex', 'wrap', '36px')], [('1 1 16em', '0', None)]))
check('497. the lucky set, ticked, marked by an outline outside it - no border or padding to add height',
      [(r.get('outline-offset'), r.get('border'), r.get('padding'))
       for r in rule_of('.filter-buttons-set:has(input[type="checkbox"]:checked)')], [('3px', None, None)])
check('497. the paid switch in the Options list: its name heading it, the switch under it',
      [(r.get('flex-direction'), r.get('align-items')) for r in rule_of('.filter-seg')], [('column', 'flex-start')])
check('497. the sync\'s progress line lays out its bar beside Cancel',
      [(r.get('display'), r.get('align-items')) for r in rule_of('.sync-progress-line')], [('flex', 'center')])

# The toolbar's menu buttons - Group by, Order, Filters: one width whatever is
# chosen, the words cut with an ellipsis where longer, the whole on hover (#444).
# The width at rest is the toolbar's variable since #486.
check('444. a toolbar menu button is as wide as the toolbar says, a row with its words from the left',
      [(r.get('width'), r.get('display'), r.get('text-align')) for r in rule_of('.gen-group-button') if 'width' in r],
      [('var(--gen-menu-width, 200px)', 'inline-flex !important', 'left !important')])
check('444.     its words cut with an ellipsis where longer than the button',
      [(r.get('overflow'), r.get('text-overflow'), r.get('white-space'), r.get('min-width')) for r in rule_of('.gen-group-text')],
      [('hidden', 'ellipsis', 'nowrap', '0')])

# ------------------------------------------------- menu buttons grow into their row (#486)
# The two tabs' menu buttons were a fixed 150 px (Civitai Images) and 200 px
# (Generations), and cut most choices however wide the window. Their sizes are
# set once, on the toolbar, for both tabs; the toolbar wraps from the width at
# rest, then a group holding a menu button takes a share of its row's spare
# room, its buttons growing to the cap, and the group no further than they can.
# That no row is added and no gap opens was measured in headless Edge, by hand:
# linkedom has no layout.
check('486. the toolbar sets its menu buttons\' width at rest and their cap, once for both tabs',
      [(r.get('--gen-menu-width'), r.get('--gen-menu-cap')) for r in rule_of('.gen-toolbar') if '--gen-menu-width' in r],
      [('200px', '300px')])
check("486.     the Civitai Images tab's narrower at rest, so Filters' Apply and save fit",
      rule_of('#gallery_app .gen-toolbar'), [{'--gen-menu-width': '150px'}])
MENU_IDS = ('#gal_order', '#gal_period', '#gal_group_by', '#gal_filters', '#gen_order', '#gen_group_by')
SIZING = ('width', 'min-width', 'max-width', 'flex')
check('486.     no rule sizes one tab\'s menu button of its own',
      [sel for sel, body in RULES if any(i in sel for i in MENU_IDS)
       and any(d.split(':', 1)[0].strip() in SIZING or d.startswith('flex-') for d in body)], [])
SUPPORTS = re.search(r'@supports \(max-width: calc-size\(max-content, size\)\)\s*\{(.*?)\n\}', BARE, flags=re.S)
GROWN = dict((' '.join(m.group(1).split()), dict(d.strip().split(': ', 1) for d in m.group(2).split(';') if d.strip()))
             for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', SUPPORTS.group(1) if SUPPORTS else ''))
GROUP = '.gen-toolbar > .gen-tool-group:has(.gen-group-button)'
TWO = '#gallery_app:not(.gal-civitai) .gen-toolbar > .gen-tool-group:has(#gal_group_by)'
WRAP = '.gen-toolbar > .gen-tool-group > :has(.gen-group-button)'
ANCHOR = '.gen-toolbar .gen-view-switch > .gen-group-anchor'
BUTTON = '.gen-toolbar .gen-group-button'
check('486.     a group holding a menu button grows into its row, no further than its buttons can',
      GROWN.get(GROUP),
      {'flex-grow': '1',
       'max-width': 'calc-size(max-content, size + (var(--gen-menu-cap) - var(--gen-menu-width)) * var(--gen-menu-count, 1))'})
check("486.     Library mode's Group by and Filters, one group, grow by two buttons' room",
      GROWN.get(TWO), {'--gen-menu-count': '2'})
# The count of two holds only while the markup keeps both in one group.
GALLERY_MARKUP = io.open(os.path.join(ROOT, 'model_manager', 'ui', 'tab_gallery.py'), encoding='utf-8').read()
BETWEEN = re.search(r'id="gal_group_by"(.*?)id="gal_filters"', GALLERY_MARKUP, flags=re.S)
check('486.     the two are in one group of the markup, Group by first',
      bool(BETWEEN) and 'gen-tool-group' not in BETWEEN.group(1), True)
check('486.     a menu button\'s wrapper starts at the width at rest and grows to the cap',
      GROWN.get(WRAP), {'display': 'flex', 'width': 'var(--gen-menu-width)', 'flex': '1 1 auto',
                        'max-width': 'var(--gen-menu-cap)'})
check('486.     its anchor fills the wrapper',
      GROWN.get(ANCHOR), {'display': 'flex', 'flex': '1 1 auto', 'min-width': '0'})
check('486.     and the button its anchor',
      GROWN.get(BUTTON), {'width': 'auto', 'flex': '1 1 auto', 'min-width': '0'})
LISTS = '.gen-toolbar .gen-group-anchor > .gen-group-list, .gen-toolbar .gen-group-anchor > .gen-order-list'
check('486.     a menu\'s list keeps the width it had beside a button at rest',
      GROWN.get(LISTS), {'max-width': 'var(--gen-menu-width)'})
check('486.     only where calc-size() is known: no browser without it draws them grown',
      [sel for sel, body in RULES if sel in (GROUP, TWO, WRAP, ANCHOR, BUTTON, LISTS)],
      [GROUP, TWO, WRAP, ANCHOR, BUTTON, LISTS])

# ------------------------------------------------- the page numbers (#275)
# Gradio gives a button in a tab 4px under it, and the last child none, with
# !important: centred in their row, the last number sat 2px under the others.
check('275. every page number has the same room under it, whatever Gradio gives a button',
      [r['margin-bottom'] for r in rule_of('.mm-page-num') if 'margin-bottom' in r], ['0 !important'])

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
