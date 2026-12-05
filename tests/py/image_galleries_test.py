"""
An image belongs to every gallery that shows it.

A Civitai image appears in the gallery of every resource it used - a
checkpoint's, each LoRA's, the upscaler's. The images table was keyed on the
image id alone, so storing a gallery took each shared image away from any
other gallery holding it: whichever was fetched last kept it. In one library
41,532 of 101,242 stored images named two or more of its galleries, and
images vanished from a gallery "as if they never existed", coming back only
when that gallery happened to be fetched again. They are now keyed by
(version_id, id): one row per gallery an image is in. Since v42 (#283) an
image is stored once, its record shared by every gallery showing it, and
`image_galleries` holds a row per gallery it is in.
"""
import contextlib
import io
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

import fixtures                                          # noqa: E402
from model_manager.db.database import ModelsDatabase, SCHEMA_VERSION   # noqa: E402

WORK = os.path.join(TESTS, 'work', 'image_galleries')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


for name in os.listdir(WORK) if os.path.isdir(WORK) else []:
    if '.backup_' in name:
        os.remove(os.path.join(WORK, name))
# (A new database is backed up by v4 already; what v25 must not add is its own.)
said = io.StringIO()
with contextlib.redirect_stdout(said):
    db, facts = fixtures.build(WORK)
check('0. v25 backs up nothing for a new database, which has no images to lose',
      'Backed up the database' in said.getvalue(), False)
first, second = facts['version_ids'][0], facts['version_ids'][1]


def image(image_id, level=1):
    return {'id': image_id, 'url': 'https://example.invalid/%d.jpeg' % image_id,
            'nsfwLevel': level, 'modelVersionIds': [first, second],
            'meta': {'prompt': 'a shared image with a long enough prompt'}}


def ids(version_id):
    return sorted(i['id'] for i in db.get_all_images_for_version(version_id))


db.clear_version_images(first)
db.clear_version_images(second)
db.store_images(first, page=1, images=[image(9001), image(9002)])
db.store_images(second, page=1, images=[image(9001), image(9003)])
check('1. an image two galleries show stays in the first when the second is stored',
      ids(first), [9001, 9002])
check('   and is in the second too', ids(second), [9001, 9003])

db.clear_version_images(second)
check('2. clearing one gallery leaves the image in the other', ids(first), [9001, 9002])
db.store_images(second, page=1, images=[image(9001), image(9003)])

db.store_images(first, page=1, images=[image(9001, level=4)])
levels = {r[0]: r[1] for r in db._get_connection().execute(
    "SELECT version_id, effective_nsfw_level FROM image_galleries WHERE image_id = 9001")}
check('3. storing it again in one gallery: one record, the new level in both galleries (#283)',
      (levels.get(first) == levels.get(second), len(levels), levels.get(first) > 1), (True, 2, True))

changed = db.restamp_image_levels()
check('4. restamping judges every row, shared ones included, without error',
      isinstance(changed, tuple), True)

# ------------------------------------------------- each image's settings (#378)
PROMPT = 'a shared image with a long enough prompt'


def settings(image_id):
    row = db._get_connection().execute("SELECT sampler, steps, cfg FROM image_params WHERE image_id = ?",
                                       (image_id,)).fetchone()
    return tuple(row) if row else None


def made(image_id, meta):
    return {'id': image_id, 'url': 'https://example.invalid/%d.jpeg' % image_id, 'nsfwLevel': 1,
            'modelVersionIds': [first], 'meta': meta}


db.store_images(first, page=2, images=[made(9101, {'prompt': PROMPT, 'sampler': 'Euler a', 'steps': 20,
                                                    'cfgScale': 7})])
check('6. a fetch writes the image\'s settings row', settings(9101), ('Euler a', 20, 7.0))
db.store_images(first, page=2, images=[made(9101, {'prompt': PROMPT, 'sampler': 'DPM++ 2M', 'steps': 30,
                                                    'cfgScale': 5})])
check('   fetched again with other settings: they replace it', settings(9101), ('DPM++ 2M', 30, 5.0))
db.store_images(first, page=2, images=[made(9101, None)])
check('   fetched again without generation data: kept, as the stored record is', settings(9101), ('DPM++ 2M', 30, 5.0))
db.store_images(first, page=2, images=[made(9101, {'prompt': PROMPT})])
check('   fetched again with generation data giving no setting: the row goes', settings(9101), None)
db.store_images(first, page=2, images=[made(9102, {'prompt': PROMPT, 'steps': [20], 'sampler': 'Euler'})])
check('   a list where a value goes is no value, and the page\'s write goes through',
      (settings(9102), 9102 in ids(first)), (('Euler', None, None), True))
db.clear_version_images(first)
check('   a forgotten image takes its row', (settings(9102), db._get_connection().execute(
    "SELECT COUNT(*) FROM image_params WHERE image_id NOT IN (SELECT id FROM images)").fetchone()[0]), (None, 0))

