import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LOST, silent } from './lost';

/** Why a request, a chat or a message did not go through, as one short word (it can stand in an address: ?chat=blocked).
 *  own: the sender's own page or company; blocked: the sender blocked this person; closed: they take no messages from the
 *  sender now; gone: there is no such page any more; busy: too many new chats today for a new account; lost: no answer came, so nobody
 *  knows (never in an address: the form stays, and pressed once more it is one request). */
export type WhyNot = 'own' | 'blocked' | 'closed' | 'gone' | 'busy' | 'error' | 'lost';
/** The database's refusal as that word. */
export const whyNot = (m: string | null | undefined): WhyNot => {
  const x = m ?? '';
  return x.includes('own chat') ? 'own' : x.includes('you blocked') ? 'blocked' : /not accepting messages|chat closed|not available/.test(x) ? 'closed'
    : /not approved|nobody to write|account closed/.test(x) ? 'gone' : x.includes('too many new chats') ? 'busy' : 'error';
};

/** The same said to the sender (as errors of a form are: the English text is the key). */
export const WHY_SAY: Record<WhyNot, string> = {
  own: 'This is your own page: choose another pro.', blocked: 'You blocked this person. Unblock them first: My account → Who can contact me.', closed: 'This pro does not take messages right now.',
  gone: 'This pro is not available.', busy: 'You opened too many new chats in the last 24 hours. You can open new ones later. The chats you already have stay open.', error: 'Could not send. Please try again.', lost: LOST,
};

/** `same`: this very request stood in the chat already, so nothing went out a second time. */
export type Sent = { conv: string; same: boolean; why?: undefined } | { conv?: undefined; why: WhyNot };

/**
 * A client's request to one chosen pro, before any price is agreed: it opens (or reuses) the chat with that pro
 * and posts the job, area and photos there, so the pro can answer or send a quote right away.
 * `ref` = the pro's work example the client started from ("I have the same problem").
 * The request itself is noted first (work_requests): it is what makes a chat between two pros a client chat, with quotes,
 * and not a chat of colleagues (database: is_colleague_chat, 0093).
 * The same words to the same pro within a day are one request: a second tap, or a send repeated after a lost answer, adds
 * only the photos that are not in the chat yet. One step in the database (send_request, 0109), so two sends at the same moment
 * cannot both find nothing and both write.
 */
export async function sendRequest(sb: SupabaseClient, clientId: string, proId: string, msg: string, photos: string[], ref?: { post?: string | null; photo?: string | null }): Promise<Sent> {
  if (clientId === proId) return { why: 'own' };
  const { data, error } = await sb.rpc('send_request', { p_pro: proId, words: msg, shots: photos.slice(0, 6), p_post: ref?.post ?? null, p_photo: ref?.photo ?? null });
  const got = data as { conv?: string; same?: boolean } | null;
  return error || !got?.conv ? { why: silent(error) ? 'lost' : whyNot(error?.message) } : { conv: got.conv, same: Boolean(got.same) };
}
