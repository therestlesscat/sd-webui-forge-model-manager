"""
The agents-files checker (tests/tools/check_agents_files.py), run on small
made-up trees.

BACKGROUND.md holds the root's rules' background - each entry labelled with
the number of a rule line of the root's agents file, or of a folder's that the
rule moved into with its number - and is read as an agents file too. A
numbered rule line is still named by its words, after the number. Before
this, an entry whose rule had moved into a folder's agents file failed, and a
number that was a rule line in two files passed.

reverse-ponytail's loop sits under .reverse-ponytail/: its local workflow
and that workflow's backgrounds are read as agents files; its copy of the
core, written for any project, is read only for the keys it defines; and the
root CLAUDE.md may end with the block its setup writes, importing them.
Before this, the checker failed the copy's every mention of the agents files,
the local workflow's too, and the root CLAUDE.md with the block.

The root WORKFLOW.md, the loop before reverse-ponytail's, is gone: the root
CLAUDE.md may no longer import it, a rule named by its number - the file's
name, a comma, 5.4 - fails wherever it is written, and a key the agents files
name - rule.publictext, localrule.6.library - has to be one the core's copy
or the local workflow defines. Before this, the checker read the root
WORKFLOW.md and passed a number it held, and named no key.

Each tree gets a copy of the checker, which finds its root from where it
sits, so the same situations run unchanged on an older checker.
"""
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
WORK = os.path.join(TESTS, 'work', 'check_agents_files')
CHECKER = os.path.join(TESTS, 'tools', 'check_agents_files.py')

# Spelled in pieces, so the checker reading this suite in the real tree does
# not take the made-up trees' names for references of its own.
A = 'AGENTS' + '.md'
W = 'WORKFLOW' + '.md'
B = 'BACKGROUND' + '.md'

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


BASE = {
    A: '# Root\n\n## Versions\n\nWhat a version is.\n',
    'CLAUDE.md': '@' + A + '\n',
    'sub/' + A: '# Sub\n\n- **Absent is not empty.** A rule of the folder.\n',
    'sub/CLAUDE.md': '@' + A + '\n',
    'README.md': '# Read me\n',
}


def run(case, **files):
    """The checker's FAIL lines and exit code on BASE with files laid over it
    (a value of None leaves that file out)."""
    root = os.path.join(WORK, case)
    shutil.rmtree(root, ignore_errors=True)
    tree = dict(BASE)
    tree.update(files)
    for rel, text in tree.items():
        if text is None:
            continue
        path = os.path.join(root, *rel.split('/'))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            f.write(text)
    tools = os.path.join(root, 'tests', 'tools')
    os.makedirs(tools, exist_ok=True)
    shutil.copy(CHECKER, tools)
    done = subprocess.run([sys.executable, os.path.join(tools, 'check_agents_files.py')],
                          capture_output=True, text=True, timeout=60)
    return sorted(l[len('FAIL '):] for l in done.stdout.splitlines() if l.startswith('FAIL ')), done.returncode


shutil.rmtree(WORK, ignore_errors=True)

check('a tree of the agents files alone passes', run('today'), ([], 0))

check('a folder\'s CLAUDE.md still holds its own import alone',
      run('folder-import', **{'sub/CLAUDE.md': '@' + W + '\n@' + A + '\n'})[1], 1)

NUMBERED = BASE[A] + '\n## Live\n\n- **live.1** **Leave nothing running.** Kill what you start.\n- **live.2** Read it by key.\n'
BACK = ('# Background\n\nEach entry is a bullet of the root ' + A + ', word for word.\n\n'
        '**live.1**\n\n- **Leave nothing running.** Two servers ran for a day.\n')

check('an entry labelled with a rule line\'s number passes, its bare mention of the agents files too',
      run('background', **{A: NUMBERED, B: BACK}), ([], 0))

check('an entry for a number that is no rule line of any agents file fails, naming the line',
      run('background-none', **{A: NUMBERED, B: BACK + '\n**live.9**\n\n- A case.\n'}),
      ([B + ':%d: an entry for live.9, which is no rule line of any ' % (BACK.count('\n') + 2) + A], 1))

