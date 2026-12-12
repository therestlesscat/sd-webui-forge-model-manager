"""
The Model Manager's New version badge and filter (#218), from the grid's route.

A card says which versions Civitai lists before every version the library
holds of its model - from the stored list, with when Civitai last gave it -
and whether each is early access or on-site only, from what the last sync
stored. Newer Version: Available lists only those models, by the SQL form of
the same rule (newer_versions_test holds the two forms to each other).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                       # noqa: E402

webui_stub.install()                                    # before model_manager

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
except ImportError:
    print('fastapi is not installed; run this with the WebUI\'s python')
    sys.exit(0)

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'mm_newer')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
dbmod._db_instance = db

app = FastAPI()
setup_api(app)
client = TestClient(app)


def held_of(model_id):
    with db._cursor() as cursor:
        cursor.execute("SELECT DISTINCT v.id FROM versions v JOIN files f ON f.version_id = v.id "
                       "WHERE v.model_id = ? ORDER BY v.id", (model_id,))
        return [row[0] for row in cursor.fetchall()]


def version(version_id, name, **extra):
    return dict({'id': version_id, 'name': name, 'baseModel': 'SDXL 1.0', 'files': []}, **extra)


# Model A: two versions Civitai lists before the one held - the newest early
# access, the next one on-site only. Model B: the held one is Civitai's first.
A, B = facts['checkpoint_ids'][0], facts['checkpoint_ids'][1]
held_a, held_b = held_of(A)[0], held_of(B)[0]
db.store_civitai_versions(A, [version(990001, 'v3', index=0, earlyAccessDeadline='2099-01-01T00:00:00Z'),
                              version(990002, 'v2', index=1, baseModel='Illustrious'),
                              version(held_a, 'v1', index=2)], from_civitai=True)
db.store_civitai_versions(B, [version(held_b, 'v2', index=0), version(990003, 'v1', index=1)], from_civitai=True)
db.store_version_lookups([{'id': 990002, 'usageControl': 'Generation'}])

# By date (#463), two lists their creators arranged oldest first. Model C
# holds its newest, listed last: nothing is newer, though two are listed
# before it. Model D holds its oldest, listed first: the other two are newer.
C, D = facts['lora_ids'][0], facts['lora_ids'][1]
held_c, held_d = held_of(C)[0], held_of(D)[0]
db.store_civitai_versions(C, [version(990011, 'v1', index=0, publishedAt='2025-01-01T10:00:00.000Z'),
                              version(990012, 'v2', index=1, publishedAt='2025-06-01T10:00:00.000Z'),
                              version(held_c, 'v3', index=2, publishedAt='2026-01-01T10:00:00.000Z')], from_civitai=True)
db.store_civitai_versions(D, [version(held_d, 'v1', index=0, publishedAt='2025-01-01T10:00:00.000Z'),
                              version(990021, 'v2', index=1, publishedAt='2025-06-01T10:00:00.000Z'),
                              version(990022, 'v3', index=2, publishedAt='2026-01-01T10:00:00.000Z')], from_civitai=True)


# A base model picked (#387). Models E and F are held on Krea 2 - the held
# version's own row says so, which the Base Model filter reads, as well as
# its list entry. E's only newer version is for MOSS; F has a newer Krea 2
# one too.
E, F = facts['lora_ids'][2], facts['lora_ids'][3]
held_e, held_f = held_of(E)[0], held_of(F)[0]
with db._cursor() as cursor:
    cursor.executemany("UPDATE versions SET base_model = 'Krea 2', published_at = ? WHERE id = ?",
                       [('2026-02-01T10:00:00.000Z', held_e), ('2026-02-01T10:00:00.000Z', held_f)])
db.store_civitai_versions(E, [version(held_e, 'v1', index=0, baseModel='Krea 2', publishedAt='2026-02-01T10:00:00.000Z'),
                              version(990031, 'v1 MOSS', index=1, baseModel='MOSS Image',
                                      publishedAt='2026-05-01T10:00:00.000Z')], from_civitai=True)
db.store_civitai_versions(F, [version(held_f, 'v1', index=0, baseModel='Krea 2', publishedAt='2026-02-01T10:00:00.000Z'),
                              version(990041, 'v1 MOSS', index=1, baseModel='MOSS Image',
                                      publishedAt='2026-05-01T10:00:00.000Z'),
                              version(990042, 'v2', index=2, baseModel='Krea 2',
                                      publishedAt='2026-06-01T10:00:00.000Z')], from_civitai=True)
# Model G is held on Krea 2 too, but Civitai deleted the version held: its
# list names only a later Krea 2 one. The held version's base model comes
# from its own row here, the list being silent.
G = facts['checkpoint_ids'][2]
held_g = held_of(G)[0]
with db._cursor() as cursor:
    cursor.execute("UPDATE versions SET base_model = 'Krea 2', published_at = ? WHERE id = ?",
                   ('2026-02-01T10:00:00.000Z', held_g))
db.store_civitai_versions(G, [version(990051, 'v2', index=0, baseModel='Krea 2',
                                      publishedAt='2026-05-01T10:00:00.000Z')], from_civitai=True)
# Model H's held version: its row says Krea 2, so the card shows under Krea
# 2, but Civitai's list - written at another moment - says Illustrious. Its
# list also has a later Krea 2 version.
H = facts['checkpoint_ids'][3]
held_h = held_of(H)[0]
with db._cursor() as cursor:
    cursor.execute("UPDATE versions SET base_model = 'Krea 2', published_at = ? WHERE id = ?",
                   ('2026-02-01T10:00:00.000Z', held_h))
db.store_civitai_versions(H, [version(held_h, 'v1', index=0, baseModel='Illustrious',
                                      publishedAt='2026-02-01T10:00:00.000Z'),
                              version(990061, 'v2', index=1, baseModel='Krea 2',
                                      publishedAt='2026-05-01T10:00:00.000Z')], from_civitai=True)


def cards(**params):
    r = client.get('/model-manager/models', params=dict(page_size=100, **params))
    body = r.json()
    return {m.get('model_id') or m.get('file_name'): m for m in body.get('models', [])}, body.get('total')


shown, total = cards()
a, b = shown.get(A, {}), shown.get(B, {})
check('a card lists the versions Civitai has before every one held, newest first',
      [v.get('id') for v in a.get('newer_versions') or []], [990001, 990002])
check('each with its name and base model',
      [(v.get('name'), v.get('base_model')) for v in a.get('newer_versions') or []],
      [('v3', 'SDXL 1.0'), ('v2', 'Illustrious')])
check('and what keeps it from a plain download: early access, on-site only',
      [(v.get('paid'), v.get('on_site_only')) for v in a.get('newer_versions') or []],
      [('Early Access', None), (None, True)])
check('with when Civitai last gave the list', bool(a.get('versions_synced_at')), True)
check('a model whose held version is Civitai\'s first has none', b.get('newer_versions'), [])
local_only = [m for key, m in shown.items() if not m.get('model_id')]
check('a file Civitai does not know has none',
      bool(local_only) and all(m.get('newer_versions') == [] for m in local_only), True)

newer, newer_total = cards(newer_version='available')
check('Newer Version: Available lists only the models with a newer version',
      (A in newer, B in newer, any(not m.get('model_id') for m in newer.values())), (True, False, False))
check('and counts them so', newer_total, len(newer))
check('every card it lists has a newer version, by the badge\'s own rule',
      all(m.get('newer_versions') for m in newer.values()), True)
check('anything else for it is no filter', cards(newer_version='')[1], total)

c, d = shown.get(C, {}), shown.get(D, {})
check('463. listed oldest first, its newest held: no newer version, on the card or under the filter',
      (c.get('newer_versions'), C in newer), ([], False))
check('463. listed oldest first, its oldest held: the two after it, newest first, on the card and under the filter',
      ([v.get('id') for v in d.get('newer_versions') or []], D in newer), ([990022, 990021], True))

# ------------------------------------------- a base model picked (#387)
ids = lambda m: [v.get('id') for v in (m or {}).get('newer_versions') or []]
krea, _ = cards(base_model='Krea 2')
krea_newer, krea_newer_total = cards(base_model='Krea 2', newer_version='available')
check('387. Krea 2 picked, held on Krea 2, only a MOSS version newer: no badge, and Newer Version leaves it out',
      (ids(krea.get(E)), E in krea_newer), ([], False))
check('387. Krea 2 picked, a newer Krea 2 version too: the badge names it alone, and Newer Version lists the card',
      (ids(krea.get(F)), F in krea_newer), ([990042], True))
check('387. Krea 2 picked: the filter counts the cards it lists', krea_newer_total, len(krea_newer))
check('387. Krea 2 picked, the version held on it deleted by Civitai: no badge, and Newer Version leaves it out, as today',
      (G in krea, ids(krea.get(G)), G in krea_newer), (True, [], False))
check('387. Krea 2 picked, the held version on Krea 2 by its row but Illustrious by Civitai\'s list: '
      'no badge, as Newer Version leaves it out - the two agree',
      (H in krea, ids(krea.get(H)), H in krea_newer), (True, [], False))
check('387. Krea 2 picked: the card says which base model counted, and that a version is held on it',
      ((krea.get(F) or {}).get('newer_for'), (krea.get(F) or {}).get('newer_held_on_base')), ('Krea 2', True))
check('387. nothing picked: the MOSS version still counts, as today; and the card names no base model',
      (ids(shown.get(E)), E in newer, ids(shown.get(F)), (shown.get(E) or {}).get('newer_for')),
      ([990031], True, [990042, 990041], None))
every, _ = cards(base_model='All')
every_newer, _ = cards(base_model='All', newer_version='available')
check('387. Base Model "All" is nothing picked, not every version filtered away',
      (ids(every.get(E)), E in every_newer, ids(every.get(F))), ([990031], True, [990042, 990041]))

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
