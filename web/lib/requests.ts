import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Why a request, a chat or a message did not go through, as one short word (it can stand in an address: ?chat=blocked).
 *  own: the sender's own page or company; blocked: the sender blocked this person; closed: they take no messages from the
 *  sender now; gone: there is no such page any more; busy: too many new chats today for a new account. */
export type WhyNot = 'own' | 'blocked' | 'closed' | 'gone' | 'busy' | 'error';
/** The database's refusal as that word. */
export const whyNot = (m: string | null | undefined): WhyNot => {
  const x = m ?? '';
  return x.includes('own chat') ? 'own' : x.includes('you blocked') ? 'blocked' : /not accepting messages|chat closed|not available/.test(x) ? 'closed'
    : /not approved|nobody to write|account closed/.test(x) ? 'gone' : x.includes('too many new chats') ? 'busy' : 'error';
};

/** The same said to the sender (as errors of a form are: the English text is the key). */
export const WHY_SAY: Record<WhyNot, string> = {
  own: 'This is your own page: choose another pro.', blocked: 'You blocked this person. Unblock them first: My account → Who can contact me.', closed: 'This pro does not take messages right now.',
  gone: 'This pro is not available.', busy: 'You opened too many new chats today. Tomorrow you can open new ones. The chats you already have stay open.', error: 'Could not send. Please try again.',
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
 * only the photos that are not in the chat yet.
 */
export async function sendRequest(sb: SupabaseClient, clientId: string, proId: string, msg: string, photos: string[], ref?: { post?: string | null; photo?: string | null }): Promise<Sent> {
  if (clientId === proId) return { why: 'own' };
  const find = () => sb.from('conversations').select('id').eq('client_id', clientId).eq('pro_id', proId).is('company_id', null).is('peer_id', null).maybeSingle();
  let { data: conv } = await find();
  const { data: mine } = conv ? await sb.from('messages').select('body, photo_url').eq('conversation_id', conv.id).eq('sender_id', clientId).gte('created_at', new Date(Date.now() - 864e5).toISOString()) : { data: null };
  const same = Boolean(mine?.some((m) => m.body === msg)); const left = photos.slice(0, 6).filter((u) => !mine?.some((m) => m.photo_url === u));
  if (!same) {
    const { error } = await sb.from('work_requests').insert({ client_id: clientId, pro_id: proId, post_id: ref?.post ?? null, photo_id: ref?.photo ?? null, conversation_id: conv?.id ?? null });
    if (error?.message.includes('blocked:')) return { why: whyNot(error.message) };
  }
  if (!conv) {
    const { data, error } = await sb.from('conversations').insert({ client_id: clientId, pro_id: proId }).select('id').single();
    if (error && error.code !== '23505') return { why: whyNot(error.message) };
    conv = data ?? (await find()).data; // 23505: the chat was opened at the same moment in another tab
  }
  if (!conv) return { why: 'error' };
  const rows = [...(same ? [] : [{ conversation_id: conv.id, sender_id: clientId, body: msg, photo_url: null as string | null }]),
    ...left.map((u) => ({ conversation_id: conv!.id, sender_id: clientId, body: '', photo_url: u }))];
  if (!rows.length) return { conv: conv.id, same: true };
  const { error } = await sb.from('messages').insert(rows);
  return error ? { why: whyNot(error.message) } : { conv: conv.id, same: false };
}
/** The same when only the chat matters: its id, or null when nothing was sent. */
export const requestToPro = async (...a: Parameters<typeof sendRequest>): Promise<string | null> => (await sendRequest(...a)).conv ?? null;