# ------------------------------------------------------------ your rating (#361)
def stamped(image_id):
    return sorted({r[0] for r in db._get_connection().execute(
        "SELECT effective_nsfw_level FROM image_galleries WHERE image_id = ?", (image_id,))})


def rating_row(image_id):
    row = db._get_connection().execute("SELECT user_nsfw_level, hidden FROM image_ratings WHERE image_id = ?",
                                       (image_id,)).fetchone()
    return tuple(row) if row else None


def rated(image_id, level, prompt=PROMPT):
    return {'id': image_id, 'url': 'https://example.invalid/%d.jpeg' % image_id, 'nsfwLevel': level,
            'modelVersionIds': [first, second], 'meta': {'prompt': prompt}}


db.store_images(first, page=3, images=[rated(9401, 4), rated(9402, 1, 'a nude figure on a long enough prompt'),
                                       rated(9403, 1)])
db.store_images(second, page=3, images=[rated(9401, 4)])
db.restamp_image_levels()
check('361. stored: an R image R in both its galleries, a PG one with an explicit prompt X',
      (stamped(9401), stamped(9402)), ([4], [8]))
check('361. rating an image stamps your rating on each of its gallery rows, and keeps it by its id',
      (db.rate_image(9401, 1), stamped(9401), rating_row(9401)), (1, [1], (1, 0)))
db.store_images(first, page=3, images=[rated(9401, 4)])
record = json.loads(db._get_connection().execute("SELECT data FROM image_records WHERE image_id = 9401")
                    .fetchone()[0])
check('361. stored again with your rating on hand: stamped with your rating, the record Civitai\'s alone',
      (stamped(9401), sorted(k for k in record if k.startswith('mm_') or k == 'user_level')), ([1], []))
check('361. clearing it gives back the level judged from the record, and its row goes',
      (db.rate_image(9401, None), stamped(9401), rating_row(9401)), (4, [4], None))
db.rate_image(9402, 1)
check('361. a PG image with an explicit prompt rated PG is PG', stamped(9402), [1])
changed = db.restamp_image_levels()
check('361. the restamp passes over a rated image: not counted as changed, your rating kept',
      (changed[0], stamped(9402)), (0, [1]))
check('361. clearing it gives back the judged level, the prompt rule included',
      (db.rate_image(9402, None), stamped(9402)), (8, [8]))

# A rating made while the restamp judges, equal to the level it read: the
# restamp's write finds the level it read, and must still leave the image.
db._get_connection().execute("UPDATE image_galleries SET effective_nsfw_level = 8 WHERE image_id = 9403")
db._get_connection().commit()


def rate_meanwhile(judged, total):
    if total and judged == total and rating_row(9403) is None:
        db.rate_image(9403, 8)


db.restamp_image_levels(rate_meanwhile)
check('361. a rating made between the restamp\'s read and its write, equal to the level read, is kept',
      (rating_row(9403), stamped(9403)), ((8, 0), [8]))
db.rate_image(9403, None)

# ------------------------------------- a store racing a gallery's replacement (#382)
# An image only the first gallery shows: a sync replacing that gallery
# without it forgets it and its prompt, in a write transaction of its own
# connection, while the second gallery's next batch stores the same image.
# The store reads the prompt only once that transaction has committed, so it
# finds it gone and writes it again; looked up before the lock, it found the
# row still there and named an id the sync then deleted.
import threading                                         # noqa: E402
from model_manager.db.images_ops import forget_unshown   # noqa: E402

RACED = 'a lighthouse only one gallery shows, with a long enough prompt'


def raced(image_id):
    return {'id': image_id, 'url': 'https://example.invalid/%d.jpeg' % image_id, 'nsfwLevel': 1,
            'modelVersionIds': [first, second], 'meta': {'prompt': RACED, 'negativePrompt': 'blurry, raced'}}


db.store_images(first, page=4, images=[raced(9501)])
named_before = db._get_connection().execute("SELECT prompt_id FROM images WHERE id = 9501").fetchone()[0]
sync = sqlite3.connect(db.db_path, timeout=30, isolation_level=None)
sync.execute('BEGIN IMMEDIATE')
sync.execute('DELETE FROM image_galleries WHERE version_id = ? AND image_id = 9501', (first,))
forget_unshown(sync.cursor(), [9501])
storing = threading.Thread(target=db.store_images, daemon=True,
                           kwargs={'version_id': second, 'page': 4, 'images': [raced(9501)]})
storing.start()
storing.join(1.0)
held = storing.is_alive()
sync.execute('COMMIT')
sync.close()
storing.join(30)
conn = db._get_connection()
texts = conn.execute("SELECT p.text, n.text FROM images i LEFT JOIN image_prompts p ON p.id = i.prompt_id "
                     "LEFT JOIN image_prompts n ON n.id = i.negative_id WHERE i.id = 9501").fetchone()
