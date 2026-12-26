"""
The image a generation was sent from, as it is kept (#108): the columns v52
adds, what Force sync and a removed copy do to the ids they name, what the
page is told of them, and the search for the generations made before
(repairs/sent_from_match.py). The page's half is tests/js/sent_from_test.mjs, and
where it shows it sent_from_links_test.mjs; a press's, generation_replay_test
and generation_inputs_test.
"""
import contextlib
import io
import os
import shutil
import sqlite3
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path[:0] = [ROOT, os.path.dirname(HERE), HERE]
import webui_stub                                        # noqa: E402
webui_stub.install() if hasattr(webui_stub, 'install') else None
from model_manager.db import migrations                  # noqa: E402
from model_manager.db.database import ModelsDatabase     # noqa: E402
from model_manager.repairs import sent_from_match as match  # noqa: E402

# Windows' console cannot print every letter a failure may hold.
sys.stdout.reconfigure(errors='backslashreplace')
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

# ------------------------------------------- the search: how alike two prompts are
import math                                              # noqa: E402
import random                                            # noqa: E402
SEEN, TOTAL = {'girl': 99, 'hair': 49, 'a': 99, 'lantern': 1}, 99         # how many of 99 prompts have each word
worth = lambda w: (math.log((1 + TOTAL) / (1 + SEEN.get(w, 0))) + 1) ** 2


def cosine(a, b):
    """How alike, worked out pair by pair from the words themselves."""
    a, b = match.words(a), match.words(b)
    return sum(worth(w) for w in a & b) / math.sqrt(sum(map(worth, a)) * sum(map(worth, b))) if a and b else 0.0


def like(yours, civitai, seeded=()):
    matcher = match.Matcher([yours], SEEN, TOTAL)
    matcher.read(1, civitai, seeded)
    return [round(alike, 6) for alike, _ in matcher.found.get(yours, [])]


check('LoRA tags, weights, order, capitals and commas count for nothing',
      like('a (red:1.2) door, <lora:foggy:0.8>, night', 'Night. <lora:other:1> door a red'), [1.0])
check('    Chinese commas and stops too', sorted(match.words('a red door\uff0cnight\u3001sky\u3002')), ['a', 'door', 'night', 'red', 'sky'])
check('a word every prompt has says little, a rare one a lot: "lantern" shared, 80% alike; "girl", not half', (worth('girl'), like('girl lantern', 'hair lantern'), like('girl lantern', 'girl umbrella')),
      (1.0, [round(cosine('girl lantern', 'hair lantern'), 6)], []))
check('    by hand: the two words\' weights are 1 and 4.912', round(worth('lantern') ** .5, 3), 4.912)
check('under half alike: kept only with a seed in common', (like('girl lantern', 'girl umbrella', ['girl lantern']), like('girl lantern', 'girl umbrella', ['another'])), ([round(cosine('girl lantern', 'girl umbrella'), 6)], []))
check('    with not a word in common, not even so', like('girl', 'umbrella', ['girl']), [])
check('a prompt of LoRA tags alone is like none', like('<lora:foggy:0.8>', '<lora:foggy:0.8>', ['<lora:foggy:0.8>']), [])
random.seed(4)
pool = list(SEEN) + [f'w{n}' for n in range(8)]
SEEN.update({f'w{n}': n * 9 for n in range(8)})
texts = [' '.join(random.sample(pool, random.randint(1, 9))) for _ in range(260)]
matcher = match.Matcher(texts[:130], SEEN, TOTAL)
for n, text in enumerate(texts[130:]):
    matcher.read(n, text)
plain = {(t, n): round(cosine(t, u), 6) for t in texts[:130] for n, u in enumerate(texts[130:]) if cosine(t, u) >= .5}
check('it finds what comparing every pair finds, as alike, and no other', {(t, n): round(alike, 6) for t, f in matcher.found.items() for alike, n in f} == plain and 100 < len(plain) < 10000, True)

# -------------------------------------------------- the search: its points
day = lambda n: f'2026-01-{n:02d}T00:00:00.000Z'
KNOWN = {name: {} for name in ('settings_of_generations', 'checkpoints_of_generations', 'checkpoints_of_images', 'negatives_of_generations', 'negatives_of_images')}
NAMED = []
known = types.SimpleNamespace(generations_naming_civitai_images=lambda: list(NAMED), **{name: (lambda ids, held=held: {i: held[i] for i in ids if i in held}) for name, held in KNOWN.items()})
image = lambda n, at=day(1), seed=None, steps=None, cfg=None, width=None, height=None: (at, n, seed, steps, cfg, width, height)
LATE = '2026-02-01T10:00:00Z'


