#!/usr/bin/env python3
"""Add or update UI translations in lib/i18n-es.ts and lib/i18n-ru.ts.

    python3 scripts/tr.py add new.json      # [["English", "Español", "Русский"], ...] — new keys added, existing ones replaced
    python3 scripts/tr.py missing FILE...   # English strings in tr('…') / t('…') calls that have no translation yet
    python3 scripts/tr.py answers FILE...   # …and sentences that stand as plain strings: answers of actions, constants (own words of demo pages, emails and the legal pages show up too)

One "key": "value" line each; new keys go at the end, so diffs stay small.
"""
import json, re, sys

FILES = {'es': 'lib/i18n-es.ts', 'ru': 'lib/i18n-ru.ts'}
LINE = re.compile(r'^(".*?(?<!\\)"): (".*")\s*,?\s*$')


def load_one(path):
    """(text before the entries, {english: translation}, text after the entries)"""
    src = open(path, encoding='utf-8').read()
    head, rest = src.split('= {\n', 1)
    body, tail = rest.split('\n};', 1)
    out = {}
    for ln in body.split('\n'):
        m = LINE.match(ln)
        if m:
            out[json.loads(m.group(1))] = json.loads(m.group(2))
        elif ln.strip():
            raise SystemExit(f'cannot read line in {path}: {ln[:80]}')
    return head + '= {\n', out, '\n};' + tail


def save_one(path, head, d, tail):
    body = '\n'.join(f'{json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},' for k, v in d.items())
    open(path, 'w', encoding='utf-8').write(head + body + tail)


def load():
    return {lang: load_one(path) for lang, path in FILES.items()}


def add(path):
    files = load()
    rows = json.load(open(path, encoding='utf-8'))
    for en, e, r in rows:
        files['es'][1][en] = e
        files['ru'][1][en] = r
    for lang, (head, d, tail) in files.items():
        save_one(FILES[lang], head, d, tail)
    print(f"{len(rows)} strings; ES {len(files['es'][1])}, RU {len(files['ru'][1])}")


CALL = re.compile(r"""\b(?:tr|t|tt)\(\s*(['"])((?:(?!\1)[^\\]|\\.)+)\1""")


def missing(files):
    d = load(); es = d['es'][1]; ru = d['ru'][1]
    seen = []
    for f in files:
        for m in CALL.finditer(open(f, encoding='utf-8').read()):
            k = m.group(2).replace("\\'", "'").replace('\\"', '"')
            if len(k) > 1 and re.search('[A-Za-z]{2}', k) and (k not in es or k not in ru) and k not in seen:
                seen.append(k)
    for k in seen:
        print(repr(k))


STRING = re.compile(r"""'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)\"""")


def answers(files):
    d = load(); es = d['es'][1]; ru = d['ru'][1]
    for f in files:
        src = open(f, encoding='utf-8').read()
        src = re.sub(r'/\*.*?\*/', lambda m: re.sub(r'[^\n]', ' ', m.group(0)), src, flags=re.S)
        src = '\n'.join(re.sub(r'(^|\s)//(?!/).*$', ' ', ln) for ln in src.split('\n'))
        for m in STRING.finditer(src):
            k = (m.group(1) if m.group(1) is not None else m.group(2)).replace("\\'", "'").replace('\\"', '"')
            if re.match(r'[A-Z“✓]', k) and ' ' in k and re.search(r'[.?!:”]$', k) and (k not in es or k not in ru):
                print(f"{f}:{src[:m.start()].count(chr(10)) + 1}: {k!r}")


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'add':
        add(sys.argv[2])
    elif len(sys.argv) >= 3 and sys.argv[1] == 'missing':
        missing(sys.argv[2:])
    elif len(sys.argv) >= 3 and sys.argv[1] == 'answers':
        answers(sys.argv[2:])
    else:
        print(__doc__)