MOVED = '# Deeper\n\n- **live.3** **Read the old file read-only.** A rule moved here.\n'
check('an entry for a rule line moved into a folder\'s agents file, two folders down, passes',
      run('background-moved', **{A: NUMBERED, 'sub/deeper/' + A: MOVED, 'sub/deeper/CLAUDE.md': '@' + A + '\n',
                                 B: BACK + '\n**live.3**\n\n- A case.\n'}), ([], 0))

check('a number that is a rule line in the root and in a folder\'s agents file fails, naming the folder\'s',
      run('rule-twice-moved', **{A: NUMBERED, B: BACK,
                                 'sub/' + A: BASE['sub/' + A] + '- **live.1** Moved, and left behind too.\n'}),
      (['sub/' + A + ':%d: rule live.1 is numbered twice' % (BASE['sub/' + A].count('\n') + 1)], 1))

check('a second entry for one number fails',
      run('background-twice', **{A: NUMBERED, B: BACK + '\n**live.1**\n\n- Another case.\n'}),
      ([B + ':%d: a second entry for live.1' % (BACK.count('\n') + 2)], 1))

check('a rule numbered twice in the root fails',
      run('rule-twice', **{A: NUMBERED + '- **live.2** Again.\n', B: BACK}),
      ([A + ':%d: rule live.2 is numbered twice' % (NUMBERED.count('\n'))], 1))

check('a numbered rule line is named by its words after the number',
      run('numbered-name', **{A: NUMBERED, B: BACK,
                              'README.md': 'See the root `' + A + '`, "Leave nothing running".\n'}), ([], 0))

check('the root CLAUDE.md importing the background file fails (a guard: it held before)',
      run('background-import', **{A: NUMBERED, B: BACK, 'CLAUDE.md': '@' + B + '\n@' + A + '\n'})[1], 1)

check('a reference in the background file is checked as an agents file\'s is',
      run('background-reference', **{A: NUMBERED, B: BACK + '\nSee `sub/' + A + '`, "No such rule".\n'}),
      ([B + ':%d: sub/' % (BACK.count('\n') + 2) + A + ' holds no "No such rule"'], 1))

check('an agents file that imports another fails, naming the line',
      run('agents-import', **{A: NUMBERED + '\n@' + B + '\n', B: BACK}),
      ([A + ':%d: an @ line imports ' % (NUMBERED.count('\n') + 2) + B + ' into every session that loads this file'], 1))

RP = '.reverse-ponytail/'
SETUP = ("## reverse-ponytail\n\nThis project follows reverse-ponytail's loop: the core's `LOOP.md`, "
         "which says when to read the rules of each step, the adapters it chose, its local workflow "
         "and its settings, loaded here in this order:\n\n")
CORE = '# The loop\n\nThe rest is in the project\'s own files: its `' + A + '` or CLAUDE.md.\n'
LOCAL = '# Local workflow\n\n- <a id="localrule.1.x"></a>**localrule.1.x:** The root `' + A + '` holds the rest, and `' + A + '`, "Versions".\n'
LOCAL_BG = '# Backgrounds\n\n- **localrule.1.x:** As the ' + A + ' files said.\n'
WITH_BLOCK = '@' + A + '\n\n' + SETUP + '@' + RP + 'core/' + W + '\n@' + RP + W + '\n@' + RP + 'settings.local.json\n'
RP_TREE = {RP + 'core/' + W: CORE, RP + W: LOCAL, RP + 'WORKFLOW-BACKGROUND.md': LOCAL_BG}

check('the root CLAUDE.md with reverse-ponytail\'s block after its import passes, its local settings missing',
      run('rp-block', **dict(RP_TREE, **{'CLAUDE.md': WITH_BLOCK})), ([], 0))

check('the block with a line of its own added fails',
      run('rp-block-own', **dict(RP_TREE, **{'CLAUDE.md': WITH_BLOCK + 'And read the notes too.\n'})),
      (["CLAUDE.md:1: reverse-ponytail's block holds more than its setup writes: its heading, "
        'its sentence and its imports'], 1))