def choose(todo, found, images, seeds=None, **more):
    """What the search picks, for made-up generations and images: {generation: image}."""
    for name, held in KNOWN.items():
        held.clear()
        held.update(more.get(name, {}))
    return match.choose(todo, found, match.dated(images), seeds or {}, known)


def worth_of(points, theirs=image(50), seeds=(), **more):
    """What one thing in common is worth: a match with a prompt that lacks just these points of the 55, and none with a tenth less."""
    alike = lambda short: (55 - points - short) / 60
    return [choose([(1, LATE, 'a')], {'a': [(alike(short), 1)]}, {1: [theirs]}, {1: set(seeds)}, **more).get(1) for short in (0, .1)]


both = lambda yours, civitai: {'checkpoints_of_generations': {1: yours}, 'checkpoints_of_images': {50: civitai}}
mine = lambda *own: {'settings_of_generations': {1: own}}
unwanted = lambda yours, civitai: {'negatives_of_generations': {1: yours}, 'negatives_of_images': {50: civitai}}
MATCH, NO = [50, None], [None, None]
check('the prompt alone: 55 of its 60 points is a match, 54.9 is not', worth_of(0), MATCH)
check('the same seed: 25', (worth_of(25, image(50, seed=777), [9, 777]), worth_of(25, image(50, seed=777), [9])), (MATCH, NO))
check('the same model: 5; its version too: 8; another model: none', [worth_of(p, **both({(8, 4)}, {(v, m)})) for p, v, m in ((5, 9, 4), (8, 8, 4), (5, 3, 2))], [MATCH, MATCH, NO])
check('    two whose models are not known are not of one model', worth_of(5, **both({(18, None)}, {(28, None)})), NO)
check('the same steps: 2; the same CFG: 1', [worth_of(2, image(50, steps=20), **mine(20, 7, 64, 96)), worth_of(1, image(50, cfg=7.0), **mine(20, 7, 64, 96))], [MATCH, MATCH])
check('the same size: 2; its width alone, or its height: none', [worth_of(2, image(50, width=w, height=h), **mine(20, 7, 64, 96)) for w, h in ((64, 96), (64, 64), (96, 96))], [MATCH, NO, NO])
check('a negative prompt that shares three words of four: 2; two of four, or none on one side: none', [worth_of(2, **unwanted('one two three four', t)) for t in ('One, two, three', 'one two', '')] + [worth_of(2, **unwanted('', ''))], [MATCH, NO, NO, NO])
check('what neither side says is nothing in common', [worth_of(p, **mine(None, None, None, None)) for p in (2, 1)], [NO, NO])
check('all of them, the prompt apart: 40, no match', choose([(1, LATE, 'a')], {'a': [(.24, 1)]}, {1: [image(50, seed=777, steps=20, cfg=7, width=64, height=96)]}, {1: {777}},
      **both({(8, 4)}, {(8, 4)}), **mine(20, 7, 64, 96), **unwanted('one', 'one')), {})

window = ' '.join(open(os.path.join(ROOT, 'javascript', 'repairs', 'sent_from_match.mjs'), encoding='utf-8').read().split())
check('the window tells the same points', [part for part in (f'if it has {match.LINE} or more', f'up to {match.PROMPT}:', f'same seed gives {match.SEED}, the same model {match.MODEL}, and {match.VERSION} more for the same version',
      f'Steps, size and negative prompt give {match.STEPS} each, and CFG {match.CFG}.', f'that gives {match.NEAR} more') if part not in window] + [match.STEPS == match.SIZE == match.NEGATIVE, match.NEAR_SECONDS], [True, 1800])

