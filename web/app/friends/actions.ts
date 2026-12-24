'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { badText, notEnglish } from '@/lib/clean-words';
import { friendKinds } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

async function pro() {
  const me = await getMe(); if (!me?.pro) redirect('/account');
  return { me, sb: await supabaseServer() };
}

/** The pro's own page, when the button was pressed there. */
const proPage = (back: string) => { const p = new URL(back, 'http://x').pathname; return /^\/pro\/[\w-]+$/.test(p) ? p : null; };
/** The friends page with the search that was on it (a name, a trade, a city), so the list stays after a button. */
function searchOf(back: string, tab: 'friends' | 'helpers'): URLSearchParams {
  const from = new URL(back, 'http://x').searchParams, q = new URLSearchParams({ tab });
  for (const k of ['find', 'trade', 'city']) { const v = from.get(k); if (v) q.set(k, v.slice(0, 60)); }
  return q;
}
/** Back to where the button was pressed (the friends page with its search, or the pro's own page), with one word about
 *  what happened: FRIEND_SAY in lib/friend-say.ts has the sentence. */
function backTo(f: FormData, say: string): never {
  const back = String(f.get('back') || '/friends'), page = proPage(back);
  const q = page ? new URLSearchParams() : searchOf(back, 'friends');
  q.set(page ? 'friend' : 'say', say);
  revalidatePath('/friends'); if (page) revalidatePath(page);
  redirect(`${page ?? '/friends'}?${q}#${page ? 'me-tools' : 'fr-say'}`);
}
/** Ask a pro to be friends, or say yes to the one who asked: friends are two pros who added each other. */
export async function addFriend(f: FormData) {
  if (!isLive()) return; const { me, sb } = await pro();
  const id = String(f.get('id')); const was = (await friendKinds()).get(id);
  const { error } = await sb.from('pro_contacts').insert({ pro_id: me.id, colleague_id: id });
  const m = error?.message ?? '';
  backTo(f, !error || error.code === '23505' ? (was && was !== 'outgoing' ? 'friends' : 'sent')
    : m.includes('only checked pros') ? 'checked' : m.includes('pick a checked pro') ? 'unchecked' : m.includes('you blocked') ? 'blocked' : m.includes('not taking') ? 'closed' : m.includes('friend limit') ? 'limit' : 'error');
}
/** "Decline": the request leaves my list; the sender is not told. */
export async function declineFriend(f: FormData) {
  if (!isLive()) return; const { sb } = await pro();
  const { error } = await sb.rpc('decline_friend', { other: String(f.get('id')) });
  backTo(f, error ? 'error' : 'declined');
}
/** Remove a friend, or take my request back: both sides are cleared, so nothing comes back as a new request. The button
 *  itself says which of the two it was (`was`): after a second tap there is nothing left to look at. */
export async function removeFriend(f: FormData) {
  if (!isLive()) return; const { sb } = await pro();
  const { error } = await sb.rpc('remove_friend', { other: String(f.get('id')) });
  backTo(f, error ? 'error' : f.get('was') === 'friend' ? 'removed' : 'taken');
}

// "Pros I need": my private list of pros from any trade. Only I see it.
export async function addHelper(f: FormData) {
  if (!isLive()) return; const { me, sb } = await pro();
  const id = String(f.get('id')); if (id === me.id) return;
  await sb.from('pro_helpers').upsert({ pro_id: me.id, helper_id: id }, { onConflict: 'pro_id,helper_id', ignoreDuplicates: true });
  revalidatePath('/friends');
  const back = String(f.get('back') || '/friends'), page = proPage(back); // added from the pro's own page: stay there
  redirect(page ? `${page}?helper=1#me-tools` : `/friends?${searchOf(back, 'helpers')}`);
}
/** A new personal link for a colleague: the old one stops working. */
export async function newProLink() {
  if (!isLive()) return; const { sb } = await pro();
  const { error } = await sb.rpc('my_pro_link', { fresh: true });
  revalidatePath('/friends'); redirect(`/friends?tab=friends&ok=${error ? 'nolink' : 'link'}#bring`);
}
export async function removeHelper(f: FormData) {
  if (!isLive()) return; const { me, sb } = await pro();
  await sb.from('pro_helpers').delete().eq('pro_id', me.id).eq('helper_id', String(f.get('id')));
  revalidatePath('/friends');
}
export async function saveHelperNote(f: FormData) {
  if (!isLive()) return; const { me, sb } = await pro();
  const id = String(f.get('id'));
  await sb.from('pro_helpers').update({ note: String(f.get('note') ?? '').trim().slice(0, 200) }).eq('pro_id', me.id).eq('helper_id', id);
  revalidatePath('/friends');
  redirect(`/friends?${new URLSearchParams({ tab: 'helpers', ok: id })}`); // show "Saved" on that row
}

// Useful stores and tools: advice for pros of my trade.
export async function addTip(f: FormData) {
  if (!isLive()) return; const { sb } = await pro();
  const kind = f.get('kind') === 'tool' ? 'tool' : 'store'; const back = `/friends?tab=${kind}s`;
  const name = String(f.get('name') ?? '').trim().slice(0, 80), place = String(f.get('place') ?? '').trim().slice(0, 60), note = String(f.get('note') ?? '').trim().slice(0, 300);
  let url: string | null = String(f.get('url') ?? '').trim().slice(0, 300) || null;
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (url) url = url.replace(/^http:\/\//i, 'https://');
  const all = `${name} ${place} ${note}`;
  const err = name.length < 2 ? 'name' : badText(all) ? 'words' : notEnglish(all) ? 'english' : url && /\s/.test(url) ? 'url' : null;
  if (err) redirect(`${back}&err=${err}`);
  const { error } = await sb.from('pro_tips').insert({ kind, name, place, note, url });
  if (error) redirect(`${back}&err=${/limit/.test(error.message) ? 'limit' : /verified/.test(error.message) ? 'verified' : /english/.test(error.message) ? 'english' : /words/.test(error.message) ? 'words' : 'save'}`);
  revalidatePath('/friends'); redirect(back);
}
export async function deleteTip(f: FormData) {
  if (!isLive()) return; const { me, sb } = await pro();
  await sb.from('pro_tips').delete().eq('id', Number(f.get('id'))).eq('pro_id', me.id);
  revalidatePath('/friends');
}
export async function voteTip(f: FormData) {
  if (!isLive()) return; const { me, sb } = await pro();
  const id = Number(f.get('id'));
  if (f.get('on') === '1') await sb.from('pro_tip_votes').insert({ tip_id: id });
  else await sb.from('pro_tip_votes').delete().eq('tip_id', id).eq('user_id', me.id);
  revalidatePath('/friends');
}