dangling = conn.execute("SELECT COUNT(*) FROM images i WHERE (i.prompt_id IS NOT NULL AND NOT EXISTS "
                        "(SELECT 1 FROM image_prompts p WHERE p.id = i.prompt_id)) OR (i.negative_id IS NOT NULL "
                        "AND NOT EXISTS (SELECT 1 FROM image_prompts p WHERE p.id = i.negative_id))").fetchone()[0]
check('382. a gallery\'s next batch stored while a sync forgets the image and its prompt: '
      'it waits for the sync, and the image names its own prompts, rows that exist',
      (named_before is not None, held, tuple(texts or ()), dangling), (True, True, (RACED, 'blurry, raced'), 0))

# ------------------------------------------------------------ the migration
# A database from before: images keyed on id alone, at schema v24.
OLD = os.path.join(WORK, 'old.db')
for name in os.listdir(WORK):
    if name.startswith('old.db'):
        os.remove(os.path.join(WORK, name))
old = sqlite3.connect(OLD)
old.executescript("""
    CREATE TABLE schema_info (key TEXT PRIMARY KEY, value TEXT);
    INSERT INTO schema_info VALUES ('version', '24');
    CREATE TABLE images (
        id INTEGER PRIMARY KEY, version_id INTEGER NOT NULL, page INTEGER NOT NULL,
        url TEXT, width INTEGER, height INTEGER, effective_nsfw_level INTEGER DEFAULT 1,
        created_at TEXT, data TEXT NOT NULL, position INTEGER);
    CREATE INDEX idx_images_version ON images(version_id);
    CREATE INDEX idx_images_gallery ON images(version_id, page, position, id, effective_nsfw_level);
    CREATE TABLE images_v25 (id INTEGER);   -- left by a migration that crashed
""")
old.executemany("INSERT INTO images (id, version_id, page, url, effective_nsfw_level, data, position)"
                " VALUES (?, ?, 1, ?, 1, ?, ?)",
                [(n, 11 if n % 2 else 12, 'u%d' % n, json.dumps({'id': n}), n) for n in range(1, 101)])
old.commit()
old.close()

migrated = ModelsDatabase(WORK, custom_db_path=OLD)
conn = migrated._get_connection()
key = sorted((r[5], r[1]) for r in conn.execute("PRAGMA table_info(image_galleries)") if r[5])
check('5. the migrations key galleries by gallery and image (v25, and v42\'s image_galleries)', key,
      [(1, 'version_id'), (2, 'image_id')])
check('   keeping every row, with its data',
      (conn.execute("SELECT COUNT(*) FROM image_galleries").fetchone()[0],
       conn.execute("SELECT data FROM image_records WHERE image_id = 7").fetchone()[0]), (100, '{"id": 7}'))
check('   and the gallery\'s order index',
      {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'index'"
                                  " AND tbl_name = 'image_galleries' AND sql IS NOT NULL")}
      >= {'idx_image_galleries_order'}, True)
# v25 backs up, and v42 does too, named for itself.
backups = sorted(n for n in os.listdir(WORK) if n.startswith('old.db.backup_') and not n.endswith('_v42'))
check('   having backed the database up first, beside it', len(backups), 1)
if backups:
    kept = sqlite3.connect(os.path.join(WORK, backups[0]))
    check('   as it was: keyed on the image id, every row there',
          ([r[1] for r in kept.execute("PRAGMA table_info(images)") if r[5]],
           kept.execute("SELECT COUNT(*) FROM images").fetchone()[0]), (['id'], 100))
    kept.close()
check('   at the current schema version',
      conn.execute("SELECT value FROM schema_info WHERE key = 'version'").fetchone()[0],
      str(SCHEMA_VERSION))
migrated.close()

# A gallery fetched again with withMeta=true: its images come with a prompt,
# and name their resources by version alone, or not at all (16 of 20 in one
# version's page). The stored resources, with their names, stay - and the rows
# made from them (the 0.92.8 download fix): a fetch took the record whole and
# dropped them.
def resources_of(image_id):
    record = (db.stored_records([image_id]) or [{}])[0]
    return (record.get('meta') or {}).get('civitaiResources')


NAMED = [{'type': 'Checkpoint', 'name': 'Base XL', 'modelId': 300, 'modelVersionId': 4001, 'modelVersionName': 'v1'},
         {'type': 'LORA', 'name': 'Sea Spray', 'modelId': 301, 'modelVersionId': 4002, 'modelVersionName': 'v2',
          'weight': 0.8}]
def public(image_id, meta):
    return {**made(image_id, None), 'metaPublic': meta, 'metaPublicAt': '2026-12-04T12:00:00Z'}