IMAGES = {1: [image(50, day(5), 111), image(60, day(2), 222)], 2: [image(70, day(1), 333)], 5: [image(90, day(9))]}
pick = lambda likes, made=LATE, seeds=(), images=IMAGES: choose([(1, made, 'a')], {'a': likes}, images, {1: set(seeds)}).get(1)
check('the most points, though another is newer', pick([(.95, 5), (1.0, 1)]), 50)
check('    of several, the newest, of one prompt or of two as like', [pick([(1.0, 1)]), pick([(1.0, 1), (1.0, 5)]), pick([(1.0, 5), (1.0, 1)])], [50, 90, 90])
check('a seed in common outweighs a likelier prompt, any image of the batch\'s', [pick([(1.0, 1), (.75, 2)], seeds=s) for s in ([333], [9, 10, 333], [9, 10])], [70, 70, 50])
late = [(1, LATE, 'a'), (2, LATE, 'a'), (3, LATE, 'b'), (4, '2026-01-01T12:00:00Z', 'a')]
check('the very same prompt made again with another seed: the image the seed found; another prompt goes by its own; one made before that image was uploaded too',
      choose(late, {'a': [(1.0, 1), (.93, 2)], 'b': [(1.0, 1)]}, IMAGES, {1: {222}, 2: {5}, 3: {6}}), {1: 60, 2: 60, 3: 50, 4: 70})
check('    its own seed first, where two were sent with one prompt', choose([(1, LATE, 'a'), (2, LATE, 'a')], {'a': [(1.0, 1)]}, IMAGES, {1: {111}, 2: {222}}), {1: 50, 2: 60})

# Sent once, and its prompt changed from one generation to the next.
near = lambda minutes, other='b', alike=.76: choose([(1, '2026-02-01T10:00:00Z', 'a'), (2, f'2026-02-01T{10 + minutes // 60:02d}:{minutes % 60:02d}:00Z', other)], {'a': [(alike, 1)], 'b': [(1.0, 1)]}, IMAGES).get(1)
check('another prompt\'s generation half an hour away at most points to that Civitai prompt: 10', [near(30), near(31), near(30, alike=.749)], [50, None, None])
check('    one before it as one after it', choose([(1, '2026-02-01T10:30:00Z', 'a'), (2, '2026-02-01T10:00:00Z', 'b')], {'a': [(.76, 1)], 'b': [(1.0, 1)]}, IMAGES), {1: 50, 2: 50})
check('    itself, or one of the same prompt, does not', (pick([(.76, 1)]), choose([(1, LATE, 'a'), (2, LATE, 'a')], {'a': [(.76, 1)]}, IMAGES)), (None, {}))
check('    nor one that has a match by such points alone', choose([(n, f'2026-02-01T10:{at}:00Z', t) for n, at, t in ((1, '00', 'b'), (2, '20', 'a'), (3, '40', 'c'))], {'b': [(1.0, 1)], 'a': [(.76, 1)], 'c': [(.76, 1)]}, IMAGES), {1: 50, 2: 50})
rest = {**both({(8, 4)}, {(8, 4)}), **unwanted('one', 'one')}
beside = [(1, LATE, 'a'), (2, LATE, 'b')]
check('    with the model, its version and the negative prompt: 20 between them', [choose(beside, {'a': [(alike, 1)], 'b': [(1.0, 1)]}, {1: [image(50)]}, **rest).get(1) for alike in (35 / 60, 34.9 / 60)], [50, None])
check('    and over an image whose prompt alone is a match, with as much and one point more', [choose(beside, {'a': [(1.0, 5), (alike, 1)], 'b': [(1.0, 1)]}, {1: [image(50)], 5: IMAGES[5]}, **rest).get(1) for alike in (39.9 / 60, 40.1 / 60)], [90, 50])
NAMED.append(('2026-02-01T10:10:00Z', 'b', 60))
check('    one that names an image already does; an image not among the alike says nothing', (pick([(.76, 1)]), NAMED.append(('2026-02-01T10:10:00Z', 'b', 4)) or NAMED.pop(0) and pick([(.76, 1)])), (50, None))
NAMED.clear()
os.environ['TZ'] = 'UTC'
zone = lambda text, local=True: (lambda m: m and m.strftime('%m-%d %H:%M'))(match._moment(text, local))
check('one uploaded after it was made is left out, a minute before is not',
      [pick([(1.0, 1), (.95, 2)], made) for made in ('2026-01-02T00:01:00Z', '2026-01-01T23:59:00Z')], [60, 70])
check('    with none before it, none', pick([(1.0, 1)], '2025-12-20T12:00:00Z'), None)
check('dates in every shape stored, as UTC: Civitai\'s, one with its zone, one with no colon in it, none, no date',
      [zone('2026-01-02T03:04:05.678Z', False), zone('2026-01-02T03:04:05-05:00'), zone('2026-01-02T03:04:05+0530'), zone('2026-01-02T03:04Z', False), zone('', False), zone('soon')],
      ['01-02 03:04', '01-02 08:04', '01-01 21:34', '01-02 03:04', None, None])
