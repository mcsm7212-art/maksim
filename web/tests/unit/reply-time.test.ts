// How fast a pro answers, in the same words on every page (lib/reply-time), and who bills a job (lib/invoices mayBill, as can_bill in the database).
// Run: npx tsx --conditions=react-server tests/unit/reply-time.test.ts
import { replyTime } from '../../lib/reply-time';
import { mayBill } from '../../lib/invoices';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const tr = (s: string) => s, say = (m: number, lang: 'en' | 'es' | 'ru' = 'en') => replyTime(m, tr, lang).replace(/\u00a0/g, ' ');
is('minutes', [say(0), say(0.4), say(1), say(25), say(59)], ['1 min', '1 min', '1 min', '25 min', '59 min']);
is('hours, to the nearest half', [say(60), say(74), say(75), say(95), say(120), say(600)], ['1 h', '1 h', '1.5 h', '1.5 h', '2 h', '10 h']);
is('days', [say(1430), say(1440), say(2880)], ['1 day', '1 day', '2 days']);
is('Russian writes a comma', [say(95, 'ru'), say(2880, 'ru')], ['1,5 h', '2 дня']);
is('the number and its word stay on one line', replyTime(25, tr, 'en'), '25\u00a0min');

const me = (id: string, ...companies: [string, string][]) => ({ id, companies: companies.map(([c, role]) => ({ id: c, role })) });
const own = { pro_id: 'tim', company_id: null }, firm = { pro_id: 'tim', company_id: 'co' };
is('an own job: its pro alone', [mayBill(me('tim'), own), mayBill(me('olga', ['co', 'owner']), own)], [true, false]);
is('a job of a company: its office', [mayBill(me('olga', ['co', 'owner']), firm), mayBill(me('mila', ['co', 'manager']), firm), mayBill(me('zoe', ['other', 'owner']), firm)], [true, true, false]);
is('its technician while on the team', [mayBill(me('tim', ['co', 'technician']), firm), mayBill(me('tom', ['co', 'technician']), firm)], [true, false]);
is('who left the team', [mayBill(me('tim'), firm), mayBill(me('tim', ['other', 'technician']), firm)], [false, false]);
console.log(bad ? `${bad} of ${n} failed` : `${n} checks of the time to answer and of who bills passed`); process.exit(bad ? 1 : 0);
