import 'server-only';
import { LOST_PRESS, refused } from './lost';
import { parseMoney } from './money';
import { JOB_NAME_COLS, jobName } from './job-name';
import { jobStepError, orderSay } from './orders';
import { WHY_SAY, whyNot } from './requests';
import { PAGE_STOPPED } from './stopped';
import type { supabaseServer } from './supabase/server';
import { dealError } from './text-rules';
import { blockedSay } from './things';

/** Why the database refused a quote, in words for the pro. */
export function quoteError(m: string): string {
  const no = dealError(m) ?? blockedSay(m); if (no) return no;
  if (m.includes('page stopped')) return PAGE_STOPPED;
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
/** Why the chat with the client of a job did not open (open_job_chat, 0091), in words for the pro; or for the job's client, who opens it when no
 *  page of the other side is left to write from (`client`: whom they write to). */
export function chatError(m: string, client?: 'pro' | 'office'): string {
  if (client) {
    const why = whyNot(m); // (what they read when they write from a page)
    return m.includes('not your job') ? 'This job has changed since the page was opened. Reload the page to see where it stands now.'
      : why === 'closed' && client === 'office' ? 'The office is not accepting messages right now.' : why === 'error' ? 'Something went wrong. Please try again.' : WHY_SAY[why];
  }
  if (m.includes('not accepting messages')) return 'This person is not accepting messages right now.';
  if (m.includes('you blocked this client')) return 'You blocked this client, so the chat cannot open. Unblock them in “Who can contact me” first.';
  if (m.includes('page not approved')) return 'NovaFides closed your page, so this chat cannot open. The reason is in Notifications.';
  return jobStepError(m);
}

/** Why the sum agreed in person did not go out: the chat could not open, or the quote was refused. */
const sumError = (m: string) => (/sum answered/i.test(m) ? 'This sum is not open any more: the client said no to it, or it was taken back in the chat. If you agree on it now, press the button again: it goes out as a new quote.'
  : /quote changed/i.test(m) ? 'Another quote for this job is with the client already, or they have accepted one. Reload the page to see it.'
  : /not accepting|you blocked|not approved|company job|job is closed|not your job|account closed|time changed|technician changed/i.test(m) ? chatError(m) : quoteError(m));

/** "Start work" without an accepted quote: the sum the two agreed on in person goes to the client as a quote for this job, in the
 *  job's chat. Both have it in writing, and the client's one tap makes it the agreed price. One step in the database
 *  (send_agreed_sum, 0109). `key`: the same send twice is one quote; `mine`: the keys of the sums this page has sent, the only
 *  quotes a corrected sum takes the place of: one that came from the office or was accepted meanwhile stays. `seen`: the time and the
 *  technician of the visit as the page showed them: a visit that has moved, or is somebody else's now, gets no sum from it. */
export async function agreedSum(sb: Awaited<ReturnType<typeof supabaseServer>>, id: string, sum: string, key: string, mine: string[] = [], seen: { start?: string; pro?: string } = {}): Promise<{ error?: string; /** no answer: it may have gone */ lost?: boolean; sum?: number; chat?: string }> {
  if (![id, key].every((x) => /^[0-9a-f-]{36}$/i.test(String(x)))) return { error: 'Could not send. Please try again.' };
  const total = parseMoney(String(sum ?? '').trim().slice(0, 14)); if (!(total > 0) || total > 500000) return { error: 'Check the amounts: type them like 12.50.' };
  const { data: b, error: e0 } = await sb.from('bookings').select(JOB_NAME_COLS).eq('id', id).maybeSingle(); if (e0 && !refused(e0.code)) return { error: LOST_PRESS, lost: true };
  if (!b) return { error: 'Could not send. Please try again.' };
  const title = jobName(b as any, 'en', 'Job by agreement').slice(0, 80); // the pro's words or the catalog's, in English as every quote
  const { data: chat, error } = await sb.rpc('send_agreed_sum', { b_id: id, title, total, submit_key: key, mine: mine.slice(-20), seen_start: seen.start ?? null, seen_pro: seen.pro ?? null });
  if (error && !refused(error.code)) return { error: LOST_PRESS, lost: true };
  return error || !chat ? { error: sumError(error?.message ?? '') } : { sum: total, chat };
}