import datetime as real_dates                            # noqa: E402
check('    a generation\'s own time is this computer\'s',
      match._moment('2026-07-02T03:04:05', True), real_dates.datetime(2026, 7, 2, 3, 4, 5).astimezone(real_dates.timezone.utc))
IMAGES[3], IMAGES[4] = [image(79, None), image(80, None), image(78, None)], [image(83, None), image(82, day(20))]
check('an image with no date counts as the oldest', [pick([(1.0, 3)]), pick([(1.0, 4)])], [80, 82])

with contextlib.redirect_stdout(io.StringIO()):
    lib = ModelsDatabase(WORK, custom_db_path=os.path.join(WORK, 'search.db'))
raw = lib._get_connection()
ids = lib.record_generations([generation(['1.png', '1b.png'], 'a red door, <lora:foggy:0.8>, night sky', synced=False), generation(['2.png'], 'nothing like it at all'),
                              generation(['3.png'], 'a red door, night sky', synced=False, sent_from='generation_image', sent_image_id=1)])
check('a new library notes no last one: the search reads only what Sync images added',
      ([(g, count) for g, _, _, count in lib.generations_naming_no_image()], raw.execute("SELECT value FROM schema_info WHERE key = 'sent_from_since'").fetchone()), ([(ids[1], 1)], None))
raw.execute("INSERT INTO schema_info (key, value) VALUES ('sent_from_since', ?)", (str(ids[-1]),))
raw.commit()
later = lib.record_generations([generation(['4.png'], 'a red door, night sky', synced=False), generation(['5.png'], 'a red door, night sky')])
lib.record_generations([generation(['6.png', '6b.png'], None), generation(['7.png'], None, synced=False)])       # no prompt: a synced batch of two; one recorded since
raw.execute("INSERT INTO image_prompts (id, text, grouped_as, length) VALUES (1, 'A red door, night sky', 1, 21)")
raw.execute("INSERT INTO image_prompts (id, text, grouped_as, length) VALUES (2, 'a red door, <lora:foggy:0.8>, night sky', 2, 39)")
raw.execute("INSERT INTO images (id, prompt_id, negative_id, created_at) VALUES (900, 1, 2, '2026-01-01T00:00:00.000Z'), (899, 1, NULL, '2025-12-30T00:00:00.000Z'), (898, NULL, NULL, '2025-12-30T00:00:00.000Z')")
raw.commit()


state = lambda: [tuple(raw.execute('SELECT sent_from, sent_image_id FROM generations WHERE id = ?', (g,)).fetchone()) for g in ids + later]
NONE = (None, None)
cut = match.Search()
cut.cancel()
match.run(cut, lib)
check('cancelled: nothing written', (cut.progress.state, state()), ('cancelled', [NONE, NONE, ('generation_image', 1), NONE, NONE]))
# A generation of your own runs as it starts: waited for, half a second at a time.
looks, match.LOOK_SECONDS = [], 0.001
real_job, match.current_job = match.current_job, lambda: looks.append(1) or (len(looks) < 4 and 'task(mine)')
job = match.Search()
seen_waiting = []
real_sleep, match.time.sleep = match.time.sleep, lambda s: seen_waiting.append((s, job.progress.waiting, job.progress.done))
match.run(job, lib)
match.time.sleep, match.current_job = real_sleep, real_job
waited = match.Search()
waited.cancelled = lambda: len(waits) >= 2
waits = []
match.current_job, match.time.sleep = (lambda: 'task(mine)'), (lambda s: waits.append(s) if len(waits) < 9 else 1 / 0)
try:
    match.run(waited, lib)
except ZeroDivisionError:
    pass
match.time.sleep, match.current_job = real_sleep, real_job
check('cancelled as it waits: ended at once', (waited.progress.state, waited.progress.waiting, len(waits)), ('cancelled', False, 2))
check('it waits for a generation of yours, reading nothing meanwhile, and then goes on',
      seen_waiting, [(0.001, True, 0)] * 3 + [(0.01, False, 2)] * 2)
