"""
A model with a newer version than any the library holds (#218).

One rule, in two forms: Python for the cards' badge, SQL for the Model
Manager's Newer Version filter. Newer means sorted before every held version,
newest published first (#463): a later date, or the same and listed earlier -
a place in the list, so a list with an `index` and one merged from sidecars
without read alike. Each case is put to both forms, and both must say the
same.
"""
import json
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402
webui_stub.install()

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


try:
    from model_manager.newer_versions import NEWER_SQL, newer_versions   # noqa: E402
except ImportError as e:
    print('FAIL the rule is importable\n   %s' % e)
    sys.exit(1)
try:
    from model_manager.version_order import newest_first   # noqa: E402
except ImportError:
    newest_first = None    # each check of it fails on its own


def listed(*ids, index=True):
    """A version list in Civitai's order, as stored and as a search answers it."""
    return [dict({'id': i, 'name': 'v%d' % i, 'baseModel': 'SDXL 1.0'}, **({'index': n} if index else {}))
            for n, i in enumerate(ids)]


def at(*pairs):
    """A version list in Civitai's order: (id, publishedAt) each, None for none."""
    return [dict({'id': i, 'name': 'v%d' % i}, **({'publishedAt': d} if d is not None else {})) for i, d in pairs]


CASES = [
    # (what, the list, held version ids, the ids newer)
    ('one held, two listed before it', listed(30, 20, 10), {10}, [30, 20]),
    ('the held one listed first', listed(30, 20, 10), {30}, []),
    ('several held: before the first of them', listed(40, 30, 20, 10), {30, 10}, [40]),
    ('nothing held', listed(30, 20), set(), []),
    ('the held one gone from the list', listed(30, 20), {99}, []),
    ('a list with no index, newest first', listed(30, 20, 10, index=False), {20}, [30]),
    ('an empty list', [], {10}, []),
] + [
    # By date (#463): each version (id, publishedAt), in Civitai's order.
    ('listed oldest first, the newest held: none newer',
     at((10, '2025-01-01T10:00:00.000Z'), (20, '2025-06-01T10:00:00.000Z'), (30, '2026-01-01T10:00:00.000Z')), {30}, []),
    ('listed oldest first, the oldest held: the later ones, newest first',
     at((10, '2025-01-01T10:00:00.000Z'), (20, '2025-06-01T10:00:00.000Z'), (30, '2026-01-01T10:00:00.000Z')), {10},
     [30, 20]),
    ('one moved to the front, an older one held',
     at((20, '2025-06-01T10:00:00.000Z'), (30, '2026-01-01T10:00:00.000Z'), (10, '2025-01-01T10:00:00.000Z')), {20}, [30]),
    ('the same date: the one listed earlier is newer',
     at((40, '2026-01-01T10:00:00.000Z'), (50, '2026-01-01T10:00:00.000Z')), {50}, [40]),
    ('the same date: the one listed later is not',
     at((40, '2026-01-01T10:00:00.000Z'), (50, '2026-01-01T10:00:00.000Z')), {40}, []),
    ('an undated one held: a dated one listed after it is newer',
     at((60, None), (70, '2025-01-01T10:00:00.000Z')), {60}, [70]),
    ('a dated one held: an undated one listed before it is not',
     at((80, None), (90, '2025-01-01T10:00:00.000Z')), {90}, []),
    ('a zone without its colon is read: 12:00+0200 is after 09:00Z',
     at((14, '2026-02-01T09:00:00Z'), (15, '2026-02-01T12:00:00+0200')), {14}, [15]),
    ('a date alone, and spaces round one, are read',
     at((16, '2025-12-31T23:00:00.000Z'), (17, ' 2026-01-01 ')), {16}, [17]),
    ('one millisecond apart: the later is newer',
     at((23, '2024-05-12T00:59:01.000Z'), (24, '2024-05-12T00:59:01.001Z')), {23}, [24]),
    ('two held, one between them: none newer than the newer held',
     at((25, '2025-01-01T10:00:00.000Z'), (26, '2025-06-01T10:00:00.000Z'), (27, '2026-01-01T10:00:00.000Z')),
     {25, 27}, []),
    ('within one millisecond is the same moment: the place decides',
     at((18, '2026-02-01T10:00:00.0001Z'), (19, '2026-02-01T10:00:00.0009Z')), {18}, []),
    ('a date that is not text is no date',
     [{'id': 21, 'name': 'v21', 'publishedAt': 2461072.5}, {'id': 22, 'name': 'v22', 'publishedAt': '2025-01-01'}],
     {22}, []),
]

for what, versions, held, want in CASES:
    check('in Python: %s' % what, [v['id'] for v in newer_versions(versions, held)], want)