check('the block importing a file that is not there fails, naming it',
      run('rp-block-missing', **{RP + W: LOCAL, 'CLAUDE.md': WITH_BLOCK}),
      (['CLAUDE.md:1: imports ' + RP + 'core/' + W + ', which is not there'], 1))

check('text before the root\'s import still fails, the block or not (a guard: it held before)',
      run('rp-block-before', **dict(RP_TREE, **{'CLAUDE.md': 'Read this first.\n' + WITH_BLOCK}))[1], 1)

check('the copy of the core names the agents files in general: it passes',
      run('rp-core', **{RP + 'core/' + W: CORE}), ([], 0))

check('the local workflow and its backgrounds mention the agents files bare and name a section: they pass',
      run('rp-local', **{RP + W: LOCAL, RP + 'WORKFLOW-BACKGROUND.md': LOCAL_BG}), ([], 0))

check('a section of the root agents file the local workflow names that it does not hold fails '
      '(a guard: it held before)',
      run('rp-local-root-section', **{RP + W: LOCAL + '- <a id="localrule.3.z"></a>**localrule.3.z:** See `'
                                               + A + '`, "Nowhere".\n'}),
      ([RP + W + ':%d: the root ' % (LOCAL.count('\n') + 1) + A + ' holds no "Nowhere"'], 1))

check('a section the local workflow names that a folder\'s file does not hold fails, and that alone',
      run('rp-local-section', **{RP + W: LOCAL + '- <a id="localrule.2.y"></a>**localrule.2.y:** See `sub/' + A + '`, "No such rule".\n'}),
      ([RP + W + ':%d: sub/' % (LOCAL.count('\n') + 1) + A + ' holds no "No such rule"'], 1))

check('the local workflow importing a file fails, naming the line',
      run('rp-local-import', **{RP + W: LOCAL + '\n@' + B + '\n', B: '# Background\n'}),
      ([RP + W + ':%d: an @ line imports ' % (LOCAL.count('\n') + 2) + B + ' into every session that loads this file'], 1))

check('the local backgrounds importing a file fails, naming the line',
      run('rp-bg-import', **{RP + W: LOCAL, RP + 'WORKFLOW-BACKGROUND.md': LOCAL_BG + '\n@' + B + '\n',
                             B: '# Background\n'}),
      ([RP + 'WORKFLOW-BACKGROUND.md:%d: an @ line imports ' % (LOCAL_BG.count('\n') + 2) + B
        + ' into every session that loads this file'], 1))

check('the block importing a file outside the folder fails as more than its setup writes',
      run('rp-block-outside', **dict(RP_TREE, **{'CLAUDE.md': WITH_BLOCK + '@' + A + '\n'})),
      (["CLAUDE.md:1: reverse-ponytail's block holds more than its setup writes: its heading, "
        'its sentence and its imports'], 1))

check('a folder\'s CLAUDE.md with the block still holds its own import alone',
      run('rp-block-folder', **dict(RP_TREE, **{'sub/CLAUDE.md': WITH_BLOCK})),
      (['sub/CLAUDE.md:1: a CLAUDE.md holds @' + A + ' alone (the root\'s may end with reverse-ponytail\'s '
        'block); what it says belongs in ' + A], 1))

check('only the folder\'s own local settings may be missing: the shared settings may not',
      run('rp-block-settings', **dict(RP_TREE, **{'CLAUDE.md': WITH_BLOCK + '@' + RP + 'settings.json\n'})),
      (['CLAUDE.md:1: imports ' + RP + 'settings.json, which is not there'], 1))

check('another file under the folder still names the file and the rule (a guard: it held before)',
      run('rp-elsewhere', **{RP + 'notes.md': 'See the ' + A + ' files.\n'}),
      ([RP + 'notes.md:1: cites ' + A + ' without the file and the rule: path/' + A + ', "Name"'], 1))

GONE = "of the root WORKFLOW.md, which is gone: name the rule's key"

ALONE = ('CLAUDE.md:1: a CLAUDE.md holds @' + A + ' alone (the root\'s may end with reverse-ponytail\'s '
         'block); what it says belongs in ' + A)

