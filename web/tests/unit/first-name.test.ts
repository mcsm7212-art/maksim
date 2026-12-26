// The name of a guest is judged before a code is sent, by the rule of the database (public.site_name, 0111: the same lists in
// supabase/tests/01_rules_test.sql).  Run: npx tsx --conditions=react-server tests/unit/first-name.test.ts
import { cleanName, nameError, siteName } from '../../lib/first-name';
import { SITE_PERSON_ERROR } from '../../lib/claim-errors';

let bad = 0; const ok = (words: string, is: boolean) => { if (!is) bad += 1; console.log(`${is ? 'ok  ' : 'FAIL'} ${words}`); };
for (const x of ['NovaFides', 'Nova Fides', 'the N.O.V.A. fides team', 'N0va F1des', 'NОVА FІDЕS', 'НоваФидес', 'Команда Нова Фидес', 'ΝοvaFides', 'Nóva Fídes', 'Nova\u200bFides', 'ＮｏｖａＦｉｄｅｓ', 'novafide$', 'Nova|Fides', 'И0VАFlDЕ5']) ok(`the site's name: ${x}`, siteName(x));
for (const x of ['Nova Plumbing', 'Fides Electric', 'Nova Fix Desk', 'Nova Fidelity', 'Fides Nova', 'Innovation Fixes', 'Новый Фидер', 'Ada Nova', '']) ok(`another name: ${x || '(none)'}`, !siteName(x));
ok('a name without letters is no name', nameError(' 12 ') === 'Please write your name: the pro sees it.' && cleanName('  Ann \n Lee ') === 'Ann Lee');
ok('the name of the site is refused in words', nameError('Nova Fides') === SITE_PERSON_ERROR);
ok('a person\'s name is fine', nameError('José Peña') === null && nameError('Ли') === null);
if (bad) { console.log(`${bad} failed`); process.exit(1); }
console.log('all passed');
