"""
The image a generation was sent from, as it is kept (#108): the columns v52
adds, what Force sync and a removed copy do to the ids they name, and what
the page is told of them. The page's half is tests/js/sent_from_test.mjs, and
where it shows it sent_from_links_test.mjs; a press's, generation_replay_test
and generation_inputs_test.
"""
import contextlib
import io
import os
import shutil
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path[:0] = [ROOT, os.path.dirname(HERE), HERE]
import webui_stub                                        # noqa: E402
webui_stub.install() if hasattr(webui_stub, 'install') else None
from model_manager.db import migrations                  # noqa: E402
from model_manager.db.database import ModelsDatabase     # noqa: E402

WORK = os.path.join(ROOT, 'tests', 'work', 'sent_from')
shutil.rmtree(WORK, ignore_errors=True)
os.makedirs(WORK)
fails = []


def stopped(kind, error, trace):
    """What failed before a crash is said with it."""
    print('\n'.join('FAIL ' + f for f in fails + [f'the suite stopped: {kind.__name__}: {error}']), flush=True)
    os._exit(1)


sys.excepthook = stopped


def check(what, got, want):
    if repr(got) != repr(want):
        fails.append(f'{what}\n   got  {got!r}\n   want {want!r}')


# ------------------------------------------------------------ v51 to v52
old = os.path.join(WORK, 'v51.db')
raw = sqlite3.connect(old)
raw.row_factory = sqlite3.Row
raw.execute('CREATE TABLE schema_info (key TEXT PRIMARY KEY, value TEXT)')
with contextlib.redirect_stdout(io.StringIO()):
    migrations.run_migrations(raw.cursor(), 0, 51, old, WORK)
for n in (3, 7):
    raw.execute("INSERT INTO generations (id, created_at, mode, image_count) VALUES (?, '2026-12-01T10:00:00', 'txt2img', 1)", (n,))
raw.commit()
before = [tuple(r) for r in raw.execute('SELECT * FROM generations ORDER BY id')]
for time_run in ('first', 'again'):
    with contextlib.redirect_stdout(io.StringIO()):
        migrations._migrate_to_v52(raw.cursor())
    raw.commit()
    cols = {t: [r[1] for r in raw.execute(f'PRAGMA table_info({t})')][-2:] for t in ('generations', 'tasks')}
    check(f'v52, run {time_run}: two columns on generations and on tasks', cols,
          {'generations': ['sent_from', 'sent_image_id'], 'tasks': ['sent_from', 'sent_image_id']})
    check(f'    every row as it was, naming none, run {time_run}', [tuple(r) for r in raw.execute('SELECT * FROM generations ORDER BY id')],
          [r + (None, None) for r in before])
    check(f'    the last generation made before noted, run {time_run}',
          raw.execute("SELECT value FROM schema_info WHERE key = 'sent_from_since'").fetchone()[0], '7')
    raw.execute("INSERT INTO generations (id, created_at, mode, image_count) VALUES (9, '2026-12-26T10:00:00', 'txt2img', 1)") if time_run == 'first' else None
    raw.commit() or raw.execute('DELETE FROM generations WHERE id = 99')
    before = before + [(9, '2026-12-26T10:00:00', 'txt2img') + before[0][3:]] if time_run == 'first' else before
plan = ' '.join(r[3] for r in raw.execute("EXPLAIN QUERY PLAN SELECT id FROM generations WHERE sent_from = 'civitai_image' AND sent_image_id = 5"))
check('one index finds the generations sent from an image', 'idx_generations_sent' in plan and 'sent_image_id=?' in plan, True)
raw.close()

# The original Forge's SQLite, 3.37.2, refuses a HAVING with no GROUP BY, which Neo's takes: the suites run under Neo's alone.
import re                                                # noqa: E402
with open(os.path.join(ROOT, 'model_manager', 'db', 'migrations.py'), encoding='utf-8') as f:
    step = f.read().split('def _migrate_to_v52', 1)[1].split('\ndef ', 1)[0]
check('v52 asks nothing the original Forge\'s SQLite refuses', re.findall(r'\bHAVING\b', step), [])

# ------------------------------------------------ a library of your images
with contextlib.redirect_stdout(io.StringIO()):
    db = ModelsDatabase(WORK, custom_db_path=os.path.join(WORK, 'models.db'))
connection = db._get_connection()
source = db.image_source_id('C:/out')


