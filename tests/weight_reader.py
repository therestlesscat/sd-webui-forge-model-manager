"""
Forge's infotext reader, as far as a weight it cannot read needs it (#315).

Both WebUIs' paste reads an infotext with `parse_generation_parameters`,
which parses the prompt and the negative prompt, each on its own, with
`parse_prompt_attention`; that raises ValueError on a weight `float()`
refuses - `(sky:.1.1)`. The pattern below is the one both WebUIs use, copied
from Neo's `backend/text_processing/parsing.py` (the original Forge's
`modules/prompt_parser.py` holds the same).

`install(host)` puts the reader and the pattern into `forge_host`, as a
running WebUI would hand them; it returns what puts the stub's back.
"""
import re
import types

RE_ATTENTION = re.compile(r"""
\\\(|
\\\)|
\\\[|
\\]|
\\\\|
\\|
\(|
\[|
:\s*([+-]?[.\d]+)\s*\)|
\)|
]|
[^\\()\[\]:]+|
:
""", re.X)


def parse_prompt_attention(text):
    """Forge's parser, as far as it raises: a weight closing an open round
    bracket is converted with float()."""
    round_brackets, square_brackets = [], []
    for m in RE_ATTENTION.finditer(text):
        token, weight = m.group(0), m.group(1)
        if token.startswith('\\'):
            continue
        if token == '(':
            round_brackets.append(m.start())
        elif token == '[':
            square_brackets.append(m.start())
        elif weight is not None and round_brackets:
            round_brackets.pop()
            float(weight)
        elif token == ')' and round_brackets:
            round_brackets.pop()
        elif token == ']' and square_brackets:
            square_brackets.pop()


def parse_generation_parameters(text):
    """The prompt lines up to the settings line, then the negative prompt's,
    each parsed on its own, as Forge's reader takes them out."""
    lines = text.strip().split('\n')
    if len(lines) > 1 and len(re.findall(r'\w[\w \-/]+: ', lines[-1])) >= 3:
        lines = lines[:-1]
    prompt, negative = [], []
    into = prompt
    for line in lines:
        if line.startswith('Negative prompt:'):
            into = negative
            line = line[len('Negative prompt:'):].strip()
        into.append(line)
    parsed = {'Prompt': '\n'.join(prompt), 'Negative prompt': '\n'.join(negative)}
    parse_prompt_attention(parsed['Prompt'])
    parse_prompt_attention(parsed['Negative prompt'])
    return parsed


def install(host):
    held = (host.parse_generation_parameters, getattr(host, '_attention', None))
    host.parse_generation_parameters = parse_generation_parameters
    host._attention = lambda: types.SimpleNamespace(re_attention=RE_ATTENTION)

    def restore():
        host.parse_generation_parameters = held[0]
        if held[1] is None:
            del host._attention
        else:
            host._attention = held[1]
    return restore
