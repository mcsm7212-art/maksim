'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { signInAgain } from '@/lib/again';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { goneSay } from '@/lib/gone';
import { failed, firstPress, justNow, LOST_PRESS, pressedAgain, refused, WENT_FIRST } from '@/lib/lost';
import { openRefusal, openTextError } from '@/lib/open-text';
import { dropPhotos, placedFrom, placePhotos } from '@/lib/photo-place';
import { ownClosedPhoto, ownPhotoUrl } from '@/lib/photos';
import { safePath } from '@/lib/safe-path';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';

export type SocialState = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.', NOT_SAVED = 'Could not save. Please try again.';
/** `again`: what a guest pressed (lib/again.ts). After the sign-in they are back at `next`, and the page says to press it once more. */
async function signedIn(next = '/', again?: string) {
  if (!isLive()) return null;
  const me = await getMe(); if (!me) redirect(again ? signInAgain(next, again) : `/login?next=${encodeURIComponent(next)}`);
  return me;
}
const refresh = (...paths: string[]) => paths.forEach((p) => revalidatePath(p));

// The small buttons (components/Press Mark) send what is wanted in "to", not "the other way round": pressed once more, they do the same.
/** Save a pro to "My pros", hide them, or clear (to = ''): only what the button showed (`was`). "Saved" and "Hidden" are one record: an old "Saved" took away what had been
 *  hidden in another tab since, and the pro stood in the search again. */