def resolved_resources(image_id):
    record = (db.filled_records([image_id]) or [{}])[0]
    return (record.get('meta') or {}).get('civitaiResources')


def stored_rows(image_id):
    with db._cursor() as cursor:
        cursor.execute('SELECT version_id, name FROM image_resources WHERE image_id = ? ORDER BY position', (image_id,))
        return [tuple(row) for row in cursor.fetchall()]


db.store_images(first, page=2, images=[made(9201, {'prompt': PROMPT, 'civitaiResources': NAMED})])
db.store_images(first, page=2, images=[public(9201, {'prompt': PROMPT, 'steps': 25})])
raw = (db.stored_records([9201]) or [{}])[0]
check('a public fetch leaves the stored website half whole, its public half beside it',
      (raw.get('meta'), raw.get('metaPublic')), ({'prompt': PROMPT, 'civitaiResources': NAMED}, {'prompt': PROMPT, 'steps': 25}))
check('   read resolved, its resources are the website half\'s', resolved_resources(9201), NAMED)
check('   and their rows stay, with their names', stored_rows(9201), [(4001, 'Base XL'), (4002, 'Sea Spray')])
db.store_images(first, page=2, images=[public(9201, {'prompt': PROMPT, 'civitaiResources': [
    {'type': 'checkpoint', 'modelVersionId': 4001}, {'type': 'lora', 'modelVersionId': 4002, 'weight': 0.6}]})])
check('one naming them by version alone: read resolved, the names kept, its own fields winning',
      resolved_resources(9201), [{**NAMED[0], 'type': 'checkpoint'}, {**NAMED[1], 'type': 'lora', 'weight': 0.6}])
page_meta = next((i.get('meta') for i in db.get_images(first, page=2) if i.get('id') == 9201), None)
check('   and so do the gallery\'s pages', (page_meta or {}).get('civitaiResources'),
      [{**NAMED[0], 'type': 'checkpoint'}, {**NAMED[1], 'type': 'lora', 'weight': 0.6}])
page_rows = next((i.get('meta') for i in db.get_image_page(first, 0, 500) if i.get('id') == 9201), None)
check('   and so does a page of the Model Manager\'s gallery', (page_rows or {}).get('civitaiResources'),
      [{**NAMED[0], 'type': 'checkpoint'}, {**NAMED[1], 'type': 'lora', 'weight': 0.6}])
tile = next((t['image'] for t in db.gallery_images([(9201, first)])), {})
check('   and the Civitai Images tab', (tile.get('meta') or {}).get('civitaiResources'),
      [{**NAMED[0], 'type': 'checkpoint'}, {**NAMED[1], 'type': 'lora', 'weight': 0.6}])
check('   a reader\'s copy holds the resolved meta alone, not the halves',
      sorted(k for k in (db.filled_records([9201]) or [{}])[0] if k.startswith('meta')), ['meta'])
db.store_images(first, page=2, images=[made(9201, None)])
check('a fetch with no public half keeps the stored one', resolved_resources(9201),
      [{**NAMED[0], 'type': 'checkpoint'}, {**NAMED[1], 'type': 'lora', 'weight': 0.6}])
db.store_images(first, page=2, images=[{**made(9202, {'prompt': PROMPT}), 'metaAt': '2026-12-05T00:00:00Z'}])
db.store_images(first, page=2, images=[made(9202, None)])
check('a fetch without a website half keeps the stored one\'s time',
      (db.stored_records([9202]) or [{}])[0].get('metaAt'), '2026-12-05T00:00:00Z')
db.store_images(first, page=2, images=[public(9302, {'prompt': PROMPT, 'civitaiResources': [
    {'type': 'lora', 'modelVersionId': 4002, 'weight': 0.5}]})])
check('an image whose resources only its public half lists: its rows hold them', stored_rows(9302), [(4002, None)])
db.store_images(first, page=2, images=[public(9301, {'prompt': PROMPT, 'sampler': 'DPM++ 2M', 'steps': 30, 'cfgScale': 5})])
check('an image with only a public half: its rows are made from it', settings(9301), ('DPM++ 2M', 30, 5.0))

# An image asked with withMeta=true names its resources as Civitai's public
# meta does - 'checkpoint', 'lora', 'embed' - where the website route's
# mapping named an embedding 'TextualInversion': both are one role.
from model_manager.db.images_ops import resource_rows   # noqa: E402
public = {'meta': {'civitaiResources': [{'type': 'checkpoint', 'modelVersionId': 1},
                                         {'type': 'lora', 'modelVersionId': 2, 'weight': 0.8},
                                         {'type': 'embed', 'modelVersionId': 3, 'weight': 1}]}}
check('an embedding named as the public meta names it is stored as one',
      [row[1] for row in resource_rows(public)], ['checkpoint', 'lora', 'embedding'])

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
