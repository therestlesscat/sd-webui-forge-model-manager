"""
The rules for agents live in one AGENTS.md per folder, and each is found.

The root AGENTS.md holds what spans the repository; a folder's holds the
rules for its own code; reverse-ponytail's local workflow,
`.reverse-ponytail/WORKFLOW.md`, holds this project's own rules of the loop
every change goes through, and with its backgrounds beside it is read as an
AGENTS.md is. Claude
Code reads a folder's AGENTS.md only through a CLAUDE.md beside it holding
`@AGENTS.md` - the root has a CLAUDE.md, so a lone AGENTS.md is never read -
and a rule named in another file has to be where that file says. This fails,
naming the line, on:

  1. a folder's AGENTS.md with no CLAUDE.md beside it, or a CLAUDE.md that
     holds anything but `@AGENTS.md` - the root's may end with
     reverse-ponytail's block, as its setup writes it: the heading, its one
     sentence, and its imports - or
     imports a file that is not there (the block's `settings.local.json`,
     this machine's own and git-ignored, may be missing);
  2. a reference in an AGENTS.md, BACKGROUND.md or the local files -
     `model_manager/db/AGENTS.md`, "Absent is not empty" - to a file that is
     not there, or to a name that file does not hold as a heading, a bold
     lead or the first words of a paragraph, list item or table row;
  3. any other file mentioning AGENTS.md without naming the file and the
     rule that way, or naming one it does not hold. A path is the file's
     from the repository's root; "the root AGENTS.md" is the top one;
  4. a rule of the root WORKFLOW.md named by its number - `WORKFLOW.md`,
     5.4 - in any file: that file is gone, and its rules are the core's and
     the local workflow's, named by their keys; and a key - rule.publictext,
     localrule.6.library - named in an AGENTS.md, BACKGROUND.md or the local
     files that neither the core's copy nor the local workflow defines, as a
     core update can rename one;
  5. BACKGROUND.md, at the root when there is one, holding an entry whose
     label - **live.3** on a line of its own - names no numbered rule line of
     any AGENTS.md (- **live.3** ...), or a number labelled twice, or a
     number that is a rule line twice, in one file or in two. It holds the
     root's rules' background, a rule moved into a folder's AGENTS.md
     keeping its number and its entry; it is read as an AGENTS.md is, and
     nothing imports it (1);
  6. a line of an AGENTS.md, BACKGROUND.md or the local files that starts with
     `@`: Claude Code follows an import inside an imported file, so it would
     load that file into every session that loads this one.

The local files are the local workflow and its backgrounds,
`.reverse-ponytail/WORKFLOW-BACKGROUND.md`. reverse-ponytail's copy of the
core, `.reverse-ponytail/core/`, is read only for the keys it defines (4):
written for any project, it names AGENTS.md files in general, and the
plugin replaces it whole.

It reads names, not meaning: a right name on a wrong rule passes.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SKIP_DIRS = {'.git', '.claude', '.agent-review', 'node_modules', '__pycache__'}
SKIP_PATHS = {os.path.join('tests', 'work'), os.path.join('.reverse-ponytail', 'core')}
TEXT = ('.py', '.mjs', '.js', '.md', '.css', '.json', '.txt', '.yml', '.yaml', '.sh', '.html', '.bat')
THIS = os.path.abspath(__file__)
# `path/AGENTS.md`, "Name" - or the root's, `AGENTS.md` or AGENTS.md - with
# the name allowed to wrap across lines, comment markers and all.
REFERENCE = re.compile(r'`?((?:[\w.-]+/)*)AGENTS\.md`?,\s*(?:(?:#+|//+|\*)\s*)?"([^"]{1,240})"')
WRAP = re.compile(r'\s*\n\s*(?:#+|//+|\*)?\s*')
BACKGROUND = os.path.join(ROOT, 'BACKGROUND.md')
LOCAL = os.path.join(ROOT, '.reverse-ponytail', 'WORKFLOW.md')
LOCAL_BACKGROUND = os.path.join(ROOT, '.reverse-ponytail', 'WORKFLOW-BACKGROUND.md')
CORE = os.path.join(ROOT, '.reverse-ponytail', 'core', 'WORKFLOW.md')
# reverse-ponytail's block in the root CLAUDE.md, as its setup writes it: this,
# then one import a line.
SETUP_BLOCK = ("## reverse-ponytail\n\nThis project follows reverse-ponytail's loop: the core's `LOOP.md`, "
               "which says when to read the rules of each step, the adapters it chose, its local workflow "
               "and its settings, loaded here in this order:\n\n")
SETUP_IMPORT = re.compile(r'@(\.reverse-ponytail/\S+)$')
# `WORKFLOW.md`, 5.4 - a step's rule by its number, A.2 for the agents' part -
# wrapped across lines, comment markers and all, as a REFERENCE may be.
STEP = re.compile(r'`?WORKFLOW\.md`?,\s*(?:(?:#+|//+|\*)\s*)?((?:[1-9]\d*|A)\.\d+)\b')
# A key of the loop's - rule.publictext, setting.labels, adapter.review,
# localrule.6.library - not inside a name or a path (ui/rule.py), nor a call
# (rule.strip()), and where one is defined: <a id="rule.publictext"></a>. A key
# is written plain or as a link: in backticks it is code (`setting.name`).
KEY = re.compile(r'(?<![\w./-])((?:rule|setting|adapter)\.[a-z0-9]+|localrule\.\d+\.[a-z0-9]+)\b(?!\s*\()')
CODE = re.compile(r'`[^`\n]+`')
DEFINED = re.compile(r'<a id="([^"]+)"></a>')
# A numbered rule line of an AGENTS.md, - **live.3** ..., and an entry's
# label in BACKGROUND.md, **live.3** on a line of its own.
AGENTS_RULE = re.compile(r'^- \*\*([a-z]+\.\d+)\*\*', re.M)
ENTRY = re.compile(r'^\*\*([a-z]+\.\d+)\*\*$', re.M)

failures = []


def fail(path, line, why):
    failures.append('%s:%d: %s' % (os.path.relpath(path, ROOT).replace(os.sep, '/'), line, why))


def walk():
    for folder, dirs, files in os.walk(ROOT):
        rel = os.path.relpath(folder, ROOT)
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS
                         and os.path.normpath(os.path.join(rel, d)) not in SKIP_PATHS)
        for name in sorted(files):
            yield os.path.join(folder, name)


def clean(text):
    return re.sub(r'\s+', ' ', text.replace('`', '').replace('*', '')).strip().lower()


def anchors(path, cache={}):
    """What a reference may name in a file: its headings, bold leads, and the
    first words of each paragraph, list item and table row."""
    if path not in cache:
        found = []
        text = open(path, encoding='utf-8').read()
        for block in re.split(r'\n\s*\n|\n(?=\s*(?:- |\d+\. |\||#))', text):
            block = block.strip()
            heading = re.match(r'#+\s+(.*)', block)
            if heading:
                found.append(clean(heading.group(1)))
                continue
            block = re.sub(r'^(?:- |\d+\. |\|\s*)', '', block)
            # A numbered rule line is named by the words after its number.
            block = re.sub(r'^\*\*[a-z]+\.\d+\*\*\s*', '', block)
            lead = re.match(r'\*\*(.+?)\*\*', block, re.S)
            if lead:
                found.append(clean(lead.group(1)))
            found.append(clean(block))
        cache[path] = found
    return cache[path]


def resolve(source, text, match):
    folder, name = match.group(1), WRAP.sub(' ', match.group(2))
    target = os.path.join(ROOT, *folder.rstrip('/').split('/'), 'AGENTS.md') if folder else os.path.join(ROOT, 'AGENTS.md')
    line = text.count('\n', 0, match.start()) + 1
    if not os.path.isfile(target):
        fail(source, line, 'names %sAGENTS.md, which is not there' % folder)
        return
    wanted = clean(name).rstrip('.:')
    if not any(a.startswith(wanted) for a in anchors(target)):
        fail(source, line, '%sAGENTS.md holds no "%s"' % (folder or 'the root ', name))


agents, claudes = [], []
for path in walk():
    name = os.path.basename(path)
    if name == 'AGENTS.md':
        agents.append(path)
    elif name == 'CLAUDE.md':
        claudes.append(path)

# 1. Each AGENTS.md read through a CLAUDE.md beside it, which imports it alone.
for path in agents:
    if not os.path.isfile(os.path.join(os.path.dirname(path), 'CLAUDE.md')):
        fail(path, 1, 'no CLAUDE.md beside it holding @AGENTS.md: Claude Code would never read it')
for path in claudes:
    body = open(path, encoding='utf-8').read().strip()
    at_root = os.path.dirname(path) == ROOT
    # The root's may end with reverse-ponytail's block, which loads its loop;
    # setup writes it, and it holds nothing of its own beyond that sentence.
    start = body.find(SETUP_BLOCK.split('\n')[0]) if at_root else -1
    if start >= 0:
        block, body = body[start:], body[:start].strip()
        lines = block[len(SETUP_BLOCK):].split('\n') if block.startswith(SETUP_BLOCK) else None
        if not lines or not all(SETUP_IMPORT.match(l) for l in lines):
            fail(path, 1, "reverse-ponytail's block holds more than its setup writes: its heading, "
                          'its sentence and its imports')
        for l in lines or []:
            m = SETUP_IMPORT.match(l)
            if (m and m.group(1) != '.reverse-ponytail/settings.local.json'
                    and not os.path.isfile(os.path.join(ROOT, *m.group(1).split('/')))):
                fail(path, 1, 'imports %s, which is not there' % m.group(1))
    if body != '@AGENTS.md':
        fail(path, 1, 'a CLAUDE.md holds @AGENTS.md alone (the root\'s may end with reverse-ponytail\'s '
                      'block); what it says belongs in AGENTS.md')
    if not os.path.isfile(os.path.join(os.path.dirname(path), 'AGENTS.md')):
        fail(path, 1, 'imports an AGENTS.md that is not there')

# 2. A reference between the AGENTS.md files, and from BACKGROUND.md and
# reverse-ponytail's local workflow and its backgrounds, names a rule its file
# holds.
read_as_agents = [p for p in (BACKGROUND, LOCAL, LOCAL_BACKGROUND) if os.path.isfile(p)]
for path in agents + read_as_agents:
    text = open(path, encoding='utf-8').read()
    for match in REFERENCE.finditer(text):
        resolve(path, text, match)

# 3. Anything else that cites AGENTS.md names the file and the rule.
for path in walk():
    if (os.path.basename(path) in ('AGENTS.md', 'CLAUDE.md') or os.path.abspath(path) == THIS
            or os.path.abspath(path) in (os.path.abspath(p) for p in (BACKGROUND, LOCAL, LOCAL_BACKGROUND))):
        continue
    if not path.endswith(TEXT):
        continue
    try:
        text = open(path, encoding='utf-8').read()
    except UnicodeDecodeError:
        continue
    cited = set()
    for match in REFERENCE.finditer(text):
        resolve(path, text, match)
        cited.add(match.start() + match.group(0).index('AGENTS.md'))
    for mention in re.finditer(r'AGENTS\.md', text):
        if mention.start() not in cited:
            fail(path, text.count('\n', 0, mention.start()) + 1,
                 'cites AGENTS.md without the file and the rule: path/AGENTS.md, "Name"')

# 4. The root WORKFLOW.md is gone: none of its rules is named by its number,
# anywhere. A key the agents files name is one the core's copy or the local
# workflow defines.
for path in walk():
    if os.path.abspath(path) == THIS or not path.endswith(TEXT):
        continue
    try:
        text = open(path, encoding='utf-8').read()
    except UnicodeDecodeError:
        continue
    for match in STEP.finditer(text):
        fail(path, text.count('\n', 0, match.start()) + 1,
             'names rule %s of the root WORKFLOW.md, which is gone: name the rule\'s key' % match.group(1))
defined = set()
for path in (CORE, LOCAL):
    if os.path.isfile(path):
        defined.update(DEFINED.findall(open(path, encoding='utf-8').read()))
for path in agents + read_as_agents:
    text = open(path, encoding='utf-8').read()
    code = [m.span() for m in CODE.finditer(text)]
    for match in KEY.finditer(text):
        if any(a < match.start() < b for a, b in code):
            continue
        if match.group(1) not in defined:
            fail(path, text.count('\n', 0, match.start()) + 1,
                 'names %s, which neither the core nor the local workflow defines' % match.group(1))

# 5. Each entry of BACKGROUND.md backs a numbered rule line of an AGENTS.md:
# the root's, or a folder's that a rule moved into with its number.
if os.path.isfile(BACKGROUND):
    rules = {}
    for path in agents:
        rule_text = open(path, encoding='utf-8').read()
        numbers = AGENTS_RULE.findall(rule_text)
        for number in sorted(set(numbers)):
            match = re.search(r'^- \*\*%s\*\*' % re.escape(number), rule_text, re.M)
            line = rule_text.count('\n', 0, match.start()) + 1
            if numbers.count(number) > 1 or number in rules:
                fail(path, line, 'rule %s is numbered twice' % number)
            rules.setdefault(number, path)
    text = open(BACKGROUND, encoding='utf-8').read()
    seen = set()
    for match in ENTRY.finditer(text):
        line = text.count('\n', 0, match.start()) + 1
        number = match.group(1)
        if number in seen:
            fail(BACKGROUND, line, 'a second entry for %s' % number)
        seen.add(number)
        if number not in rules:
            fail(BACKGROUND, line, 'an entry for %s, which is no rule line of any AGENTS.md' % number)

# 6. No agents file imports another: an @ line would load it into every
# session that loads this one.
for path in agents + read_as_agents:
    for number, line in enumerate(open(path, encoding='utf-8').read().split('\n'), 1):
        if re.match(r'@\S', line):
            fail(path, number, 'an @ line imports %s into every session that loads this file' % line[1:])

print('\n'.join('FAIL ' + f for f in failures) or
      '%d AGENTS.md, each with its CLAUDE.md; every rule named is where it is said to be.' % len(agents))
sys.exit(1 if failures else 0)
