// Words of several lines, as a browser sends them (lib/form-words). Run: npx tsx --conditions=react-server tests/unit/form-words.test.ts
import { formText } from '../../lib/form-words';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
void (async () => {
  /** What the server reads of a field, after the way of a real form. */
  const sent = async (words: string) => { const f = new FormData(); f.set('words', words); return (await new Response(f).formData()).get('words'); };
  const full = `${'a'.repeat(120)}\n`.repeat(4) + 'IBAN 12345678 end'.padStart(16, ' '); // four line breaks
  is('a line break travels as two signs', await sent('a\nb'), 'a\r\nb');
  is('a text of exactly the limit keeps its end', formText(await sent(full), full.length), full);
  is('one sign more is cut at the limit', formText(await sent(`${full}x`), full.length), full);
  is('line breaks of all kinds', formText('a\r\nb\rc\nd\r\n\r\ne', 100), 'a\nb\nc\nd\n\ne');
  is('the space around it does not count', formText('\r\n  a b \r\n', 3), 'a b');
  is('nothing sent', [formText(null, 10), formText(undefined, 10), formText('', 10), formText(' \r\n ', 10)], ['', '', '', '']);
  console.log(bad ? `${bad} of ${n} failed` : `${n} checks of the words of a form passed`); process.exit(bad ? 1 : 0);
})();
