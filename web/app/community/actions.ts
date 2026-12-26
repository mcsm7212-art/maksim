'use server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { openRefusal, openTextError } from '@/lib/open-text';
import { dropPhotos, placePhotos } from '@/lib/photo-place';
import { ownClosedPhoto, ownPhotoUrl } from '@/lib/photos';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';

type S = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.', NOT_SAVED = 'Could not save. Please try again.';
const str = (f: FormData, k: string, max = 2000) => formText(f.get(k), max);
const TRADES = ['plumbing', 'electrical', 'handyman', 'construction'];
/** For a form with words in it: whoever is signed out by now is told so, and the words stay (null: the demo without a database). */
const writer = async () => (isLive() ? await getMe() : null), gone = (): S => ({ error: isLive() ? SIGNED_OUT : DEMO });
async function who(next: string) { if (!isLive()) return null; const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(next)}`); return me; }
/** What the database refused, in kind words: a phone or a rude word in the text, a block between the two, the daily limit. */
const refused = (m: string) => openRefusal(m) ?? (/lounge: pick a day/.test(m) ? 'Pick today or a later day, up to 6 months ahead.' : null) ?? blockedSay(m) ?? (/limit/.test(m) ? 'You reached today’s limit. Try again tomorrow.' : 'Could not send. Please try again.');

/** `keep`: a refused question sent before the page's script was there: the form opens again with its words. */
type Asked = { error?: string; keep?: { title: string; body: string; trade: string; city: string } } | undefined;
export async function askQuestion(_p: Asked, f: FormData): Promise<Asked> {
  const me = await writer(); if (!me) return gone();
  const title = str(f, 'title', 140), body = str(f, 'body'), city = str(f, 'city', 60), trade = TRADES.includes(str(f, 'trade')) ? str(f, 'trade') : null;
  const no = (error: string): Asked => ({ error, keep: { title, body, trade: trade ?? '', city } });
  if (title.length < 5) return no('Write your question in a few words.');
  const bad = openTextError(title, body); if (bad) return no(bad);
  const photos = f.getAll('q_photo').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 4);
  const { data, error } = await (await supabaseServer()).from('questions').insert({ user_id: me.id, title, body, trade, city: city || null, photos }).select('id').single();
  if (error) return no(refused(error.message));
  revalidatePath('/questions');
  redirect(`/questions/${data.id}`);
}

export async function deleteQuestion(_p: S, f: FormData): Promise<S> {
  const me = await who('/questions'); if (!me) return { error: DEMO };
  const sb = await supabaseServer();
  const { data, error } = await sb.from('questions').delete().eq('id', str(f, 'id')).select('photos');
  if (error) return { error: NOT_SAVED };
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
  const { error } = await (await supabaseServer()).from('answers').insert({ question_id: q, pro_id: me.id, body });
  if (error) return { error: error.code === '23505' ? 'You already answered this question.' : refused(error.message) };
  revalidatePath(`/questions/${q}`); revalidatePath('/questions'); revalidateTag('answered-questions'); // shown from now on to people who type the same (/api/similar)
  return { ok: 'ok' };
}

export async function deleteAnswer(_p: S, f: FormData): Promise<S> {
  const me = await who('/questions'); if (!me) return { error: DEMO };
  const { error } = await (await supabaseServer()).from('answers').delete().eq('id', Number(f.get('id')));
  if (error) return { error: NOT_SAVED };
  revalidatePath(`/questions/${str(f, 'question')}`);
  return { ok: 'ok' };
}

export async function voteAnswer(_p: S, f: FormData): Promise<S> {
  const q = str(f, 'question');
  const me = await who(`/questions/${q}`); if (!me) return { error: DEMO };
  const sb = await supabaseServer(); const id = Number(f.get('id'));
  const { error } = f.get('on') === '1' ? await sb.from('answer_votes').insert({ answer_id: id, user_id: me.id })
    : await sb.from('answer_votes').delete().eq('answer_id', id).eq('user_id', me.id);
  if (error && error.code !== '23505') return { error: blockedSay(error.message) ?? NOT_SAVED };
  revalidatePath(`/questions/${q}`);
  return { ok: 'ok' };
}

export async function markBest(_p: S, f: FormData): Promise<S> {
  const q = str(f, 'question');
  const me = await who(`/questions/${q}`); if (!me) return { error: DEMO };
  const a = str(f, 'id');
  const { error } = await (await supabaseServer()).rpc('mark_best', { q, a: a ? Number(a) : null });
  if (error) return { error: NOT_SAVED };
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
  const trade = TRADES.includes(str(f, 'trade')) ? str(f, 'trade') : null;
  // the day the hand is needed (only that kind has one)
  const day = kind === 'help' ? str(f, 'need_on', 10) : ''; if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: 'Pick today or a later day, up to 6 months ahead.' };
  const sb = await supabaseServer();
  const place = await placePhotos(sb, me.id, picked, 'lounge', true);
  if (!place) return { error: 'The photo did not upload. Check the connection and try again.' };
  const { data, error } = await sb.from('lounge_posts').insert({ pro_id: me.id, kind, body, photos: place.photos, trade, city: str(f, 'city', 60) || null, need_on: day || null }).select('id').single();
  await (error ? place.undo() : place.saved());
  if (error) return { error: refused(error.message) };
  revalidatePath('/lounge', 'layout');
  return { ok: 'Posted.', id: data!.id, kind };
}

/** "Already found" under one's own request for a hand or a job to pass, and back. */
export async function loungeFound(_p: S, f: FormData): Promise<S> {
  const me = await who('/lounge'); if (!me) return { error: DEMO };
  const { error } = await (await supabaseServer()).rpc('lounge_found', { p: str(f, 'id', 40), found: f.get('found') === '1' });
  if (error) return { error: NOT_SAVED };
  revalidatePath('/lounge', 'layout');
  return { ok: 'ok' };
}

export async function loungeReply(_p: S, f: FormData): Promise<S> {
  const me = await writer(); if (!me) return gone();
  if (!me.pro || me.pro.status !== 'verified') return { error: 'The Lounge is for verified pros.' };
  const body = str(f, 'body', 1000);
  if (!body) return { error: 'Write a few words first.' };
  const bad = openTextError(body); if (bad) return { error: bad };
  const { error } = await (await supabaseServer()).from('lounge_replies').insert({ post_id: str(f, 'post'), pro_id: me.id, body });
  if (error) return { error: refused(error.message) };
  revalidatePath('/lounge', 'layout');
  return { ok: 'ok' };
}

export async function loungeDelete(_p: S, f: FormData): Promise<S> {
  const me = await who('/lounge'); if (!me) return { error: DEMO };
  const sb = await supabaseServer(), reply = f.get('reply');
  const { data, error } = reply ? await sb.from('lounge_replies').delete().eq('id', Number(reply)).select('id') : await sb.from('lounge_posts').delete().eq('id', str(f, 'id')).select('photos');
  if (error) return { error: NOT_SAVED };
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
  if (error && error.code !== '23505') return { error: NOT_SAVED };
  revalidatePath('/lounge', 'layout');
  return { ok: 'ok' };
}

export async function ideaStatus(_p: S, f: FormData): Promise<S> {
  const me = await who('/lounge'); if (!me || me.role !== 'admin') return { error: NOT_SAVED };
  const s = str(f, 'status');
  const { error } = await (await supabaseServer()).rpc('set_idea_status', { p: str(f, 'id'), s: ['planned', 'done', 'later'].includes(s) ? s : null });
  if (error) return { error: NOT_SAVED };
  revalidatePath('/lounge', 'layout'); revalidatePath('/admin');
  return { ok: 'ok' };
}