check('run: the older one like it, and one Sync images added, name the image; one that named another, and one recorded since, are left',
      state(), [('civitai_image', 900), NONE, ('generation_image', 1), NONE, ('civitai_image', 900)])
check('    and says how far it got, all in images: Civitai\'s that have a prompt, and yours, two of them one batch\'s', {k: v for k, v in job.progress.to_dict().items() if k not in ('started', 'finished')},
      {'state': 'done', 'waiting': False, 'step': 2, 'done': 2, 'total': 2, 'images': 4, 'left_out': 2, 'named': 3, 'error': None})
check('written over none: one named meanwhile keeps its own', (lib.name_sent_images([(901, ids[2])]), state()[2]), ([], ('generation_image', 1)))
again = match.Search()
match.run(again, lib)
check('run again: nothing more to name', (again.progress.images, again.progress.named), (1, 0))

# What the search reads of each side, from the tables themselves.
raw.execute("INSERT INTO models (id, name, type) VALUES (4, 'm', 'Checkpoint'), (6, 'l', 'LORA')")
raw.execute("INSERT INTO versions (id, model_id, version_name) VALUES (8, 4, 'v'), (9, 6, 'w')")
raw.execute("INSERT INTO files (file_path, file_name, version_id) VALUES ('C:/m/own.safetensors', 'own', 8)")
raw.execute("INSERT INTO resource_hashes (hash, version_id, model_id, checked_at) VALUES ('0123abcdef', 18, 4, 'x'), ('00000000ff', NULL, NULL, 'x')")
raw.execute("INSERT INTO generation_resources (image_id, generation_id, role, position, name, file_path) VALUES (1, ?, 'checkpoint', 0, 'own', 'C:/m/own.safetensors'), (1, ?, 'lora', 0, 'own', 'C:/m/own.safetensors')", (ids[0], ids[1]))
raw.execute("UPDATE generation_details SET checkpoint_hash = CASE generation_id WHEN ? THEN '0123ABCDEF' ELSE '00000000ff' END WHERE generation_id IN (?, ?)", (ids[2], ids[2], ids[1]))
raw.execute("INSERT INTO image_params (image_id, seed, steps, cfg, width, height) VALUES (900, 77, 20, 7.5, 64, 96)")
raw.execute("UPDATE images SET width = 640, height = 960 WHERE id IN (899, 900)")
raw.execute("INSERT OR REPLACE INTO generation_params (generation_id, steps, cfg, width, height) VALUES (?, 9, 1.5, 32, 48)", (ids[0],))
raw.execute("INSERT INTO generation_prompts (id, text, grouped_as) VALUES (700, 'blurry', 700)")
raw.execute("UPDATE generations SET negative_id = 700 WHERE id = ?", (ids[0],))
raw.execute("INSERT INTO image_resources (image_id, position, role, version_id, model_id) VALUES (900, 0, 'checkpoint', 28, 5), (900, 1, 'lora', 9, 6)")
raw.execute("INSERT INTO image_galleries (version_id, image_id, page) VALUES (8, 900, 0), (9, 900, 0)")
raw.execute("UPDATE generation_images SET seed = 0 WHERE generation_id = ?", (ids[0],))
raw.execute("UPDATE generation_images SET seed = 77 WHERE generation_id = ?", (ids[1],))
raw.commit()
check('a generation\'s checkpoint, by its file or its hash; a LoRA is none', lib.checkpoints_of_generations(ids), {ids[0]: {(8, 4)}, ids[2]: {(18, 4)}})
check('the prompts read: those an image has, with how many; not one that is only a negative prompt', lib.civitai_prompts_after(0, 10), [(1, 'A red door, night sky', 2)])
check('a Civitai image\'s checkpoints: the one it names, and the one whose gallery shows it', lib.checkpoints_of_images([900, 901]), {900: {(28, 5), (8, 4)}})
check('the seeds of a generation; 0 is none', lib.seeds_of_generations(ids[:2]), {ids[1]: {77}})
check('an image\'s seed, steps, CFG and size: the size it was made at, else the file\'s', lib.images_of_prompts([1]), {1: [('2025-12-30T00:00:00.000Z', 899, None, None, None, 640, 960), ('2026-01-01T00:00:00.000Z', 900, 77, 20, 7.5, 64, 96)]})
check('a generation\'s steps, CFG and size', lib.settings_of_generations([ids[0]]), {ids[0]: (9, 1.5, 32, 48)})
check('the negative prompts, of those that have one', (lib.negatives_of_generations(ids[:2]), lib.negatives_of_images([899, 900])), ({ids[0]: 'blurry'}, {900: 'a red door, <lora:foggy:0.8>, night sky'}))
check('the generations that name a Civitai image, and no other', lib.generations_naming_civitai_images(), [('2026-12-01T10:00:00', 'a red door, <lora:foggy:0.8>, night sky', 900), ('2026-12-01T10:00:00', 'a red door, night sky', 900)])

