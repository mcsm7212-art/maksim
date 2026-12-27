// The sum agreed in person (lib/quote-say agreedSum): a database that gives no answer has not refused anything, so the page keeps
// the key of that send and the next press finds the same quote. Run: npx tsx --conditions=react-server tests/unit/quote-say.test.ts
import { LOST_PRESS } from '../../lib/lost';
import { agreedSum, chatError } from '../../lib/quote-say';
let bad = 0, n = 0; const is = (what: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };
const id = '10000000-0000-4000-8000-000000000001', key = '10000000-0000-4000-8000-000000000002', chat = '10000000-0000-4000-8000-000000000003';
type A = { data?: unknown; error?: { code: string; message: string } | null }; const visit: A = { data: { service_id: 'faucet-replacement' }, error: null };
const sb = (read: A, sent: A = { data: chat, error: null }) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => read }) }) }), rpc: async () => sent }) as never;
const err = (code: string, message = 'x'): A => ({ data: null, error: { code, message } }); const lost = { error: LOST_PRESS, lost: true }, no = { error: 'Could not send. Please try again.' };
void (async () => {
  is('it goes out', await agreedSum(sb(visit), id, '$1,240.50', key), { sum: 1240.5, chat });
  is('the visit could not be read: no answer', [await agreedSum(sb(err('')), id, '240', key), await agreedSum(sb(err('57P01')), id, '240', key), await agreedSum(sb(err('PGRST002')), id, '240', key)], [lost, lost, lost]);
  is('there is no such visit, or it is not theirs', [await agreedSum(sb({ data: null, error: null }), id, '240', key), await agreedSum(sb(err('42501')), id, '240', key)], [no, no]);
  is('the send had no answer', await agreedSum(sb(visit, err('')), id, '240', key), lost);
  is('the client has said no: a refusal', [(await agreedSum(sb(visit, err('P0001', 'sum answered: this quote is not open any more')), id, '240', key)).lost, (await agreedSum(sb(visit, err('P0001', 'sum answered: this quote is not open any more')), id, '240', key)).error?.startsWith('This sum is not open any more')], [undefined, true]);
  is('a sum that is none', [(await agreedSum(sb(visit), id, '0', key)).error, (await agreedSum(sb(visit), id, 'a lot', key)).error], ['Check the amounts: type them like 12.50.', 'Check the amounts: type them like 12.50.']);
  // Why the chat of a job did not open: the pro reads about a client, the client about the pro or the office (never "You blocked this client").
  const pro = (m: string) => chatError(m), cl = (m: string) => chatError(m, 'pro'), off = (m: string) => chatError(m, 'office');
  is('blocked by oneself', [pro('you blocked this client').startsWith('You blocked this client'), cl('you blocked this pro'), off('you blocked this pro')], [true, 'You blocked this person. Unblock them first: My account → Who can contact me.', 'You blocked this person. Unblock them first: My account → Who can contact me.']);
  is('blocked by the other side', [pro('not accepting messages'), cl('not accepting messages'), off('not accepting messages')], ['This person is not accepting messages right now.', 'This pro does not take messages right now.', 'The office is not accepting messages right now.']);
  is('the other side is gone', [cl('account closed: this pro closed the account'), cl('not your job')], ['This pro is not available.', 'This job has changed since the page was opened. Reload the page to see where it stands now.']);
  is('nobody knows why', [cl(''), cl('something odd')], ['Something went wrong. Please try again.', 'Something went wrong. Please try again.']);
  console.log(bad ? `${bad} of ${n} failed` : `${n} checks of the agreed sum and of a chat that stays shut passed`); process.exit(bad ? 1 : 0);
})();