def generation(paths, prompt='a cat', made='2026-12-01T10:00:00', synced=True, **more):
    row = {'created_at': made, 'mode': 'txt2img', 'image_count': len(paths), 'prompt': prompt, 'prompt_nsfw_level': 1,
           **({'source_id': source} if synced else {}), **more}
    return row, [{'position': n, 'iteration': 0, 'path': p, 'prompt': prompt, 'prompt_nsfw_level': 1, 'infotext': prompt}
                 for n, p in enumerate(paths)], [[] for _ in paths]


image_id = lambda path: (connection.execute('SELECT id FROM generation_images WHERE path = ?', (path,)).fetchone() or [None])[0]
sent = lambda gid: tuple(connection.execute('SELECT sent_from, sent_image_id FROM generations WHERE id = ?', (gid,)).fetchone())
A, B, C = 'C:/out/a.png', 'C:/out/b.png', 'C:/out/c.png'
db.record_generations([generation([A, B]), generation([C])])
first = {p: image_id(p) for p in (A, B, C)}
made_from = {p: db.record_generations([generation([f'C:/new/{n}.png'], synced=False, sent_from='generation_image', sent_image_id=first[p])])[0]
             for n, p in enumerate((A, B, C))}
civitai = db.record_generations([generation(['C:/new/9.png'], synced=False, sent_from='civitai_image', sent_image_id=first[A])])[0]
task = db.add_task({'install': 'x', 'mode': 'txt2img', 'inputs': {}, 'sent_from': 'generation_image', 'sent_image_id': first[B]})
db.replace_synced_generations([generation([A.replace('a.png', 'A.png'), B])])
now = {A: image_id('C:/out/A.png'), B: image_id(B)}
check('Force sync gives them new numbers', now[A] != first[A] and now[B] != first[B], True)
check('    what was sent from each names the new one, its path in other capitals too',
      [sent(made_from[p]) for p in (A, B)], [('generation_image', now[A]), ('generation_image', now[B])])
check('    a queued task too', db.get_task(task)['sent_image_id'], now[B])
check('    a Civitai image of the same number is not one of them', sent(civitai), ('civitai_image', first[A]))
check('    nor is one it did not write again', sent(made_from[C]), ('generation_image', first[C]))
# What the search wrote on a synced generation itself: kept, by its images' paths, where they agree.
twice = ['C:/out/m1.png', 'C:/out/m2.png']
found = db.record_generations([generation(twice, sent_from='civitai_image', sent_image_id=900), generation(['C:/out/n1.png'], sent_from='civitai_image', sent_image_id=901),
                               generation(['C:/out/n2.png'], sent_from='civitai_image', sent_image_id=902), generation(['C:/out/o.png'])])
again = db.replace_synced_generations([generation([twice[0].upper(), twice[1]]), generation(['C:/out/n1.png', 'C:/out/n2.png']), generation(['C:/out/o.png'])])
check('read again: one the search named keeps its image; two joined that named two, none; one that named none, none',
      [sent(g) for g in again], [('civitai_image', 900), (None, None), (None, None)])
copy = db.record_generations([generation(['D:/link/b.png'])])[0]
copy_image = image_id('D:/link/b.png')
from_copy = db.record_generations([generation(['C:/new/5.png'], synced=False, sent_from='generation_image', sent_image_id=copy_image)])[0]
db.drop_synced_copies([(copy_image, now[B])])
check('a copy removed: what was sent from it names the image kept', sent(from_copy), ('generation_image', now[B]))
db.delete_generation_image(first[C])
db.record_generations([generation(['C:/out/later.png'])])
check('an image deleted: its number is given to no other', image_id('C:/out/later.png') > first[C] and sent(made_from[C]),
      ('generation_image', first[C]))

# One recorded twice by an earlier version (#241): the early copy removed, its images' names moved to the one kept.
from model_manager.repairs import recorded_twice                     # noqa: E402
early, kept = (db.record_generations([generation(['C:/new/twice.png'], synced=False, **more)])[0]
               for more in ({'sent_from': 'civitai_image', 'sent_image_id': 77}, {}))
images_of = lambda g: [r[0] for r in connection.execute('SELECT id FROM generation_images WHERE generation_id = ?', (g,))]
from_early = db.record_generations([generation(['C:/new/t.png'], synced=False, sent_from='generation_image', sent_image_id=images_of(early)[0])])[0]
with db._cursor() as cursor:
    recorded_twice._carry_sent(cursor, db._generations, early, kept)
