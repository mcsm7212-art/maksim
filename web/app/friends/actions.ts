'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { signInAgain } from '@/lib/again';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { badText, nonLatin, notEnglish } from '@/lib/clean-words';
import { firstAt, LOST, LOST_PRESS, pressedAgain, refused, WENT_FIRST } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { friendKinds } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

type S = { error?: string; ok?: string } | undefined;
const NOT_SAVED = 'Could not save. Try again.';
/** Refused, or no answer at all: then nobody knows whether it was saved (lib/lost). */
const notSaved = (e: { code?: string }, lost = LOST_PRESS) => ({ error: refused(e.code) ? NOT_SAVED : lost });
/** The page is drawn anew once the database has answered. Without its answer it stays as it is: a new drawing would find nothing either, and take
 *  the form and its words away together with the error. */
const redraw = (e: { code?: string } | null) => { if (!e || refused(e.code)) revalidatePath('/friends'); };
/** No answer of the database: the page with the button stays as it is and says so under it. What was refused is said on the page it leads back to. */
const silent = (e: { code?: string } | null): S => (e && !refused(e.code) ? { error: LOST_PRESS } : undefined);
/** The signed-in pro. Signed out meanwhile (the page stood open): after the sign-in the page of the button opens again, and
 *  for "Add as a friend" it says to press it once more. */
async function pro(f?: FormData, again?: 'friend') {
  const me = await getMe();
  if (!me) { const back = String(f?.get('back') ?? ''), page = proPage(back) ?? (back.startsWith('/friends?') ? back : '/friends'); redirect(again ? signInAgain(page, again) : `/login?next=${encodeURIComponent(page)}`); }
  if (!me.pro) redirect('/account');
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
 *  what happened and about whom: FRIEND_SAY in lib/friend-say.ts has the sentence, app/friends/Said.tsx shows it in the row. */
function backTo(f: FormData, say: string, tab: 'friends' | 'helpers' = 'friends'): never {
  const back = String(f.get('back') || '/friends'), page = proPage(back);
  const q = page ? new URLSearchParams() : searchOf(back, tab);
  q.set(page ? 'friend' : 'say', say); if (!page) q.set('who', String(f.get('id')).slice(0, 40));
  revalidatePath('/friends'); if (page) revalidatePath(page);
  redirect(`${page ?? '/friends'}?${q}${page ? '#me-tools' : ''}`);
}
/** Ask a pro to be friends, or say yes to the one who asked: friends are two pros who added each other. */
async function addFriend(f: FormData): Promise<S> {
  if (!isLive()) return; const { me, sb } = await pro(f, 'friend');
  const id = String(f.get('id'));
  const { error } = await sb.from('pro_contacts').insert({ pro_id: me.id, colleague_id: id });
  const m = error?.message ?? ''; if (silent(error)) return silent(error);
  // (read after it: a request the other one took back a moment before this "Accept" is not there any more, and this is a request of one's own then)
  backTo(f, !error || error.code === '23505' ? ((await friendKinds()).get(id) === 'friend' ? 'friends' : 'sent')
    : m.includes('only checked pros') ? 'checked' : m.includes('pick a checked pro') ? 'unchecked' : m.includes('you blocked') ? 'blocked' : m.includes('not taking') ? 'closed' : m.includes('friend limit') ? 'limit' : 'error');
}
/** "Decline": the request leaves my list; the sender is not told. */
async function declineFriend(f: FormData): Promise<S> {
  if (!isLive()) return; const { sb } = await pro(f);
  const other = String(f.get('id')), { error } = await sb.rpc('decline_friend', { other });
  // (said yes to on another page meanwhile: the database leaves a friend alone, and then nothing was declined)
  if (silent(error)) return silent(error); backTo(f, error ? 'error' : (await friendKinds()).get(other) === 'friend' ? 'already' : 'declined');
}
/** Remove a friend, or take my request back: both sides are cleared, so nothing comes back as a new request. The button
 *  itself says which of the two it was (`was`): after a second tap there is nothing left to look at. */
async function removeFriend(f: FormData): Promise<S> {
  if (!isLive()) return; const { sb } = await pro(f);
  const asked = f.get('was') !== 'friend', { error } = await sb.rpc('remove_friend', { other: String(f.get('id')), asked });
  // (a request that was accepted meanwhile is a friendship: "Take back" on an old page does not end it, 0111)
  if (silent(error)) return silent(error); backTo(f, /accepted meanwhile/.test(error?.message ?? '') ? 'accepted' : error ? 'error' : asked ? 'taken' : 'removed');
}

// "Pros I need": my private list of pros from any trade. Only I see it.
async function addHelper(f: FormData): Promise<S> {
  if (!isLive()) return; const { me, sb } = await pro(f);
  const id = String(f.get('id')); if (id === me.id) return;
  const { error } = await sb.from('pro_helpers').upsert({ pro_id: me.id, helper_id: id }, { onConflict: 'pro_id,helper_id', ignoreDuplicates: true });
  const page = proPage(String(f.get('back') || '/friends')); // added from the pro's own page: stay there
  if (silent(error)) return silent(error); if (error || !page) backTo(f, error ? 'error' : 'added', 'helpers');
  revalidatePath('/friends'); redirect(`${page}?helper=1#me-tools`);
}
const DO = { add: addFriend, decline: declineFriend, remove: removeFriend, need: addHelper };
/** The same behind a button that keeps its page when there is no signal (components/Press, ConfirmStep act): the field `do` says which one. */
export async function friendStep(_p: S, f: FormData): Promise<S> {
  const k = String(f.get('do')); return Object.hasOwn(DO, k) ? DO[k as keyof typeof DO](f) : undefined;
}
/** A new personal link for a colleague: the old one stops working. */
export async function newProLink(): Promise<S> {
  if (!isLive()) return; const { sb } = await pro();
  const { error } = await sb.rpc('my_pro_link', { fresh: true });
  if (error) return notSaved(error);
  revalidatePath('/friends'); redirect('/friends?tab=friends&ok=link#bring');
}
/** Who of the other pros may write to me (Settings → Who can contact me). */
export async function saveChatMode(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return; const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  if (!me.pro) return { error: NOT_SAVED };
  const mode = String(f.get('mode')); if (!['all', 'contacts', 'off'].includes(mode)) return { error: NOT_SAVED };
  const { error } = await (await supabaseServer()).from('pros').update({ colleague_chat: mode }).eq('id', me.id);
  if (!error || refused(error.code)) revalidatePath('/account/contact');
  redraw(error); return error ? notSaved(error, LOST) : { ok: 'Saved.' };
}
export async function removeHelper(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return; const { me, sb } = await pro();
  const { error } = await sb.from('pro_helpers').delete().eq('pro_id', me.id).eq('helper_id', String(f.get('id')));
  redraw(error); return error ? notSaved(error) : undefined;
}
/** My note about one pro is saved in its row: what was typed in the other rows stays. */
export async function saveHelperNote(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return; const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const { error } = await (await supabaseServer()).from('pro_helpers').update({ note: formText(f.get('note'), 200) }).eq('pro_id', me.id).eq('helper_id', String(f.get('id')));
  redraw(error); return error ? notSaved(error, LOST) : { ok: 'Saved.' };
}

/** A link somebody typed: https, and a host with a dot in it ("abc" and "not sure" are no address). null: not a link. */
function webLink(typed: string): string | null {
  const s = /^https?:\/\//i.test(typed) ? typed.replace(/^http:\/\//i, 'https://') : `https://${typed}`;
  try { return !/\s/.test(s) && /^([\w-]+\.)+[a-z][a-z0-9-]+$/i.test(new URL(s).hostname) ? s : null; } catch { return null; }
}
/** The same name in other letters, dots and spaces: "Home Depot" and "home-depot". */
const same = (a: string, b: string) => { const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); return flat(a) === flat(b); };
const TIP_SAY: [RegExp, string][] = [[/limit/, 'You have reached the limit of 40 tips.'], [/verified/, 'Tips open once your profile is verified.'],
  [/english/, 'Write in English (Latin letters), please.'], [/words/, 'Please remove rude or offensive words: other pros read this.']];
