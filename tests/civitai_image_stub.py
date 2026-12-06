"""
Civitai's answer for one image, stood in for a suite (#458): the public
images route asked with `imageId` - answered as Civitai answers it
(`tests/AGENTS.md`, "Proving a change": a stand-in answers each route as
Civitai does): an id it does not know is an empty page, not an error.

An image's generation data (`stand.data`) comes as Civitai's public answer
gives it, asked withMeta=true: in the item's `meta`, its resources as the
public meta lists them, by version and weight (#459). The website route
that once gave it is asked no more; its stand-in stays only until the code
asking it is removed.

The client's own methods run over them: only `_request` and `close` are the
stand-in's, so `get_image` and `once` are CivitaiClient's, and what a fetch
set on its client - the time limit, the tries, the wait on a 429 - is
recorded with each call.

    stand = civitai_image_stub.install()
    stand.images[7] = {'id': 7, 'width': 512, ..., 'meta': None}
    stand.data[7] = {'meta': {...}, 'resources': [...]}
    ... stand.calls, stand.restore()
"""
import json
import time
from urllib.parse import unquote

from model_manager.civitai import client as client_module


class Stand(object):
    """What the stood-in Civitai holds, how it fails, and what it was asked."""

    def __init__(self):
        self.images = {}            # id -> the images route's item
        self.data = {}              # id -> its generation data: `meta`, and `resources` in the website's shape
        # version id -> {type, name, modelId, modelVersionName}: what /models
        # and /model-versions/{id} say of it (the 0.92.9 fill); `hidden` the
        # versions /models leaves out, as a batch leaves out some, asked alone.
        self.versions = {}
        self.hidden = set()
        self.key = 'a key'          # the API key the settings hold; None for none
        self.fail = {}              # 'image' or 'generation' -> an exception the route raises
        self.calls = []             # (route, what was asked, the client's settings at the call)
        self.delay = {}             # 'image' or 'generation' -> seconds the route takes
        self.clients = []
        self._real = None

    def clear(self):
        self.images.clear()
        self.data.clear()
        self.versions.clear()
        self.hidden.clear()
        client_module._RESOURCE_DETAILS.clear()
        self.fail.clear()
        self.delay.clear()
        self.calls.clear()
        self.clients.clear()
        self.key = 'a key'

    def asked(self, route=None):
        """The calls made, or those of one route."""
        return [c for c in self.calls if route is None or c[0] == route]

    def restore(self):
        if self._real is not None:
            client_module.CivitaiClient.from_settings = self._real
            self._real = None


class StoodInClient(client_module.CivitaiClient):
    """CivitaiClient with its requests answered by a Stand."""

    def __init__(self, stand):
        # No super().__init__: no session, no rate limiter - nothing goes out.
        self.stand = stand
        self.api_key = stand.key
        self.wait_on_rate_limit = True
        self.turn_timeout = 120.0
        self.closed = False
        stand.clients.append(self)

    def _settings(self):
        return {'tries': len(self._backoff_steps()) + 1, 'timeout': self.REQUEST_TIMEOUT,
                'wait_on_rate_limit': self.wait_on_rate_limit, 'turn_timeout': self.turn_timeout}

    def _request(self, method, endpoint, params=None, absolute_url=None, json_body=None):
        if absolute_url and absolute_url.startswith(self.TRPC_BASE_URL):
            asked = json.loads(unquote(absolute_url.split('input=', 1)[1]))
            ids = [asked[str(n)]['json']['id'] for n in range(len(asked))]
            self.stand.calls.append(('generation', ids, self._settings()))
            time.sleep(self.stand.delay.get('generation', 0))
            if self.stand.fail.get('generation'):
                raise self.stand.fail['generation']
            return [{'result': {'data': {'json': self.stand.data[i]}}} if i in self.stand.data
                    else {'error': {'json': {'message': 'Not found'}}} for i in ids]
        if endpoint == '/images':
            self.stand.calls.append(('image', dict(params or {}), self._settings()))
            time.sleep(self.stand.delay.get('image', 0))
            if self.stand.fail.get('image'):
                raise self.stand.fail['image']
            image_id = int((params or {}).get('imageId') or 0)
            if image_id not in self.stand.images:
                return {'items': [], 'metadata': {}}
            item = dict(self.stand.images[image_id])
            if (params or {}).get('withMeta') == 'true' and item.get('meta') is None and image_id in self.stand.data:
                item['meta'] = public_meta(self.stand.data[image_id])
            return {'items': [item], 'metadata': {}}
        if endpoint == '/models' and (params or {}).get('modelVersionIds'):
            asked = [int(v) for v in str(params['modelVersionIds']).split(',')]
            self.stand.calls.append(('models', asked, self._settings()))
            models = {}
            for version_id in asked:
                found = self.stand.versions.get(version_id)
                if not found or version_id in self.stand.hidden:
                    continue
                model = models.setdefault(found['modelId'], {'id': found['modelId'], 'name': found['name'],
                                                             'type': found['type'], 'modelVersions': []})
                model['modelVersions'].append({'id': version_id, 'name': found['modelVersionName']})
            return {'items': list(models.values()), 'metadata': {}}
        if endpoint.startswith('/model-versions/'):
            version_id = int(endpoint.rsplit('/', 1)[1])
            self.stand.calls.append(('version', version_id, self._settings()))
            found = self.stand.versions.get(version_id)
            if not found:
                raise client_module.CivitaiNotFoundError('Not found: %s' % endpoint)
            return {'id': version_id, 'name': found['modelVersionName'], 'modelId': found['modelId'],
                    'model': {'name': found['name'], 'type': found['type']}}
        raise AssertionError('not stood in: %s %s' % (endpoint, absolute_url))

    def close(self):
        self.closed = True


def public_meta(data):
    """
    An image's generation data as the public images route gives it, asked
    withMeta=true: its `meta`, with its resources as that list names them -
    by version, with the weight the website called strength - or None where
    it has nothing, as Civitai answers then.
    """
    meta = dict(data.get('meta') or {})
    listed = [{'modelVersionId': r['versionId'], **({'weight': r['strength']} if r.get('strength') is not None else {})}
              for r in data.get('resources') or [] if r.get('versionId')]
    if listed:
        meta['civitaiResources'] = listed
    return meta or None


def install():
    """Every CivitaiClient.from_settings() a stood-in client of one Stand, until restore()."""
    stand = Stand()
    stand._real = client_module.CivitaiClient.__dict__['from_settings']
    client_module.CivitaiClient.from_settings = classmethod(lambda cls: StoodInClient(stand))
    return stand