# The images of the prompts alike are asked for part by part: by the end, a prompt's number can be another's.
asked = []
parts = {0: [(1, 'a red door', 1), (2, 'b', 1)], 2: [(3, 'a red door', 1)], 3: []}
stand_in = types.SimpleNamespace(generations_naming_no_image=lambda: [(5, '2026-02-01T10:00:00', 'a red door', 1)], civitai_images_with_prompt=lambda: 3, generation_images_left_out=lambda: 0,
    civitai_prompts_after=lambda last, n: asked.append(('part', last)) or parts[last], name_sent_images=lambda named: asked.append(named) or [g for _, g in named],
    images_of_prompts=lambda ids: asked.append(('images', list(ids))) or {i: [('2026-01-01T00:00:00Z', 100 + i, None, None, None, None, None)] for i in ids},
    generations_naming_civitai_images=lambda: [], **{name: lambda ids: {} for name in ['seeds_of_generations', *KNOWN]}, set_info=lambda key, value: asked.append(key))
match.run(match.Search(), stand_in)
check('read through once for its words, then again to compare, each part\'s images asked for before the next is read; that it ran is kept last', asked,
      [('part', 0), ('part', 2), ('part', 3), ('part', 0), ('images', [1, 2]), ('part', 2), ('images', [3]), ('part', 3), [(103, 5)], 'sent_from_searched'])

# A word's rarity is counted over the prompts, once each however many images have it. And a
# prompt under half alike is still compared where an image of it has the generation's seed.
told, real_matcher = [], match.Matcher
match.Matcher = lambda texts, seen, total: told.append((dict(sorted(seen.items())), total)) or real_matcher(texts, seen, total)
prompts = [(1, 'red red door', 5), (2, 'red kite', 1), (3, 'blue kite', 1)]
seeded = types.SimpleNamespace(**{**vars(stand_in), 'generations_naming_no_image': lambda: [(5, LATE, 'red sea', 1), (6, LATE, 'blue sky', 1)],
    'civitai_prompts_after': lambda last, n: [] if last else prompts, 'seeds_of_generations': lambda ids: {5: {777777}, 6: {888888}},
    'images_of_prompts': lambda ids: {i: [('2026-01-01T00:00:00Z', 100 + i, 777777, 20, 7, 64, 96)] for i in ids}, 'settings_of_generations': lambda ids: {i: (20, 7, 64, 96) for i in ids},
    'checkpoints_of_generations': lambda ids: {i: {(8, 4)} for i in ids}, 'checkpoints_of_images': lambda ids: {i: {(8, 4)} for i in ids}})
asked.clear()
match.run(match.Search(), seeded)
match.Matcher = real_matcher
check('how rare each word is: over the prompts, once each', told, [({'blue': 1, 'door': 1, 'kite': 2, 'red': 2}, 3)])
SEEN, TOTAL = told[0]
check('a prompt under half alike is taken with its seed, model and settings; with another seed it is not', ([c for c in (cosine('red sea', 'red kite'), cosine('blue sky', 'blue kite')) if not .29 < c < .5], asked), ([], [[(102, 5)], 'sent_from_searched']))


# To its end: what it reads part by part, the choice, then the writing. A
# cancel at each step before the writing leaves all as it was, and a
# generation begun at each is waited for.
STEPS = ('1: part 0', '1: part 2', '1: part 3', '2: part 0', '2: part 2', '2: part 3', 'choosing')


def walk(at, does):
    """The search over those parts, `does` done as it reaches `at`: what it asked, and how it ended."""
    asked.clear()
    search = match.Search()
    reach = lambda step, answer: (does(search) if step == at else None, asked.append(step), answer)[2]
    walked = types.SimpleNamespace(**{**vars(stand_in), 'civitai_prompts_after': lambda last, n: reach(f'{search.progress.step}: part {last}', parts[last]),
        'images_of_prompts': lambda ids: {i: [('2026-01-01T00:00:00Z', 100 + i, None, None, None, None, None)] for i in ids}, 'settings_of_generations': lambda ids: reach('choosing', {}),
        'name_sent_images': lambda named: asked.append('written') or [g for _, g in named]})
    match.run(search, walked)
    return [step for step in asked if step != 'sent_from_searched'], search.progress.state


