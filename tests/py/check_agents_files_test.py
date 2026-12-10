"""
The agents-files checker (tests/tools/check_agents_files.py), run on small
made-up trees. WORKFLOW.md, the loop every change goes through, sits at the
root beside the root's agents file and is read as one: a bare mention of the
folder files passes in it, a section it names is checked, the root CLAUDE.md
may import it on the line above, and a rule named by its number - the file's
name, a comma, 5.4 - has to be one of its numbered rule lines. Before this,
the checker failed every mention in it, the way it fails a README's, and let
a rule number that does not exist pass.

BACKGROUND.md, beside them, holds the root's rules' background - each entry
labelled with the number of a rule line of the root's agents file - and then
WORKFLOW.md's, each under its rule's workflow. label; the file is read as an
agents file too. A numbered rule line is still named by
its words, after the number.

reverse-ponytail's loop sits under .reverse-ponytail/: its local workflow
and that workflow's backgrounds are read as WORKFLOW.md and BACKGROUND.md
are; its copy of the core, written for any project, is read by nothing; and
the root CLAUDE.md may end with the block its setup writes, importing them.
Before this, the checker failed the copy's every mention of the agents files,
the local workflow's too, and the root CLAUDE.md with the block.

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
LOOP = ('# The loop\n\n'
        '- **1.1** Read the ' + A + ' files first, and `' + A + '`, "Versions".\n'
        '- **5.4** Public text holds nothing of the library.\n'
        '- **A.2** Two agents or more: ask first.\n'
        '- **2.12** A removal is asked as a removal.\n'
        '\nIts background stands in 3.3, a number in the prose and no rule line.\n')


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

check('a tree with no loop file passes, as today', run('today'), ([], 0))

check('the loop file mentions the folder files bare and names a section: it passes',
      run('bare', **{W: LOOP}), ([], 0))

check('the root CLAUDE.md imports the loop file above its own: it passes',
      run('imports', **{W: LOOP, 'CLAUDE.md': '@' + W + '\n@' + A + '\n'}), ([], 0))

check('a section the loop file names that the root does not hold fails, naming the line',
      run('section', **{W: LOOP + '- **1.2** See `' + A + '`, "Nowhere".\n'}),
      (['WORKFLOW.md:%d: the root ' % (LOOP.count('\n') + 1) + A + ' holds no "Nowhere"'], 1))

check('rules named by their number - two digits, the agents\' part, wrapped in a comment - pass',
      run('steps', **{W: LOOP, 'README.md': 'See `' + W + '`, 5.4 and ' + W + ', A.2 and `' + W + '`, 2.12.\n'
                                             '# and `' + W + '`,\n# 2.12 again.\n'}), ([], 0))

check('each rule number the loop file does not hold fails, however it is written',
      run('no-step', **{W: LOOP, 'README.md': 'See `' + W + '`, 5.4, then `' + W + '`, 9.9.\n'
                                               'And ' + W + ', 2.13, with no backticks.\n'
                                               'And `' + W + '`, A.9 and `' + W + '`, 10.1.\n'
                                               '# And `' + W + '`,\n# 7.7, wrapped in a comment.\n'
                                               'And `' + W + '`, 3.3, named only in its prose.\n'}),
      (sorted(['README.md:1: WORKFLOW.md holds no rule 9.9', 'README.md:2: WORKFLOW.md holds no rule 2.13',
               'README.md:3: WORKFLOW.md holds no rule A.9', 'README.md:3: WORKFLOW.md holds no rule 10.1',
               'README.md:4: WORKFLOW.md holds no rule 7.7', 'README.md:6: WORKFLOW.md holds no rule 3.3']), 1))

check('and so in the loop file itself',
      run('no-step-self', **{W: LOOP + '- **1.3** As `' + W + '`, 9.8 says.\n'}),
      (['WORKFLOW.md:%d: WORKFLOW.md holds no rule 9.8' % (LOOP.count('\n') + 1)], 1))

check('and so in an agents file',
      run('no-step-agents', **{W: LOOP, A: BASE[A] + '\nSee `' + W + '`, 5.5.\n'}),
      ([A + ':7: WORKFLOW.md holds no rule 5.5'], 1))

check('a rule number with no loop file fails',
      run('no-loop', **{'README.md': 'See `' + W + '`, 5.4.\n'}),
      (['README.md:1: names WORKFLOW.md, which is not there'], 1))

check('the root CLAUDE.md imports the loop file first, not after its own',
      run('imports-reversed', **{W: LOOP, 'CLAUDE.md': '@' + A + '\n@' + W + '\n'})[1], 1)

check('a folder\'s CLAUDE.md still holds its own import alone',
      run('folder-import', **{W: LOOP, 'sub/CLAUDE.md': '@' + W + '\n@' + A + '\n'})[1], 1)

check('the root CLAUDE.md importing a loop file that is not there fails',
      run('import-missing', **{'CLAUDE.md': '@' + W + '\n@' + A + '\n'}),
      (['CLAUDE.md:1: imports a WORKFLOW.md that is not there'], 1))

NUMBERED = BASE[A] + '\n## Live\n\n- **live.1** **Leave nothing running.** Kill what you start.\n- **live.2** Read it by key.\n'
BACK = ('# Background\n\nEach entry is a bullet of the root ' + A + ', word for word.\n\n'
        '**live.1**\n\n- **Leave nothing running.** Two servers ran for a day.\n')

check('an entry labelled with a rule line\'s number passes, its bare mention of the agents files too',
      run('background', **{A: NUMBERED, B: BACK}), ([], 0))

check('an entry for a number that is no rule line of the root fails, naming the line',
      run('background-none', **{A: NUMBERED, B: BACK + '\n**live.9**\n\n- A case.\n'}),
      ([B + ':%d: an entry for live.9, which is no rule line of the root ' % (BACK.count('\n') + 2) + A], 1))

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
SETUP = ("## reverse-ponytail\n\nThis project follows reverse-ponytail's loop: the core, the adapters it "
         "chose, its local workflow and its settings, loaded here in this order:\n\n")
CORE = '# The loop\n\nThe rest is in the project\'s own files: its `' + A + '` or CLAUDE.md.\n'
LOCAL = '# Local workflow\n\n- **localrule.1.x:** The root `' + A + '` holds the rest, and `' + A + '`, "Versions".\n'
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

check('a section the local workflow names that a folder\'s file does not hold fails, and that alone',
      run('rp-local-section', **{RP + W: LOCAL + '- **localrule.2.y:** See `sub/' + A + '`, "No such rule".\n'}),
      ([RP + W + ':%d: sub/' % (LOCAL.count('\n') + 1) + A + ' holds no "No such rule"'], 1))

check('the local workflow importing a file fails, naming the line',
      run('rp-local-import', **{RP + W: LOCAL + '\n@' + B + '\n', B: '# Background\n'}),
      ([RP + W + ':%d: an @ line imports ' % (LOCAL.count('\n') + 2) + B + ' into every session that loads this file'], 1))

check('the local backgrounds importing a file fails, naming the line',
      run('rp-bg-import', **{RP + 'WORKFLOW-BACKGROUND.md': LOCAL_BG + '\n@' + B + '\n', B: '# Background\n'}),
      ([RP + 'WORKFLOW-BACKGROUND.md:%d: an @ line imports ' % (LOCAL_BG.count('\n') + 2) + B
        + ' into every session that loads this file'], 1))

check('the block importing a file outside the folder fails as more than its setup writes',
      run('rp-block-outside', **dict(RP_TREE, **{'CLAUDE.md': WITH_BLOCK + '@' + A + '\n'})),
      (["CLAUDE.md:1: reverse-ponytail's block holds more than its setup writes: its heading, "
        'its sentence and its imports'], 1))

check('a folder\'s CLAUDE.md with the block still holds its own import alone',
      run('rp-block-folder', **dict(RP_TREE, **{'sub/CLAUDE.md': WITH_BLOCK})),
      (['sub/CLAUDE.md:1: a CLAUDE.md holds @' + A + ' alone (the root\'s may hold @' + W + ' on the '
        'line above); what it says belongs in ' + A], 1))

check('only the folder\'s own local settings may be missing: the shared settings may not',
      run('rp-block-settings', **dict(RP_TREE, **{'CLAUDE.md': WITH_BLOCK + '@' + RP + 'settings.json\n'})),
      (['CLAUDE.md:1: imports ' + RP + 'settings.json, which is not there'], 1))

check('another file under the folder still names the file and the rule (a guard: it held before)',
      run('rp-elsewhere', **{RP + 'notes.md': 'See the ' + A + ' files.\n'}),
      ([RP + 'notes.md:1: cites ' + A + ' without the file and the rule: path/' + A + ', "Name"'], 1))

shutil.rmtree(WORK, ignore_errors=True)
print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
