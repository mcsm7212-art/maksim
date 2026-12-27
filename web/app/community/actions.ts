'use server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { goneSay } from '@/lib/gone';
import { dayBack, justNow, LOST, LOST_PRESS, pressedAgain, refused as said, standing, WENT_FIRST } from '@/lib/lost';
import { openRefusal, openTextError } from '@/lib/open-text';
import { dropPhotos, placedFrom, placePhotos } from '@/lib/photo-place';
import { ownClosedPhoto, ownPhotoUrl, samePhotos } from '@/lib/photos';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';

type S = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.', NOT_SAVED = 'Could not save. Please try again.', NOT_SENT = 'Could not send. Please try again.';
const str = (f: FormData, k: string, max = 2000) => formText(f.get(k), max);
const TRADES = ['plumbing', 'electrical', 'handyman', 'construction'];
/** For a form with words in it: whoever is signed out by now is told so, and the words stay (null: the demo without a database). */
const writer = async () => (isLive() ? await getMe() : null), gone = (): S => ({ error: isLive() ? SIGNED_OUT : DEMO });
async function who(next: string) { if (!isLive()) return null; const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(next)}`); return me; }
/** What the database refused, in kind words: a phone or a rude word in the text, a block between the two, the daily limit. */
const refused = (m: string) => openRefusal(m) ?? (/lounge: pick a day/.test(m) ? 'Pick today or a later day, up to 6 months ahead.' : null) ?? blockedSay(m) ?? (/limit/.test(m) ? 'You reached the limit for 24 hours. Try again later.' : NOT_SENT);
/** Words that were not taken, and a button without words: refused, or no answer came (then nobody knows whether it was done, lib/lost). */
const notSent = (e: { code?: string; message: string }) => (said(e.code) ? refused(e.message) : LOST);
const notSaved = (e: { code?: string; message: string }): S => ({ error: blockedSay(e.message) ?? (said(e.code) ? NOT_SAVED : LOST_PRESS) });
/** A button under a record that is not there any more says so (lib/gone). */
const goneOr = async (sb: Awaited<ReturnType<typeof supabaseServer>>, table: Parameters<typeof goneSay>[1], id: string | number, e: { code?: string; message: string }): Promise<S> => { const gone = await goneSay(sb, table, id, e); return gone ? { error: gone } : notSaved(e); };
/*  The same words sent again: the answer to the first press was lost, or it was tapped twice. What this person wrote here within a day and is the
 *  same word for word stands already and is not written a second time (as with a request, lib/requests); anything changed is a new record. */
/** ...and pressed in two tabs at one moment the second one does not see the first yet: the database refuses it (said_twice, 0109; or the limit of the day, which
 *  the first one used up), and then it stands there: after any refusal the action looks once more. */
const TWICE = /^twice:/;

/** `keep`: a refused question sent before the page's script was there: the form opens again with its words. */
type Asked = { error?: string; keep?: { title: string; body: string; trade: string; city: string } } | undefined;
export async function askQuestion(_p: Asked, f: FormData): Promise<Asked> {
  const me = await writer(); if (!me) return gone();
  const title = str(f, 'title', 140), body = str(f, 'body'), city = str(f, 'city', 60), trade = TRADES.includes(str(f, 'trade')) ? str(f, 'trade') : null;
  const no = (error: string): Asked => ({ error, keep: { title, body, trade: trade ?? '', city } });
  if (title.length < 5) return no('Write your question in a few words.');
  const bad = openTextError(title, body); if (bad) return no(bad);
  const photos = f.getAll('q_photo').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 4);
  const sb = await supabaseServer();
  const stands = async () => { const { data: mine, error: unread } = await sb.from('questions').select('id, title, body, trade, city, photos').eq('user_id', me.id).gt('created_at', dayBack(f));
    return unread ? null : mine.find((x) => x.title === title && x.body === body && x.trade === trade && x.city === (city || null) && samePhotos(x.photos, photos)); };
  let twin: { id: string } | null | undefined = await stands(); if (twin === null) return no(NOT_SENT);
  if (!twin) {
    const { data, error } = await sb.from('questions').insert({ user_id: me.id, title, body, trade, city: city || null, photos }).select('id').single();
    twin = error && said(error.code) ? await stands() : data; if (!twin) return no(error && !TWICE.test(error.message) ? notSent(error) : LOST);
  }
  revalidatePath('/questions');
  redirect(`/questions/${twin.id}`);
}

export async function deleteQuestion(_p: S, f: FormData): Promise<S> {
  const me = await who('/questions'); if (!me) return { error: DEMO };
  const sb = await supabaseServer();
  const { data, error } = await sb.from('questions').delete().eq('id', str(f, 'id')).select('photos');
  if (error) return notSaved(error);
  await dropPhotos(sb, (data ?? []).flatMap((r) => r.photos ?? []));
  revalidatePath('/questions'); redirect('/questions');
}

export async function answerQuestion(_p: S, f: FormData): Promise<S> {
  const q = str(f, 'question');
  const me = await writer(); if (!me) return gone();
  if (!me.pro || me.pro.status !== 'verified') return { error: 'Only pros approved by NovaFides can answer.' };
  const body = str(f, 'body');
  if (body.length < 2) return { error: 'Write your answer first.' };
  const bad = openTextError(body); if (bad) return { error: bad };
  const sb = await supabaseServer(), { error } = await sb.from('answers').insert({ question_id: q, pro_id: me.id, body });
  // (one answer from each pro: when it stands there already, the first press did its work)
  const why = error && await standing(sb.from('answers').select('body, at:created_at').eq('question_id', q).eq('pro_id', me.id).maybeSingle(), (r) => r.body === body, f,
    error.code === '23505' ? 'You already answered this question.' : (await goneSay(sb, 'questions', q, error)) ?? notSent(error));
  if (why && why !== WENT_FIRST) return { error: why };
  revalidatePath(`/questions/${q}`); revalidatePath('/questions'); revalidateTag('answered-questions'); // shown from now on to people who type the same (/api/similar)
  return why ? { error: why } : { ok: 'ok' };
}

export async function deleteAnswer(_p: S, f: FormData): Promise<S> {
  const me = await who('/questions'); if (!me) return { error: DEMO };
  const { error } = await (await supabaseServer()).from('answers').delete().eq('id', Number(f.get('id')));
  if (error) return notSaved(error);
  revalidatePath(`/questions/${str(f, 'question')}`);
  return { ok: 'ok' };
}

export async function voteAnswer(_p: S, f: FormData): Promise<S> {
  const q = str(f, 'question');
  const me = await who(`/questions/${q}`); if (!me) return { error: DEMO };
  const sb = await supabaseServer(); const id = Number(f.get('id'));
  const { error } = f.get('on') === '1' ? await sb.from('answer_votes').insert({ answer_id: id, user_id: me.id })
    : await sb.from('answer_votes').delete().eq('answer_id', id).eq('user_id', me.id);
  if (error && error.code !== '23505') return goneOr(sb, 'answers', id, error);
  revalidatePath(`/questions/${q}`);
  return { ok: 'ok' };
}

export async function markBest(_p: S, f: FormData): Promise<S> {
  const q = str(f, 'question');
  const me = await who(`/questions/${q}`); if (!me) return { error: DEMO };
  const a = str(f, 'id');
  const sb = await supabaseServer(), { error } = await sb.rpc('mark_best', { q, a: a ? Number(a) : null });
  if (error) return /answer not found/.test(error.message) ? goneOr(sb, 'answers', Number(a), error) : goneOr(sb, 'questions', q, error);
  revalidatePath(`/questions/${q}`);
  return { ok: 'ok' };
}

/** `id`, `kind`: which post it is and in what topic it stands (NewPost says it). */
export async function loungePost(_p: S, f: FormData): Promise<S & { id?: string; kind?: string } | undefined> {
  const me = await writer(); if (!me) return gone();
  if (!me.pro || me.pro.status !== 'verified') return { error: 'The Lounge is for verified pros.' };
  const body = str(f, 'body', 1500);
  if (body.length < 2) return { error: 'Write a few words first.' };
  const bad = openTextError(body); if (bad) return { error: bad };
  const kind = ['talk', 'help', 'handoff', 'idea'].includes(str(f, 'kind')) ? str(f, 'kind') : 'talk';
  const picked = f.getAll('l_photo').map(String).filter((u) => ownPhotoUrl(u, me.id) || ownClosedPhoto(u, me.id)).slice(0, 4);
  const trade = TRADES.includes(str(f, 'trade')) ? str(f, 'trade') : null, city = str(f, 'city', 60) || null;
  // the day the hand is needed (only that kind has one)
  const day = kind === 'help' ? str(f, 'need_on', 10) : ''; if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: 'Pick today or a later day, up to 6 months ahead.' };
  const sb = await supabaseServer();
  const stands = async () => { const { data: mine, error: unread } = await sb.from('lounge_posts').select('id, kind, body, trade, city, need_on, photos').eq('pro_id', me.id).gt('created_at', dayBack(f));
    return unread ? null : mine.find((x) => x.kind === kind && x.body === body && x.trade === trade && x.city === city && x.need_on === (day || null) && placedFrom(x.photos, picked, me.id, true)); };
  // (said on purpose once more within a day: the page tells that the words stand there, and leads to them)
  const asTwin = async (id: string) => { await dropPhotos(sb, picked); revalidatePath('/lounge', 'layout'); return { ok: pressedAgain(f) ? 'Posted.' : 'These very words stand here already: you posted them less than a day ago.', id, kind }; };
  const twin = await stands(); if (twin === null) return { error: NOT_SENT }; if (twin) return asTwin(twin.id);
  const place = await placePhotos(sb, me.id, picked, 'lounge', true);
  if (!place) return { error: 'The photo did not upload. Check the connection and try again.' };
  const { data, error } = await sb.from('lounge_posts').insert({ pro_id: me.id, kind, body, photos: place.photos, trade, city, need_on: day || null }).select('id').single();
  if (!error) await place.saved(); else if (said(error.code)) await place.undo(); // (no answer: the post may stand there, with these files)
  const first = error && said(error.code) ? await stands() : null; if (first) return asTwin(first.id);
  if (error && TWICE.test(error.message)) return { error: LOST };
  if (error) return { error: notSent(error) };
  revalidatePath('/lounge', 'layout');
  return { ok: 'Posted.', id: data!.id, kind };
}

/** "Already found" under one's own request for a hand or a job to pass, and back. */
export async function loungeFound(_p: S, f: FormData): Promise<S> {
  const me = await who('/lounge'); if (!me) return { error: DEMO };
  const { error } = await (await supabaseServer()).rpc('lounge_found', { p: str(f, 'id', 40), found: f.get('found') === '1' });
  if (error) return notSaved(error);
  revalidatePath('/lounge', 'layout');
  return { ok: 'ok' };
}

export async function loungeReply(_p: S, f: FormData): Promise<S> {
  const me = await writer(); if (!me) return gone();
  if (!me.pro || me.pro.status !== 'verified') return { error: 'The Lounge is for verified pros.' };
  const body = str(f, 'body', 1000);
  if (!body) return { error: 'Write a few words first.' };
  const bad = openTextError(body); if (bad) return { error: bad };
  const sb = await supabaseServer(), post = str(f, 'post');
  // Said twice in a row: the first press did its work. (The same "Yes" after somebody else's words is another answer, unless it is pressed once
  // more because no answer came: then the first one stands there, whoever has written after it.)
  const talk = sb.from('lounge_replies').select('pro_id, body').eq('post_id', post), { data: last, error: unread } = await (pressedAgain(f)
    ? talk.eq('pro_id', me.id).eq('body', body).gte('created_at', justNow(f)) : talk.gt('created_at', dayBack(f)).order('created_at', { ascending: false })).limit(1).maybeSingle(); if (unread) return { error: NOT_SENT };
  const { error } = last?.pro_id === me.id && last.body === body ? { error: null } : await sb.from('lounge_replies').insert({ post_id: post, pro_id: me.id, body });
  if (error) return { error: (await goneSay(sb, 'lounge_posts', post, error)) ?? notSent(error) };
  revalidatePath('/lounge', 'layout');
  return { ok: 'ok' };
}

export async function loungeDelete(_p: S, f: FormData): Promise<S> {
  const me = await who('/lounge'); if (!me) return { error: DEMO };
  const sb = await supabaseServer(), reply = f.get('reply');
  const { data, error } = reply ? await sb.from('lounge_replies').delete().eq('id', Number(reply)).select('id') : await sb.from('lounge_posts').delete().eq('id', str(f, 'id')).select('photos');
  if (error) return notSaved(error);
  if (!reply) await dropPhotos(sb, ((data ?? []) as { photos?: string[] }[]).flatMap((r) => r.photos ?? []));
  revalidatePath('/lounge', 'layout');
  if (!reply) redirect('/lounge'); // its own page is gone with it
  return { ok: 'ok' };
}

export async function ideaVote(_p: S, f: FormData): Promise<S> {
  const me = await who('/lounge'); if (!me) return { error: DEMO };
  const sb = await supabaseServer(); const post = str(f, 'id');
  const { error } = f.get('off') ? await sb.from('lounge_votes').delete().eq('post_id', post).eq('pro_id', me.id)
    : await sb.from('lounge_votes').insert({ post_id: post, pro_id: me.id });
  if (error && error.code !== '23505') return goneOr(sb, 'lounge_posts', post, error);
  revalidatePath('/lounge', 'layout');
  return { ok: 'ok' };
}

export async function ideaStatus(_p: S, f: FormData): Promise<S> {
  const me = await who('/lounge'); if (!me || me.role !== 'admin') return { error: NOT_SAVED };
  const s = str(f, 'status');
  const { error } = await (await supabaseServer()).rpc('set_idea_status', { p: str(f, 'id'), s: ['planned', 'done', 'later'].includes(s) ? s : null });
  if (error) return notSaved(error);
  revalidatePath('/lounge', 'layout'); revalidatePath('/admin');
  return { ok: 'ok' };
}