check('a cancel at any step before it writes: nothing written',
      [walk(step, lambda search: search.cancel()) for step in STEPS], [(list(STEPS[:n + 1]), 'cancelled') for n in range(7)])
runs, naps = [], []
match.current_job, match.time.sleep = (lambda: runs.pop() if runs else None), (lambda s: naps.append(s) if s == match.LOOK_SECONDS else None)
check('a generation begun at any step: waited for before the next',
      [(naps.clear(), runs.clear(), walk(step, lambda search: runs.extend(['task(mine)'] * 3)), len(naps))[2:] for step in STEPS], [((list(STEPS) + ['written'], 'done'), 3)] * 7)
match.time.sleep, match.current_job = real_sleep, real_job
# More than any one read or write takes: each of 1,100 has a prompt, and an image with its seed and a newer one without.
with contextlib.redirect_stdout(io.StringIO()):
    many = ModelsDatabase(WORK, custom_db_path=os.path.join(WORK, 'many.db'))
lots = many._get_connection()
text = lambda n: f'door{n} sky{n} sea{n}'
several = many.record_generations([generation([f'{n}.png'], text(n)) for n in range(1100)])
lots.executemany('UPDATE generation_images SET seed = ? WHERE generation_id = ?', [(500000 + n, g) for n, g in enumerate(several)])
lots.executemany("INSERT INTO image_prompts (id, text, grouped_as, length) VALUES (?, ?, ?, 20)", [(n + 1, text(n), n + 1) for n in range(1100)])
lots.executemany("INSERT INTO images (id, prompt_id, created_at) VALUES (?, ?, ?)", [(base + n, n + 1, f'2026-01-0{day}T00:00:00.000Z') for base, day in ((10000, 1), (20000, 2)) for n in range(1100)])
lots.executemany("INSERT INTO image_params (image_id, seed) VALUES (?, ?)", [(10000 + n, 500000 + n) for n in range(1100)])
lots.commit()
search = match.Search()
match.run(search, many)
check('1,100 at once: each its own image, by its seed, and all counted',
      ([(tuple(r)[0] or 0) - 10000 for r in lots.execute('SELECT sent_image_id FROM generations ORDER BY id')] == list(range(1100)), search.progress.named), (True, 1100))
# A seed typed by hand is many an image's by chance: these of 100,000 and less count for nothing.
lots.execute("UPDATE generations SET sent_from = NULL, sent_image_id = NULL")
lots.executemany('UPDATE generation_images SET seed = ? WHERE generation_id = ?', [(n + 99000, g) for n, g in enumerate(several)])
lots.execute('UPDATE image_params SET seed = seed - 401000')
lots.commit()
with contextlib.redirect_stdout(io.StringIO()):
    match.run(match.Search(), many)
check('    a seed of 100,000 or less counts for nothing: the newer image; one over it as before',
      [(tuple(r)[0] or 0) - (10000 if n > 1000 else 20000) for n, r in enumerate(lots.execute('SELECT sent_image_id FROM generations ORDER BY id'))] == list(range(1100)), True)
many.close()

# As one of the long jobs: a second start joins the first, and a cancel is told to it.
from model_manager.jobs import jobs                                  # noqa: E402
import threading                                         # noqa: E402
gate, reading = threading.Event(), threading.Event()
stand_in.civitai_prompts_after = lambda last, n: reading.set() or gate.wait(20) and parts[last]
asked.clear()
check('nothing run yet', match.progress(), {'state': 'idle'})
ran = [match.start(stand_in)['state'], reading.wait(20), match.start(stand_in)['state']]
one = jobs.service(match.KIND)
told_of = match.cancel()['state']
gate.set()
jobs.join(20)
check('started, and joined by a second press; cancelled: ended so, nothing written',
      (ran, jobs.service(match.KIND) is one, told_of, match.progress()['state'], asked), (['running', True, 'running'], True, 'running', 'cancelled', []))
