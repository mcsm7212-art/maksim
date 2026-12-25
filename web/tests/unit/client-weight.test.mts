// What the browser gets with a page. A client component must not pull in, by plain imports, the dictionaries of all languages
// or the word tables of the search and of the license rules: together they weigh several times more than a whole page. (25 Dec
// 2026: one import of lib/i18n-core in a client component had tripled /ask, /book and the chat.) They come by import(), when
// they are needed.
// Run from web/: node --experimental-strip-types --no-warnings tests/unit/client-weight.test.mts
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const HEAVY = ['lib/i18n-es.ts', 'lib/i18n-ru.ts', 'lib/i18n-dict.ts', 'lib/search.ts', 'lib/find-jobs.ts', 'lib/claims.ts'];
/** The profile form checks what a pro writes about a license while they type: the one place that carries those tables. */
const MAY: Record<string, string[]> = { 'lib/claims.ts': ['app/join/pro/ProForm.tsx'] };

const find = (from: string, spec: string): string | null => {
  const base = spec.startsWith('@/') ? join(ROOT, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
  return base === null ? null : ['', '.ts', '.tsx', '.json', '/index.ts', '/index.tsx'].map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile()) ?? null;
};
type File = { deps: string[]; client: boolean; server: boolean };
const read = new Map<string, File>();
function look(file: string): File {
  const known = read.get(file); if (known) return known;
  const code = /\.tsx?$/.test(file) ? readFileSync(file, 'utf8') : '', first = code.replace(/^(\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/))+/, '').trimStart(), deps: string[] = [];
  for (const [, typed, what, spec] of code.matchAll(/^\s*(?:import|export)\s+(type\s)?\s*([^;'"]*?)\s*from\s*'([^']+)'/gm)) {
    const names = what.match(/^\{([^}]*)\}$/)?.[1].split(',').map((x) => x.trim()).filter(Boolean);
    if (typed || (names?.length && names.every((n) => n.startsWith('type ')))) continue; // types are gone before the browser
    const at = find(file, spec); if (at) deps.push(at);
  }
  for (const [, spec] of code.matchAll(/^\s*import\s+'([^']+)'/gm)) { const at = find(file, spec); if (at) deps.push(at); }
  const f = { deps, client: /^['"]use client['"]/.test(first), server: /^['"]use server['"]/.test(first) }; read.set(file, f); return f;
}
/** The way from a client component to a file, or null. A server action reaches the browser only as an address. */
function way(from: string, to: string): string[] | null {
  const came = new Map<string, string | null>([[from, null]]), queue = [from];
  for (let at = queue.shift(); at; at = queue.shift()) {
    if (at === to) { const out: string[] = []; for (let x: string | null | undefined = at; x; x = came.get(x)) out.unshift(relative(ROOT, x)); return out; }
    if (look(at).server) continue;
    for (const d of look(at).deps) if (!came.has(d)) { came.set(d, at); queue.push(d); }
  }
  return null;
}
const all = ['app', 'components', 'lib'].flatMap((d) => readdirSync(join(ROOT, d), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => join(ROOT, d, f)));
const clients = all.filter((f) => look(f).client);
let bad = 0;
for (const h of HEAVY) {
  const target = join(ROOT, h); if (!existsSync(target)) { bad++; console.log(`FAIL ${h} is gone: name its new place in this test`); continue; }
  const ways = clients.filter((c) => !MAY[h]?.includes(relative(ROOT, c))).map((c) => way(c, target)).filter((w) => w !== null); bad += ways.length;
  console.log(`${ways.length ? 'FAIL' : 'ok  '} ${h}${ways.map((w) => `\n       ${w.join(' > ')}`).join('')}`);
}
// The reading itself works: a component is known to reach the small dictionary helpers, and the server module does reach both languages.
const sees = way(join(ROOT, 'components/LicenseNote.tsx'), join(ROOT, 'lib/i18n-base.ts')) && way(join(ROOT, 'lib/i18n-core.ts'), join(ROOT, 'lib/i18n-ru.ts')); if (!sees || clients.length < 50) { bad++; console.log('FAIL the test does not see the imports any more'); }
console.log(bad ? `\n${bad} wrong` : `\nall right (${clients.length} client files)`); process.exit(bad ? 1 : 0);