# The SQL form, over a library of these cases: model n holds case n, its
# version ids moved by n * 100 so no case's files are another's. The grid asks
# it of the version a card shows, which names its model.
db = sqlite3.connect(':memory:')
db.executescript("""
    CREATE TABLE models (id INTEGER PRIMARY KEY, versions TEXT);
    CREATE TABLE versions (id INTEGER PRIMARY KEY, model_id INTEGER);
    CREATE TABLE files (file_path TEXT PRIMARY KEY, version_id INTEGER);
""")
for n, (what, versions, held, want) in enumerate(CASES, start=1):
    moved = [dict(v, id=v['id'] + n * 100) for v in versions]
    db.execute('INSERT INTO models VALUES (?, ?)', (n, json.dumps(moved) if moved else None))
    db.execute('INSERT INTO versions VALUES (?, ?)', (n * 100000, n))
    for vid in held:
        db.execute('INSERT INTO files VALUES (?, ?)', ('m%d/%d' % (n, vid), vid + n * 100))
sql = 'SELECT 1 WHERE ' + NEWER_SQL.format(version_id='?')
for n, (what, versions, held, want) in enumerate(CASES, start=1):
    check('in SQL, the same: %s' % what, db.execute(sql, (n * 100000,)).fetchone() is not None, bool(want))

check('a file Civitai does not know, no version: no badge, in SQL',
      db.execute(sql, (None,)).fetchone() is None)


# ------------------------------------------------- newest first (#463)
def dated(*pairs):
    """A version list in Civitai's order: (id, publishedAt) each."""
    return [{'id': i, 'name': 'v%d' % i, 'publishedAt': at} for i, at in pairs]


def order(versions):
    return [v['id'] for v in newest_first(versions)] if newest_first else None


check('newest first: a list Civitai gives oldest first comes out reversed',
      order(dated((1, '2026-01-01T10:00:00.000Z'), (2, '2026-02-01T10:00:00.000Z'),
                  (3, '2026-03-01T10:00:00.000Z'))), [3, 2, 1])
check('newest first: one moved to the front by its creator goes back to its date',
      order(dated((1, '2026-01-01T10:00:00.000Z'), (3, '2026-03-01T10:00:00.000Z'),
                  (2, '2026-02-01T10:00:00.000Z'))), [3, 2, 1])
check('newest first: two of one moment keep the order handed in, either way round',
      [order(dated((5, '2026-02-01T10:00:00.000Z'), (6, '2026-02-01T10:00:00.000Z'),
                   (7, '2026-03-01T10:00:00.000Z'))),
       order(dated((6, '2026-02-01T10:00:00.000Z'), (5, '2026-02-01T10:00:00.000Z'),
                   (7, '2026-03-01T10:00:00.000Z')))],
      [[7, 5, 6], [7, 6, 5]])
check('newest first: no date, an empty one and one that cannot be read go last, in the order handed in',
      order([{'id': 1}, {'id': 2, 'publishedAt': 'soon'}, {'id': 3, 'publishedAt': '2026-01-01T10:00:00.000Z'},
             {'id': 4, 'publishedAt': ''}, {'id': 5, 'publishedAt': None}]), [3, 1, 2, 4, 5])
# By the moment, not the text: as text "2026-02-01" sorts before
# "2026-02-01T00:00:00.000Z" of the same moment, and "...:00Z" after
# "...:00.000Z"; here each would come out of its place.
check('newest first: dates of other shapes sort by the moment they name',
      order(dated((1, '2026-02-01T00:00:00.000Z'), (2, '2026-02-01'), (3, '2026-02-01T00:00:01Z'),
                  (4, '2026-02-01T00:00:00.500Z'), (5, '2026-02-01T00:00:00.5000001Z'),
                  (6, '2026-02-01T01:00:00+02:00'))),
      [3, 4, 5, 1, 2, 6])
check('newest first: a new list, the one handed in as it was',
      (lambda given: (newest_first(given) is not given, [v['id'] for v in given]) if newest_first else None)(
          dated((1, '2026-01-01T10:00:00.000Z'), (2, '2026-02-01T10:00:00.000Z'))),
      (True, [1, 2]))
check('newest first: nothing handed in is an empty list', newest_first(None) if newest_first else None, [])

# The shape both WebUIs' Pythons read alike: 3.10 takes no "Z", no "+0000"
# and only 3 or 6 digits of a second, where 3.13 takes them all - checked as
# text, so the suite says the same under either.
try:
    from model_manager.version_order import _iso   # noqa: E402
except ImportError:
    _iso = None
check('newest first: a date put in the shape both Pythons read',
      [_iso(t) for t in ('2026-02-01T10:00:00.000Z', '2026-02-01T10:00:00.5000001Z', '2026-02-01T10:00:00.12z',
                         '2026-02-01T10:00:00+0200', '2026-02-01T10:00:00-05:30', ' 2026-02-01 ',
                         '2026-02-01T10:00:00')] if _iso else None,
      ['2026-02-01T10:00:00.000000+00:00', '2026-02-01T10:00:00.500000+00:00', '2026-02-01T10:00:00.120000+00:00',
       '2026-02-01T10:00:00+02:00', '2026-02-01T10:00:00-05:30', '2026-02-01', '2026-02-01T10:00:00'])

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
