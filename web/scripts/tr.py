#!/usr/bin/env python3
"""Add or update UI translations in lib/i18n-dict.ts.

    python3 scripts/tr.py add new.json      # [["English", "Español", "Русский"], ...] — new keys added, existing ones replaced
    python3 scripts/tr.py missing FILE...   # English strings in tr('…') / t('…') calls that have no translation yet

One "key": "value" line each; new keys go at the end, so diffs stay small.
"""
import json, re, sys

DICT = 'lib/i18n-dict.ts'
LINE = re.compile(r'^(".*?(?<!\\)"): (".*")\s*,?\s*$')


def load():
    src = open(DICT, encoding='utf-8').read()
    head, rest = src.split('export const ES: Record<string, string> = {\n', 1)
    es_body, rest = rest.split('\n};\n', 1)
    mid, rest = rest.split('export const RU: Record<string, string> = {\n', 1)
    ru_body, tail = rest.split('\n};', 1)

    def parse(body):
        out = {}
        for ln in body.split('\n'):
            m = LINE.match(ln)
            if m:
                out[json.loads(m.group(1))] = json.loads(m.group(2))
            elif ln.strip():
                raise SystemExit(f'cannot read line: {ln[:80]}')
        return out
    return head, parse(es_body), mid, parse(ru_body), tail


def save(head, es, mid, ru, tail):
    def body(d):
        return '\n'.join(f'{json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},' for k, v in d.items())
    open(DICT, 'w', encoding='utf-8').write(
        head + 'export const ES: Record<string, string> = {\n' + body(es) + '\n};\n' + mid
        + 'export const RU: Record<string, string> = {\n' + body(ru) + '\n};' + tail)


def add(path):
    head, es, mid, ru, tail = load()
    rows = json.load(open(path, encoding='utf-8'))
    for en, e, r in rows:
        es[en] = e
        ru[en] = r
    save(head, es, mid, ru, tail)
    print(f'{len(rows)} strings; ES {len(es)}, RU {len(ru)}')


CALL = re.compile(r"""\b(?:tr|t|tt)\(\s*(['"])((?:(?!\1)[^\\]|\\.)+)\1""")


def missing(files):
    _, es, _, ru, _ = load()
    seen = []
    for f in files:
        for m in CALL.finditer(open(f, encoding='utf-8').read()):
            k = m.group(2).replace("\\'", "'").replace('\\"', '"')
            if len(k) > 1 and re.search('[A-Za-z]{2}', k) and (k not in es or k not in ru) and k not in seen:
                seen.append(k)
    for k in seen:
        print(repr(k))


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'add':
        add(sys.argv[2])
    elif len(sys.argv) >= 3 and sys.argv[1] == 'missing':
        missing(sys.argv[2:])
    else:
        print(__doc__)