// Useful stores and tools: advice for pros of my trade.
export async function addTip(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return; const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const kind = f.get('kind') === 'tool' ? 'tool' : 'store', typed = String(f.get('url') ?? '').trim();
  const name = String(f.get('name') ?? '').trim().slice(0, 80), place = String(f.get('place') ?? '').trim().slice(0, 60), note = formText(f.get('note'), 300);
  if (name.length < 2) return { error: 'Write the name.' };
  if (badText(`${name} ${place} ${note}`)) return { error: 'Please remove rude or offensive words: other pros read this.' };
  if (nonLatin(`${name} ${place}`) || notEnglish(note)) return { error: 'Write in English (Latin letters), please.' }; // (a store may have a Spanish name)
  const url = typed ? webLink(typed) : null; if (typed && (!url || url.length > 300)) return { error: 'The link looks wrong. Copy it from the address bar.' };
  const sb = await supabaseServer();
  // the same tool, or the same store in the same town: one line gathers the votes
  const { data: list, error: unread } = await sb.from('pro_tips').select('pro_id, name, place, note, url, created_at').eq('kind', kind).limit(500); if (unread) return { error: NOT_SAVED };
  const twin = (list ?? []).filter((x) => same(x.name, name) && (kind === 'tool' || !place || !x.place || same(x.place, place)));
  // (pressed once more because no answer came: the tip of the first press stands there, as it was written then)
  const first = pressedAgain(f) ? twin.find((x) => x.pro_id === me.id && Date.parse(x.created_at) >= firstAt(f)) : undefined;
  if (first) { revalidatePath('/friends'); return first.name === name && first.place === place && first.note === note && first.url === url ? { ok: 'Added to the list.' } : { error: WENT_FIRST }; }
  if (twin.length) return { error: twin.some((x) => x.pro_id === me.id) ? 'You have added this one already: it is in the list below.' : 'This one is in the list already. Press 👍 beside it if you recommend it too.' };
  const { error } = await sb.from('pro_tips').insert({ kind, name, place, note, url });
  if (error) { const why = TIP_SAY.find(([re]) => re.test(error.message))?.[1]; return why ? { error: why } : notSaved(error, LOST); }
  revalidatePath('/friends'); return { ok: 'Added to the list.' };
}
export async function deleteTip(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return; const { me, sb } = await pro();
  const { error } = await sb.from('pro_tips').delete().eq('id', Number(f.get('id'))).eq('pro_id', me.id);
  redraw(error); return error ? notSaved(error) : undefined;
}
export async function voteTip(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return; const { me, sb } = await pro();
  const id = Number(f.get('id'));
  const { error } = f.get('on') === '1' ? await sb.from('pro_tip_votes').insert({ tip_id: id }) : await sb.from('pro_tip_votes').delete().eq('tip_id', id).eq('user_id', me.id);
  redraw(error); return error && error.code !== '23505' ? notSaved(error) : undefined;
}