stand_in.civitai_images_with_prompt = lambda: 1 / 0
match.start(stand_in)
jobs.join(20)
check('one that fails says why', [match.progress().get(k) for k in ('state', 'error', 'named')], ['failed', 'division by zero', 0])
jobs.reset()

# ------------------------------------------------- where it is offered
from model_manager import release_notes, repairs         # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
with contextlib.redirect_stdout(io.StringIO()):
    small = ModelsDatabase(WORK, custom_db_path=os.path.join(WORK, 'small.db'))
bare = small._get_connection()
asks = lambda: (match.needed(small), 'sent_from_match' in repairs.needed(small), release_notes._holds('unsearched_generations'))
dbmod._db_instance = small
check('a new library: offered nowhere', asks(), (0, False, False))
small.record_generations([generation(['7.png'], 'a red door, night sky')])
check('generations Sync images added, and no Civitai images: nowhere', (asks(), 'sent-from-search-0-113-4' in [n['id'] for n in release_notes.notes_for(small, 'generations')]), ((0, False, False), False))
bare.execute("INSERT INTO image_prompts (id, text, grouped_as, length) VALUES (1, 'a red door, night sky', 1, 21)")
bare.execute("INSERT INTO images (id, prompt_id, created_at) VALUES (900, 1, '2026-01-01T00:00:00.000Z')")
bare.commit()
check('with one to look through: the line and the note', asks(), (1, True, True))
noted = lambda: 'sent-from-search-0-113-4' in [n['id'] for n in release_notes.notes_for(small, 'generations')]
check('    the note in the Generations tab', noted(), True)
from modules import shared                               # noqa: E402
shared.opts.model_manager_record_generations = False
check('    the Generations tab off: neither', (asks()[1:], noted()), ((False, False), False))
shared.opts.model_manager_record_generations = True
bare.execute("UPDATE generations SET source_id = NULL")
bare.commit()
check('one recorded since: nowhere', asks(), (0, False, False))
bare.execute("INSERT INTO schema_info (key, value) VALUES ('sent_from_since', '1')")
bare.commit()
check('    one recorded before: both', asks(), (1, True, True))
small.record_generations([generation(['8.png'], 'nothing like it at all')])
app = FastAPI()
repairs.sent_from_match.register(app, __import__('model_manager.api.common', fromlist=['common']))
client = TestClient(app)
ROUTE = '/model-manager/repairs/sent-from-match'
check('asked first: something to look for, never run', client.get(ROUTE).json(), {'success': True, 'needed': True, 'searched': None, 'search': {'state': 'idle'}})
pressed = client.post(ROUTE + '/start').json()
jobs.join(20)
after = client.get(ROUTE).json()
check('Find pressed: it runs, and says what it named and when', (pressed['success'], after['search']['state'], after['search'].get('named'), (after['searched'] or {}).get('images'), bool(re.match(r'20\d\d-\d\d-\d\dT[\d:]+\+00:00$', (after['searched'] or {}).get('at', '')))),
      (True, 'done', 1, 1, True))
check('    run once, one left unmatched: the line stays, the note does not', asks(), (1, True, False))
check('    nor in the Generations tab', noted(), False)
gate.clear(); reading.clear()
held_read, small.civitai_prompts_after = small.civitai_prompts_after, lambda last, n: reading.set() or gate.wait(20) and []
client.post(ROUTE + '/start')
running_now = (reading.wait(20), client.get(ROUTE).json()['search']['state'])
client.post(ROUTE + '/cancel')
small.civitai_prompts_after = lambda last, n: [(1, 'a red door, night sky', 1)]
gate.set()
jobs.join(20)
check('Cancel pressed: the run asked to stop', (running_now, jobs.service(match.KIND).cancelled()), ((True, 'running'), True))
small.civitai_prompts_after = held_read
bare.execute("UPDATE generations SET sent_from = 'civitai_image', sent_image_id = 1")
bare.commit()
check('    with every one named: nowhere', asks(), (0, False, False))
small.set_info(match.SEARCHED_KEY, 'not what it writes')
check('what it cannot read of its last run: never run', client.get(ROUTE).json().get('searched', 'no answer'), None)
small.set_info(match.SEARCHED_KEY, None)
check('    none at all: the same', client.get(ROUTE).json().get('searched', 'no answer'), None)
jobs.reset()
small.close()

for library in (db, lib):
    library.close()
shutil.rmtree(WORK, ignore_errors=True)
print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
