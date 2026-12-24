"""
The names the settings' table of stand-ins is filled with (#507): `GET
/model-manager/settings/missing-names`, asked by its button.

It counts the samplers and schedule types the stored Civitai images and your
generations give, from the settings rows each keeps (v48), and answers those
this WebUI does not have, matched as Send does, with those it knows by an
exact match alone, whose match can be changed there. A sampler's name is a row
whole, with what it is sent as with nothing chosen.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

webui_stub.install()

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
except ImportError:
    print('fastapi is not installed; run this with the WebUI\'s python')
    sys.exit(0)

import fixtures                                          # noqa: E402
import forge_names                                       # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager import forge_host                     # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(os.path.join(TESTS, 'work', 'missing_names'))
dbmod._db_instance = db
raw = db._get_connection()
raw.execute('DELETE FROM image_params')
raw.execute('DELETE FROM generation_params')
at = iter(range(9001, 9100))


def stored(count, sampler=None, schedule_type=None, scheduler=None):
    """That many Civitai images giving these, as written."""
    raw.executemany('INSERT INTO image_params (image_id, sampler, schedule_type, scheduler) VALUES (?, ?, ?, ?)',
                    [(next(at), sampler, schedule_type, scheduler) for _ in range(count)])


stored(3, 'DPM2 a', 'Karras')
stored(1, 'dpm2_a')                                      # one row with the three
stored(2, 'DPM2 a Karras')                               # a row of its own, whole
stored(1, 'DPM2 a Karras', 'my_own')                     # and a schedule type in its own field
stored(2, 'heunpp2_gpu', scheduler='ddim_uniform')       # an exact match, for its count
stored(1, 'heunpp2')
stored(1, 'er_sde_beta57')                               # the schedule type alone, in the sampler's row
stored(5, 'er_sde_beta57', 'Beta')                       # not needed: the image gives one this WebUI has
stored(2, 'Euler', scheduler='beta57')
stored(4, 'Euler', 'Karras')                             # here
stored(5, 'Undefined')
stored(1, 'undefined', 'undefined')
stored(1, 'Euler', 'Automatic')
stored(1)
made = [db.record_generation({'created_at': '2026-10-09T12:0%d:00' % n, 'mode': 'txt2img', 'image_count': 4}, [], [])
        for n in range(3)]
raw.execute('DELETE FROM generation_params')
raw.executemany('INSERT INTO generation_params (generation_id, sampler, schedule_type) VALUES (?, ?, ?)',
                [(made[0], 'Flux Realistic', 'Simple'), (made[1], 'DPM2 a', 'Beta'), (made[2], 'Euler', 'my_own')])
raw.commit()

app = FastAPI()
setup_api(app)
client = TestClient(app)
chosen = ['']
real_setting = forge_host.setting
forge_host.setting = lambda key: chosen[0] if key == 'model_manager_send_stand_ins' else real_setting(key)


def ask(lists):
    restore = forge_names.install(forge_host, lists)
    try:
        answer = client.get('/model-manager/settings/missing-names')
        got = answer.json()
        return [answer.status_code, got.get('success')] + [
            [(row['name'], row['key'], row['count'], *(row.get(k) for k in (('as', 'exact', 'type', 'ending') if group == 'samplers' else ('as', 'exact'))))
             for row in got.get(group) or []] for group in ('samplers', 'schedule_types')
        ] + ([got['error']] if got.get('error') else [])
    finally:
        restore()


NEO = [200, True,
       [('DPM2 a', 'dpm2a', 5, None, False, None, None), ('DPM2 a Karras', 'dpm2akarras', 3, None, False, 'Karras', None),
        ('heunpp2_gpu', 'heunpp2', 3, None, False, None, None), ('er_sde_beta57', 'ersdebeta57', 1, 'ER SDE', False, None, 'beta57'),
        ('Flux Realistic', 'fluxrealistic', 1, 'DPM++ 2s a RF', True, None, None)],
       [('beta57', 'beta57', 2, None, False), ('ddim_uniform', 'ddimuniform', 2, 'DDIM', True), ('my_own', 'myown', 2, None, False)]]
check('20. both tables counted, a name\'s spellings one row under the most used, the most used first; a sampler\'s name whole, '
      'with the sampler in it and the schedule type at its end; an exact match with its count; Undefined, undefined and '
      'Automatic left out', ask(forge_names.neo()), NEO)
chosen[0] = '{"samplers":{"DPM2 a":"Euler a","Flux Realistic":""},"schedule_types":{"ddim_uniform":"Beta"}}'
check('20. the same whatever is chosen for them', ask(forge_names.neo()), NEO)
chosen[0] = ''
check('20. by this WebUI\'s own lists: the original Forge has DPM2 a and HeunPP2, and no ER SDE', ask(forge_names.original()),
      [200, True, [('er_sde_beta57', 'ersdebeta57', 6, None, False, None, 'beta57'), ('Flux Realistic', 'fluxrealistic', 1, None, False, None, None)],
       NEO[3]])
check('20. Forge\'s lists unread: an error, not every name', ask(([], [])),
      [200, False, [], [], "this WebUI's samplers could not be read"])
if hasattr(db, 'image_sampler_counts'):
    held, type(db).image_sampler_counts = type(db).image_sampler_counts, lambda self: 1 / 0
    check('20. a read that fails is said', ask(forge_names.neo())[:2] + ask(forge_names.neo())[4:], [500, False, 'division by zero'])
    type(db).image_sampler_counts = held

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