check('recorded twice: what was sent from the early copy names the kept one\'s image, and that takes the early one\'s own',
      (sent(from_early), sent(kept)), (('generation_image', images_of(kept)[0]), ('civitai_image', 77)))

# ------------------------------------------ as the page is told of them
from fastapi import FastAPI                                          # noqa: E402
from fastapi.testclient import TestClient                            # noqa: E402
from model_manager.api import generations as told                    # noqa: E402
connection.execute("INSERT INTO models (id, name, type) VALUES (3, 'm', 'Checkpoint')")
connection.execute("INSERT INTO versions (id, model_id, version_name) VALUES (7, 3, 'here'), (8, 3, 'not here')")
connection.execute("INSERT INTO files (file_path, file_name, version_id) VALUES ('C:/m/a.safetensors', 'a', 7)")
connection.execute("INSERT INTO image_galleries (version_id, image_id, page) VALUES (7, 4101, 0), (8, 4101, 0), (8, 4102, 0)")
OUT = 'C:/made/'
rows = [generation([OUT + '0.png', OUT + '00.png'], synced=False, sent_from='civitai_image', sent_image_id=4101),
        generation([OUT + '1.png'], synced=False, sent_from='civitai_image', sent_image_id=4102),
        generation([OUT + '2.png'], synced=False, sent_from='civitai_image', sent_image_id=4103),
        generation([OUT + '3.png'], synced=False, sent_from='generation_image', sent_image_id=now[B]),
        generation([OUT + '4.png'], synced=False, sent_from='generation_image', sent_image_id=first[C]),
        generation([OUT + '5.png'], synced=False)]
made = db.record_generations(rows)
for g in made:
    connection.execute("INSERT INTO generation_resources (image_id, generation_id, role, position, name, file_path) "
                       "SELECT id, generation_id, 'checkpoint', 0, 'a', 'C:/m/a.safetensors' FROM generation_images WHERE generation_id = ?", (g,))
connection.commit()
WANT = [{'kind': 'civitai_image', 'image': 4101, 'shown': True}, {'kind': 'civitai_image', 'image': 4102, 'shown': False},
        {'kind': 'civitai_image', 'image': 4103, 'shown': False}, {'kind': 'generation_image', 'image': now[B], 'name': 'b.png'},
        {'kind': 'generation_image', 'image': first[C], 'name': None}, 'no word']
check('each: a Civitai image in a gallery here, one in a gallery of a version not here, one in none; one of yours, one deleted; none',
      [told._sent_views(db, made).get(g, 'no word') for g in made], WANT)
by_generation = lambda images: [next((i.get('sent_from', 'no word') for i in images if i['generation_id'] == g), 'no image') for g in made]
tiles = told.browse_page(db, 'all', 1)['tiles']
check('    on the Generations tab\'s tiles', by_generation([i for tile in tiles for i in tile['images']]), WANT)
check('    on each image of a batch', [i.get('sent_from') for tile in tiles for i in tile['images'] if i['generation_id'] == made[0]], [WANT[0]] * 2)
grouped = [tile for tile in told.browse_page(db, 'all', 1, group='model')['tiles'] if tile['kind'] == 'group']
check('    on a group\'s, each image its own', all(i.get('sent_from', 'no word') == WANT[made.index(i['generation_id'])] for tile in grouped for i in tile['images'] if i['generation_id'] in made)
      and any(len({i['generation_id'] for i in tile['images']}) > 2 for tile in grouped), True)
check('    in a model\'s Your generations', by_generation([i for card in told.generation_page(db, 'C:/m/a.safetensors', 'all', False)['generations'] for i in card['images']]), WANT)
app = FastAPI()
told.get_models_db = lambda: db
told.register(app)
shown = TestClient(app).get(f'/model-manager/generations/{made[0]}/images?nsfw_images=all').json()
check('    and where every image of a batch is asked for', [i.get('sent_from') for i in shown.get('images', [shown])], [WANT[0]] * 2)
statements = []
connection.set_trace_callback(statements.append)
told._sent_views(db, made)
connection.set_trace_callback(None)
check('read once each for a page: the generations, the Civitai images, yours', len([s for s in statements if s.lstrip().startswith('SELECT')]), 3)

db.close()
shutil.rmtree(WORK, ignore_errors=True)
print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
