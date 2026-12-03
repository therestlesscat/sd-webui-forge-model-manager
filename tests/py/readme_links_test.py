"""
Every link in the README and the settings page leads somewhere (#471).

The README links pictures under docs/images, the changelog and the settings
page, and the settings page links back to a heading of the README. A name
misspelt there shows only on GitHub, after a push: here each relative link
must name a file that is there, and a link to a heading (#settings) a
heading that is there, as GitHub turns headings into anchors. Links to other
sites are not followed: nothing here goes online.
"""
import io
import os
import re
import sys
from urllib.parse import unquote

# A FAIL line can hold a character Windows' console cannot print.
sys.stdout.reconfigure(errors='backslashreplace')

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PAGES = ('README.md', os.path.join('docs', 'settings.md'))

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


FENCE = re.compile(r'^```.*?^```', re.S | re.M)
CODE = re.compile(r'`[^`\n]*`')
# The README is wrapped, so a link's text can run over a line; a target may
# sit in <...> and be followed by a "title".
LINK = re.compile(r'!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)')
HEADING = re.compile(r'^#{1,6}\s+(.+?)\s*#*\s*$', re.M)


def anchors(text):
    """The anchors GitHub gives a file's headings: lower case, punctuation
    dropped but for - and _, spaces as -, a repeat numbered -1, -2."""
    seen, found = {}, set()
    for heading in HEADING.findall(FENCE.sub('', text)):
        slug = re.sub(r'[^\w\- ]', '', heading.strip().lower()).replace(' ', '-')
        n = seen.get(slug, 0)
        seen[slug] = n + 1
        found.add(slug if n == 0 else '%s-%d' % (slug, n))
    return found


def broken(path, text, read):
    """The links in a file that lead nowhere: (link, why). `read(path)` gives
    another file's text, or None when it is not there."""
    out = []
    for target in LINK.findall(CODE.sub('', FENCE.sub('', text))):
        if re.match(r'[a-z][a-z0-9+.-]*:', target, re.I):
            continue
        name, _, anchor = target.partition('#')
        where = os.path.normpath(os.path.join(os.path.dirname(path), unquote(name))) if name else path
        other = read(where)
        if other is None:
            out.append((target, 'no such file'))
        elif anchor and where.endswith('.md') and anchor not in anchors(other):
            out.append((target, 'no such heading'))
    return out


def there(path):
    """Whether the path is there with each name spelt as GitHub would ask for
    it: Windows finds changelog.md for CHANGELOG.md, GitHub does not."""
    folder = ROOT
    for part in path.split(os.sep):
        if part not in os.listdir(folder):
            return False
        folder = os.path.join(folder, part)
    return True


def read_file(path):
    """A file's text - a page's, for its headings - or '' for a picture or a
    folder; None when it is not there."""
    if path.startswith('..') or not there(path):
        return None
    full = os.path.join(ROOT, path)
    return io.open(full, encoding='utf-8').read() if path.endswith('.md') and os.path.isfile(full) else ''


for page in PAGES:
    check('%s: every link leads to a file, and to a heading, that is there' % page.replace(os.sep, '/'),
          broken(page, read_file(page), read_file), [])

# The check itself, on made-up files: it finds a missing picture, a missing
# page, a heading that is not there, and passes what is right.
files = {'README.md': '# Title\n\n## Getting started\n\n## Settings\n\n```\n[x](nowhere.md)\n```\n',
         os.path.join('docs', 'a.png'): ''}
sample = ('![shot](docs/b.png) [log](CHANGELOG.md) [start](#getting-started) [gone](#usage) '
          '[web](https://example.com/x.md) `[code](none.md)` [ok](docs/a.png) [set](README.md#settings) '
          '[a link\nover two lines](docs/c.png) [titled](docs/a.png "A title") [angled](<docs/d.png>) '
          '[spaced](docs/a%20b.png)')
files[os.path.join('docs', 'a b.png')] = ''
check('the check finds a missing picture, a missing page and a missing heading, and nothing else',
      broken('README.md', sample, lambda p: files.get(p)),
      [('docs/b.png', 'no such file'), ('CHANGELOG.md', 'no such file'), ('#usage', 'no such heading'),
       ('docs/c.png', 'no such file'), ('docs/d.png', 'no such file')])
check('a name is matched with its capitals, as GitHub matches it, on a disk that ignores them',
      (there('CHANGELOG.md'), there('changelog.md'), there(os.path.join('docs', 'Settings.md'))),
      (True, False, False))
check('a heading repeated takes -1, as GitHub numbers it',
      anchors('## Notes\n\n## Notes\n\n## A, b & c\n'), {'notes', 'notes-1', 'a-b--c'})

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