export async function setSave(_p: SocialState, f: FormData): Promise<SocialState> {
  const proId = String(f.get('pro') ?? ''), path = String(f.get('path') ?? '/'), status = ['saved', 'hidden'].find((x) => x === f.get('to')) ?? '', was = ['saved', 'hidden'].find((x) => x === f.get('was'));
  const me = await signedIn(path, status === 'hidden' ? 'hide' : 'save'); if (!me) return { error: DEMO };
  const sb = await supabaseServer();
  const row = () => sb.from('pro_saves').delete().eq('user_id', me.id).eq('pro_id', proId);
  const { error } = status ? await sb.from('pro_saves').upsert({ user_id: me.id, pro_id: proId, status }, { onConflict: 'user_id,pro_id' }) : await (was ? row().eq('status', was) : row());
  if (error) return { error: failed(error, NOT_SAVED, false) };
  const { data: other, error: silent } = !status && was ? await sb.from('pro_saves').select('status').eq('user_id', me.id).eq('pro_id', proId).maybeSingle() : { data: null, error: null };
  if (silent) return { error: failed(silent, NOT_SAVED, false) };
  refresh(path.split(/[?#]/)[0], '/my-pros', '/feed', '/search');
  return other ? { error: 'Changed in another tab meanwhile. The button shows how it stands now.' } : { ok: 'ok' };
}

export async function toggleLike(_p: SocialState, f: FormData): Promise<SocialState> {
  const postId = String(f.get('post') ?? ''), like = f.get('to') === '1';
  const me = await signedIn(`/feed/${postId}`, 'like'); if (!me) return { error: DEMO }; // the post's own page: there the button is not lost among others
  const sb = await supabaseServer();
  const { error } = like ? await sb.from('post_likes').insert({ post_id: postId, user_id: me.id }) : await sb.from('post_likes').delete().eq('post_id', postId).eq('user_id', me.id);
  return error && error.code !== '23505' ? { error: blockedSay(error.message) ?? (await goneSay(sb, 'posts', postId, error)) ?? failed(error, NOT_SAVED, false) } : { ok: 'ok' };
}

export async function toggleHelpful(_p: SocialState, f: FormData): Promise<SocialState> {
  const reviewId = String(f.get('review') ?? ''), on = f.get('to') === '1';
  const me = await signedIn(String(f.get('back') ?? '/'), 'helpful'); if (!me) return { error: DEMO };
  const sb = await supabaseServer();
  const { error } = on ? await sb.from('review_helpful').insert({ review_id: reviewId, user_id: me.id }) : await sb.from('review_helpful').delete().eq('review_id', reviewId).eq('user_id', me.id);
  return error && error.code !== '23505' ? { error: blockedSay(error.message) ?? (await goneSay(sb, 'reviews', reviewId, error)) ?? failed(error, NOT_SAVED, false) } : { ok: 'ok' };
}

export async function createPost(_p: SocialState, f: FormData): Promise<SocialState> {
  const me = isLive() ? await getMe() : null; if (!me) return { error: isLive() ? SIGNED_OUT : DEMO };
  if (!me.pro) return { error: 'Only pros can post.' };
  const body = formText(f.get('body'), 1000);
  const picked = f.getAll('work_url').map(String).filter((u) => ownPhotoUrl(u, me.id) || ownClosedPhoto(u, me.id)).slice(0, 6);
  if (!body && !picked.length) return { error: 'Add a photo or a few words about the job.' };
  const bad = openTextError(body); if (bad) return { error: bad };
  const sb = await supabaseServer();
  const audience = f.get('audience') === 'friends' ? 'friends' : 'public';
  const tag = audience === 'public' && f.get('tag') === 'tip' ? 'tip' : 'work'; // a question or a call for a hand has its own place (Questions, the Pro Lounge)
  // Until the profile is checked nobody else sees the post (the database keeps it so): say it, or the pro waits for likes.
  const checked = me.pro.status === 'verified', slug = me.pro.slug, posted = () => { refresh('/feed', '/friends', `/pro/${slug}`, `/${slug}`); return { ok: checked ? 'Posted.' : 'Posted. Others will see it once your profile is checked.' }; };
  // One send of the form is one post: its key stands in it (posts_submit_key, 0109). Pressed once more because no answer came, the first press may
  // have put its post up already, or do so while this one is worked on: the database takes only one of the two. With these words, photos and
  // readers it is this very post; with others the pro hears that the first one went through, and sees it. Whoever comes second cleans up behind
  // itself, and the storage keeps every file that a post shows. (Without the script a form has no key: the same words of the last ten minutes then.
  // And a page of the form that was opened after that press has another key: the one of the first press counts.)
  const sent = String(firstPress(f)?.get('submit_key') || f.get('submit_key') || ''), key = /^[0-9a-f-]{36}$/i.test(sent) ? sent : null;
  const stands = async (): Promise<SocialState | null> => {
    const all = sb.from('posts').select('body, photos, tag, audience').eq('pro_id', me.id);
    const { data, error: e } = await (key ? all.eq('submit_key', key) : all.eq('body', body).gte('created_at', justNow(f))); if (e) return { error: failed(e, 'Could not send. Please try again.') };
    const as = (x: { photos: string[] | null; audience: string }) => placedFrom(x.photos, picked, me.id, x.audience === 'friends', key);
    const first = data.filter((x) => key || as(x)); if (!first.length) return null;
    if (first.some((x) => x.body === body && x.audience === audience && x.tag === tag && as(x))) { await dropPhotos(sb, picked); return posted(); }
    refresh('/feed', '/friends', `/pro/${slug}`, `/${slug}`); return { error: WENT_FIRST };
  };
  const first = pressedAgain(f) ? await stands() : null; if (first) return first;
  const place = await placePhotos(sb, me.id, picked, 'post', audience === 'friends', key);
  if (!place) return { error: 'The photo did not upload. Check the connection and try again.' };
  const { error } = await sb.from('posts').insert({ pro_id: me.id, body, photos: place.photos, tag, audience, ...(key ? { submit_key: key } : {}) });
  if (!error) await place.saved(); else if (refused(error.code)) {
    // refused because the first press was quicker (its key, or these very words within a minute: said_twice, 0109): then its post stands there.
    // (at the limit of the day an equal post of some minutes ago is another one, sent on purpose: this one was not posted)
    await place.undo();
    if (error.message.startsWith('twice:')) { await dropPhotos(sb, picked); return posted(); }
    const now = key || pressedAgain(f) ? await stands() : null; if (now) return now;
  } // (no answer: the post may stand there, with these files)
  if (error) return { error: openRefusal(error.message) ?? (error.message.startsWith('post limit') ? 'You can post up to 3 times in 24 hours. Try again later.' : failed(error, 'Could not send. Please try again.')) };
  return posted();
}

export async function deletePost(_p: SocialState, f: FormData): Promise<SocialState> {
  const me = await signedIn('/feed'); if (!me) return { error: NOT_SAVED };
  const id = String(f.get('id'));
  const sb = await supabaseServer();
  const { data, error } = await sb.from('posts').delete().eq('id', id).select('photos, audience');
  if (error) return { error: failed(error, NOT_SAVED, false) };
  await dropPhotos(sb, (data ?? []).flatMap((r) => r.photos ?? []));
  refresh('/feed', '/friends', me.pro ? `/pro/${me.pro.slug}` : '/feed');
  // its own page is gone with it: back to the place where such posts stand
  if (String(f.get('path') ?? '') === `/feed/${id}`) redirect(data?.[0]?.audience === 'friends' ? '/friends' : '/feed');
  return { ok: 'ok' };
}

export async function recommendPro(_p: SocialState, f: FormData): Promise<SocialState> {
  // Only a checked pro vouches, and only for a checked colleague (the database checks the colleague too).
  const me = await signedIn('/'); if (!me?.pro || me.pro.status !== 'verified') return { error: 'Could not send. Please try again.' };
  const note = formText(f.get('note'), 140) || null; const bad = openTextError(note); if (bad) return { error: bad };
  const { error } = await (await supabaseServer()).from('pro_recommendations').insert({ pro_id: me.id, colleague_id: String(f.get('colleague')), note });
  if (error && error.code !== '23505') return { error: openRefusal(error.message) ?? blockedSay(error.message) ?? (error.message.includes('recommendation limit') ? 'You recommend 12 colleagues already, the most there can be. Take one back first.' : failed(error, 'Could not send. Please try again.')) };
  refresh(String(f.get('path') ?? '/'), `/pro/${me.pro.slug}`, `/${me.pro.slug}`);
  return { ok: 'ok' };
}
export async function unrecommendPro(_p: SocialState, f: FormData): Promise<SocialState> {
  const me = await signedIn(String(f.get('path') ?? '/')); if (!me?.pro) return { error: NOT_SAVED };
  const { error } = await (await supabaseServer()).from('pro_recommendations').delete().eq('pro_id', me.id).eq('colleague_id', String(f.get('colleague')));
  if (error) return { error: refused(error.code) ? NOT_SAVED : LOST_PRESS };
  refresh(String(f.get('path') ?? '/'), `/pro/${me.pro.slug}`, `/${me.pro.slug}`);
}

export async function addComment(_p: SocialState, f: FormData): Promise<SocialState> {
  const path = String(f.get('path') ?? '/feed');
  const me = isLive() ? await getMe() : null;
  if (!me && isLive() && f.get('guest') === '1') redirect(signInAgain(path, 'comment')); // the words wait in the browser (CommentForm)
  if (!me) return { error: isLive() ? SIGNED_OUT : DEMO };
  const body = formText(f.get('body'), 500);
  if (!body) return { error: 'Write a comment first.' };
  const bad = openTextError(body); if (bad) return { error: bad };
  const sb = await supabaseServer(), post = String(f.get('post'));
  // (pressed once more because no answer came: the comment of the first press stands there already)
  const there = pressedAgain(f) ? await sb.from('post_comments').select('id').eq('post_id', post).eq('user_id', me.id).eq('body', body).gte('created_at', justNow(f)).limit(1) : null;
  const { error } = there?.error || there?.data?.length ? { error: there.error } : await sb.from('post_comments').insert({ post_id: post, user_id: me.id, body });
  // (`twice`: the first press was still on its way and has put these words here a moment ago; said_twice, 0109)
  if (error && !error.message.startsWith('twice:')) return { error: openRefusal(error.message) ?? blockedSay(error.message) ?? (error.message.startsWith('comment limit') ? 'You reached the limit for 24 hours. Try again later.' : (await goneSay(sb, 'posts', post, error)) ?? failed(error, 'Could not send. Please try again.')) };
  refresh(path, '/feed');
  return { ok: 'ok' };
}
export async function deleteComment(_p: SocialState, f: FormData): Promise<SocialState> {
  const me = await signedIn('/feed'); if (!me) return { error: NOT_SAVED };
  const { error } = await (await supabaseServer()).from('post_comments').delete().eq('id', Number(f.get('id')));
  if (error) return { error: failed(error, NOT_SAVED, false) };
  refresh(String(f.get('path') ?? '/feed'), '/feed');
  return { ok: 'ok' };
}

export async function togglePin(_p: SocialState, f: FormData): Promise<SocialState> {
  const me = await signedIn('/feed'); if (!me?.pro) return { error: NOT_SAVED };
  const { error } = await (await supabaseServer()).from('posts').update({ pinned: f.get('on') === '1' }).eq('id', String(f.get('id'))).eq('pro_id', me.id);
  if (error) return { error: error.message.includes('pin limit') ? 'You can pin up to 3 posts. Unpin one first.' : failed(error, NOT_SAVED, false) };
  refresh('/feed', `/feed/${String(f.get('id'))}`, '/friends', `/pro/${me.pro.slug}`, `/${me.pro.slug}`);
  return { ok: 'ok' };
}

// "Tell me when a new verified pro joins" for a trade and city. The list opens again with the answer (?alert=on, off, full: ten
// alerts already, other: a trade in the pro's own words has no alerts) and shows it beside the button (id "alert"); what was not saved is
// said under the button (components/Press).
const ALERT_TRADES = ['plumbing', 'electrical', 'handyman', 'construction'];
const alertOf = (f: FormData) => ({ trade: String(f.get('trade') ?? '') || null, city: String(f.get('city') ?? '').slice(0, 60) || null });
function alertBack(f: FormData, say?: 'on' | 'off' | 'full' | 'other') {
  const u = new URL(safePath(String(f.get('back') ?? ''), '/search'), 'https://same.invalid');
  for (const k of ['alert', 'again']) u.searchParams.delete(k); // of an earlier press
  if (say) u.searchParams.set('alert', say);
  return `${u.pathname}${u.search}`;
}
const alertNo = (e: { code?: string }): SocialState => ({ error: refused(e.code) ? NOT_SAVED : LOST_PRESS });
export async function saveSearch(_p: SocialState, f: FormData): Promise<SocialState> {
  const me = await signedIn(alertBack(f), 'alert'); if (!me) return { error: DEMO };
  const { trade, city } = alertOf(f);
  if (trade && !ALERT_TRADES.includes(trade)) redirect(`${alertBack(f, 'other')}#alert`);
  const sb = await supabaseServer();
  // pressed twice: one alert (the database cannot tell two "All trades" apart)
  let q = sb.from('saved_searches').select('id').eq('user_id', me.id);
  q = trade ? q.eq('trade', trade) : q.is('trade', null); q = city ? q.eq('city', city) : q.is('city', null);
  const { data: there, error: silent } = await q.limit(1);
  const { error } = silent || there?.length ? { error: silent } : await sb.from('saved_searches').insert({ user_id: me.id, trade, city });
  const full = error?.message.includes('saved search limit'); if (error && !full && error.code !== '23505') return alertNo(error);
  revalidatePath('/search');
  redirect(`${alertBack(f, full ? 'full' : 'on')}#alert`);
}
export async function unsaveSearch(_p: SocialState, f: FormData): Promise<SocialState> {
  const me = await signedIn(alertBack(f)); if (!me) return { error: DEMO };
  const { trade, city } = alertOf(f);
  let q = (await supabaseServer()).from('saved_searches').delete().eq('user_id', me.id);
  q = trade ? q.eq('trade', trade) : q.is('trade', null); q = city ? q.eq('city', city) : q.is('city', null);
  const { error } = await q; if (error) return alertNo(error);
  revalidatePath('/search'); redirect(`${alertBack(f, 'off')}#alert`);
}