check('the root CLAUDE.md importing the old loop file fails, the file there',
      run('old-import', **{W: '# The loop\n', 'CLAUDE.md': '@' + W + '\n@' + A + '\n'}), ([ALONE], 1))

check('and the file not there',
      run('old-import-missing', **{'CLAUDE.md': '@' + W + '\n@' + A + '\n'}), ([ALONE], 1))

check('a rule of the old loop file named by its number fails, however it is written',
      run('old-step', **{'README.md': 'See `' + W + '`, 5.4, and ' + W + ', 2.13, with no backticks.\n'
                                      'And `' + W + '`, A.2 and `' + W + '`, 10.1.\n'
                                      '# And `' + W + '`,\n# 7.7, wrapped in a comment.\n'}),
      (sorted(['README.md:1: names rule 5.4 ' + GONE, 'README.md:1: names rule 2.13 ' + GONE,
               'README.md:2: names rule A.2 ' + GONE, 'README.md:2: names rule 10.1 ' + GONE,
               'README.md:3: names rule 7.7 ' + GONE]), 1))

check('and so in an agents file, and in the local workflow',
      run('old-step-agents', **dict(RP_TREE, **{A: BASE[A] + '\nSee `' + W + '`, 5.5.\n',
                                                RP + W: LOCAL + '- As `' + W + '`, 9.8 says.\n'})),
      (sorted([A + ':7: names rule 5.5 ' + GONE, RP + W + ':4: names rule 9.8 ' + GONE]), 1))

KEYS_CORE = CORE + '\n- <a id="rule.publictext"></a>**rule.publictext:** Public text.\n'

check('keys the core\'s copy and the local workflow define pass in the agents files (a guard: it held before)',
      run('keys', **dict(RP_TREE, **{RP + 'core/' + W: KEYS_CORE,
                                     A: BASE[A] + '\nAs rule.publictext and localrule.1.x say.\n',
                                     B: '# Background\n\nSee [rule.publictext](x#rule.publictext).\n'})), ([], 0))

check('a key neither defines fails in an agents file, the background file and the local files, naming the line',
      run('keys-missing', **dict(RP_TREE, **{RP + 'core/' + W: KEYS_CORE,
                                             A: BASE[A] + '\nAs rule.gone says.\n',
                                             'sub/' + A: BASE['sub/' + A] + 'See localrule.9.none.\n',
                                             B: '# Background\n\nAs setting.nowhere and adapter.none say.\n',
                                             RP + W: LOCAL + 'And rule.renamed2.\n',
                                             RP + 'WORKFLOW-BACKGROUND.md': LOCAL_BG + 'And rule.renamed.\n'})),
      (sorted([A + ':7: names rule.gone, which neither the core nor the local workflow defines',
               'sub/' + A + ':4: names localrule.9.none, which neither the core nor the local workflow defines',
               B + ':3: names setting.nowhere, which neither the core nor the local workflow defines',
               B + ':3: names adapter.none, which neither the core nor the local workflow defines',
               RP + W + ':4: names rule.renamed2, which neither the core nor the local workflow defines',
               RP + 'WORKFLOW-BACKGROUND.md:4: names rule.renamed, which neither the core nor the local '
               'workflow defines']), 1))

check('a key named in the core\'s text but defined nowhere still fails',
      run('keys-named-only', **dict(RP_TREE, **{RP + 'core/' + W: CORE + 'As rule.mentioned says.\n',
                                                A: BASE[A] + '\nAs rule.mentioned says.\n'})),
      ([A + ':7: names rule.mentioned, which neither the core nor the local workflow defines'], 1))

check('code is no key: a name in backticks, or called (a guard: it held before)',
      run('keys-code', **{A: BASE[A] + '\n`setting.name` and `rule.strip()` are code, as rule.split() is.\n'}),
      ([], 0))

check('a name with more after it, a file or a path, is no key (a guard: it held before)',
      run('keys-not', **{A: BASE[A] + '\nSee `ui/rule.py`, ui_rule.py and settings.json.\n'}), ([], 0))

shutil.rmtree(WORK, ignore_errors=True)
print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
