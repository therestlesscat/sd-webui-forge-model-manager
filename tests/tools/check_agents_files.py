"""
The rules for agents live in one AGENTS.md per folder, and each is found.

The root AGENTS.md holds what spans the repository; a folder's holds the
rules for its own code; WORKFLOW.md, at the root when there is one, holds
the loop every change goes through, and is read as an AGENTS.md is. Claude
Code reads a folder's AGENTS.md only through a CLAUDE.md beside it holding
`@AGENTS.md` - the root has a CLAUDE.md, so a lone AGENTS.md is never read -
and a rule named in another file has to be where that file says. This fails,
naming the line, on:

  1. a folder's AGENTS.md with no CLAUDE.md beside it, or a CLAUDE.md that
     holds anything but `@AGENTS.md` - the root's may hold `@WORKFLOW.md`
     on the line above it, and reverse-ponytail's block after it, as its
     setup writes it: the heading, its one sentence, and its imports - or
     imports a file that is not there (the block's `settings.local.json`,
     this machine's own and git-ignored, may be missing);
  2. a reference in an AGENTS.md or WORKFLOW.md -
     `model_manager/db/AGENTS.md`, "Absent is not empty" - to a file that is
     not there, or to a name that file does not hold as a heading, a bold
     lead or the first words of a paragraph, list item or table row;
  3. any other file mentioning AGENTS.md without naming the file and the
     rule that way, or naming one it does not hold. A path is the file's
     from the repository's root; "the root AGENTS.md" is the top one;
  4. a reference to a rule of WORKFLOW.md - `WORKFLOW.md`, 5.4 - that the
     file does not hold as a numbered rule line, or WORKFLOW.md not there;
  5. BACKGROUND.md, at the root when there is one, holding an entry whose
     label - **live.3** on a line of its own - names no numbered rule line of
     the root AGENTS.md (- **live.3** ...), or a number labelled twice, or a
     number that is a rule line twice. It holds the root's rules' background,
     and after them WORKFLOW.md's, each under its rule's workflow. label;
     it is read as an AGENTS.md is, and nothing imports it (1);
  6. a line of an AGENTS.md, WORKFLOW.md or BACKGROUND.md that starts with
     `@`: Claude Code follows an import inside an imported file, so it would
     load that file into every session that loads this one.

reverse-ponytail's local workflow, `.reverse-ponytail/WORKFLOW.md`, and its
backgrounds beside it are read as WORKFLOW.md and BACKGROUND.md are (2, 3,
6). Its copy of the core, `.reverse-ponytail/core/`, is read by nothing
here: written for any project, it names AGENTS.md files in general, and the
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
WORKFLOW = os.path.join(ROOT, 'WORKFLOW.md')
BACKGROUND = os.path.join(ROOT, 'BACKGROUND.md')
LOCAL = os.path.join(ROOT, '.reverse-ponytail', 'WORKFLOW.md')
LOCAL_BACKGROUND = os.path.join(ROOT, '.reverse-ponytail', 'WORKFLOW-BACKGROUND.md')
# reverse-ponytail's block in the root CLAUDE.md, as its setup writes it: this,
# then one import a line.
SETUP_BLOCK = ("## reverse-ponytail\n\nThis project follows reverse-ponytail's loop: the core, the adapters it "
               "chose, its local workflow and its settings, loaded here in this order:\n\n")
SETUP_IMPORT = re.compile(r'@(\.reverse-ponytail/\S+)$')
# `WORKFLOW.md`, 5.4 - a step's rule by its number, A.2 for the agents' part -
# wrapped across lines, comment markers and all, as a REFERENCE may be.
STEP = re.compile(r'`?WORKFLOW\.md`?,\s*(?:(?:#+|//+|\*)\s*)?((?:[1-9]\d*|A)\.\d+)\b')
# A numbered rule line of WORKFLOW.md: - **5.4** ...
RULE_LINE = re.compile(r'^- \*\*([1-9A]\.\d+)\*\*', re.M)
# A numbered rule line of the root AGENTS.md, - **live.3** ..., and an entry's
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
    # The root's may import the loop first, so it loads before the rest.
    allowed = ['@AGENTS.md'] + (['@WORKFLOW.md\n@AGENTS.md'] if at_root else [])
    if body not in allowed:
        fail(path, 1, 'a CLAUDE.md holds @AGENTS.md alone (the root\'s may hold @WORKFLOW.md on the '
                      'line above); what it says belongs in AGENTS.md')
    if not os.path.isfile(os.path.join(os.path.dirname(path), 'AGENTS.md')):
        fail(path, 1, 'imports an AGENTS.md that is not there')
    if '@WORKFLOW.md' in body and not os.path.isfile(WORKFLOW):
        fail(path, 1, 'imports a WORKFLOW.md that is not there')

# 2. A reference between the AGENTS.md files, and from WORKFLOW.md, BACKGROUND.md
# and reverse-ponytail's local workflow and its backgrounds, names a rule its
# file holds.
read_as_agents = [p for p in (WORKFLOW, BACKGROUND, LOCAL, LOCAL_BACKGROUND) if os.path.isfile(p)]
for path in agents + read_as_agents:
    text = open(path, encoding='utf-8').read()
    for match in REFERENCE.finditer(text):
        resolve(path, text, match)

# 3. Anything else that cites AGENTS.md names the file and the rule.
for path in walk():
    if (os.path.basename(path) in ('AGENTS.md', 'CLAUDE.md') or os.path.abspath(path) == THIS
            or os.path.abspath(path) in (os.path.abspath(p) for p in (WORKFLOW, BACKGROUND, LOCAL, LOCAL_BACKGROUND))):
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

# 4. A rule of WORKFLOW.md named by its number is one the file holds.
held = set(RULE_LINE.findall(open(WORKFLOW, encoding='utf-8').read())) if os.path.isfile(WORKFLOW) else None
for path in walk():
    if os.path.abspath(path) == THIS or not path.endswith(TEXT):
        continue
    try:
        text = open(path, encoding='utf-8').read()
    except UnicodeDecodeError:
        continue
    for match in STEP.finditer(text):
        line = text.count('\n', 0, match.start()) + 1
        if held is None:
            fail(path, line, 'names WORKFLOW.md, which is not there')
        elif match.group(1) not in held:
            fail(path, line, 'WORKFLOW.md holds no rule %s' % match.group(1))

# 5. Each entry of BACKGROUND.md backs a numbered rule line of the root AGENTS.md.
if os.path.isfile(BACKGROUND):
    root_agents = os.path.join(ROOT, 'AGENTS.md')
    rule_text = open(root_agents, encoding='utf-8').read() if os.path.isfile(root_agents) else ''
    rules = AGENTS_RULE.findall(rule_text)
    for number in sorted(set(n for n in rules if rules.count(n) > 1)):
        match = re.search(r'^- \*\*%s\*\*' % re.escape(number), rule_text, re.M)
        fail(root_agents, rule_text.count('\n', 0, match.start()) + 1, 'rule %s is numbered twice' % number)
    text = open(BACKGROUND, encoding='utf-8').read()
    seen = set()
    for match in ENTRY.finditer(text):
        line = text.count('\n', 0, match.start()) + 1
        number = match.group(1)
        if number in seen:
            fail(BACKGROUND, line, 'a second entry for %s' % number)
        seen.add(number)
        if number not in rules:
            fail(BACKGROUND, line, 'an entry for %s, which is no rule line of the root AGENTS.md' % number)

# 6. No agents file imports another: an @ line would load it into every
# session that loads this one.
for path in agents + read_as_agents:
    for number, line in enumerate(open(path, encoding='utf-8').read().split('\n'), 1):
        if re.match(r'@\S', line):
            fail(path, number, 'an @ line imports %s into every session that loads this file' % line[1:])

print('\n'.join('FAIL ' + f for f in failures) or
      '%d AGENTS.md, each with its CLAUDE.md; every rule named is where it is said to be.' % len(agents))
sys.exit(1 if failures else 0)
