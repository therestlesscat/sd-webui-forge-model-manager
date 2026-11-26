"""
The agents-files checker (tests/tools/check_agents_files.py), run on small
made-up trees. WORKFLOW.md, the loop every change goes through, sits at the
root beside the root's agents file and is read as one: a bare mention of the
folder files passes in it, a section it names is checked, the root CLAUDE.md
may import it on the line above, and a rule named by its number - the file's
name, a comma, 5.4 - has to be one of its numbered rule lines. Before this,
the checker failed every mention in it, the way it fails a README's, and let
a rule number that does not exist pass.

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

shutil.rmtree(WORK, ignore_errors=True)
print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
