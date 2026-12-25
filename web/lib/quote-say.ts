import 'server-only';
import { parseMoney } from './money';
import { JOB_NAME_COLS, jobName } from './job-name';
import { jobStepError, orderSay } from './orders';
import type { supabaseServer } from './supabase/server';
import { dealError } from './text-rules';
import { blockedSay } from './things';

/** Why the database refused a quote, in words for the pro. */
export function quoteError(m: string): string {
  const no = dealError(m) ?? blockedSay(m); if (no) return no;
  if (m.includes('not your client chat')) return 'This is a chat between two pros. A quote goes to a client, in the chat with that client.';
  if (m.includes('total below zero')) return 'The discount is bigger than the total.';
  if (m.includes('total is zero')) return 'This quote comes to $0. Write what the job costs.';
  if (/account closed/i.test(m)) return 'This client closed the account, so nobody can accept a quote.';
  if (m.includes('needs a permit')) return 'This job needs a permit, so it needs a CSLB license. Without one you can only quote jobs under $1,000 with no permit. Add your license in “Edit profile”.';
  if (m.includes('license needed')) return 'Without a CSLB license you can only quote jobs under $1,000 in total (labor and materials). Lower the total or add your license in “Edit profile”.';
  if (m.includes('valid until is in the past')) return 'The “valid until” date has passed. Pick today or a later day.';
  if (m.includes('english only: duration')) return 'Write how long the job takes in English, please.';
  if (/pick how long/i.test(m)) return 'Choose how long the visit takes.';
  if (m.includes('quote to replace is no longer open')) return 'The quote you chose to replace is no longer open: the client may have just answered it. Reload the chat and choose again.';
  if (m.includes('bad quote line')) return 'Check the lines: each needs a description and an amount like 12.50.';
  if (m.includes('not your job')) return 'This job is no longer open for you: it was finished, cancelled or given to another technician. Reload the chat to see it as it is now.';
  return orderSay(m);
}
/** Why the chat with the client of a job did not open (open_job_chat, 0091), in words for the pro. */
export function chatError(m: string): string {
  if (m.includes('not accepting messages')) return 'This person is not accepting messages right now.';
  if (m.includes('you blocked this client')) return 'You blocked this client, so the chat cannot open. Unblock them in “Who can contact me” first.';
  if (m.includes('page not approved')) return 'Your page is hidden from clients: it was not approved. Our message about it is in Notifications.';
  return jobStepError(m);
}

/** "Start work" without an accepted quote: the sum the two agreed on in person goes to the client as a quote for this job, in the
 *  job's chat. Both have it in writing, and the client's one tap makes it the agreed price. `key`: the same send twice is one quote. */
export async function agreedSum(sb: Awaited<ReturnType<typeof supabaseServer>>, id: string, sum: string, key: string): Promise<{ error?: string; sum?: number; chat?: string }> {
  if (![id, key].every((x) => /^[0-9a-f-]{36}$/i.test(String(x)))) return { error: 'Could not send. Please try again.' };
  const total = parseMoney(String(sum ?? '').trim().slice(0, 14)); if (!(total > 0) || total > 500000) return { error: 'Check the amounts: type them like 12.50.' };
  const { data: b } = await sb.from('bookings').select(JOB_NAME_COLS).eq('id', id).maybeSingle(); if (!b) return { error: 'Could not send. Please try again.' };
  const { data: chat, error: noChat } = await sb.rpc('open_job_chat', { b_id: id }); if (noChat || !chat) return { error: chatError(noChat?.message ?? '') };
  const title = jobName(b as any, 'en', 'Job by agreement').slice(0, 80); // the pro's words or the catalog's, in English as every quote
  const { error } = await sb.rpc('send_quote', { conv: chat, title, lines: [{ kind: 'labor', label: title, amount: total }], includes: null, notes: null, valid_until: null, service: null, booking: id,
    dur: null, hrs: null, replace_id: null, separate: false, permit: null, submit_key: key });
  if (error) return { error: quoteError(error.message) };
  return { sum: total, chat };
}
