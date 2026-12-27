'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { CITIES } from '@/lib/areas';
import { formText } from '@/lib/form-words';
import { dayBack, LOST, LOST_PRESS, refused as said, standing, WENT_FIRST } from '@/lib/lost';
import { openRefusal, openTextError } from '@/lib/open-text';
import { safePath } from '@/lib/safe-path';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';
import { NO_CHAT } from './words';

type S = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.';
const NOT_SAVED = 'Could not save. Please try again.';
/** A button without words that was not saved: refused, or no answer came (then nobody knows whether it was done, lib/lost). */
const notSaved = (e: { code?: string }): S => ({ error: said(e.code) ? NOT_SAVED : LOST_PRESS });
const TRADES = ['plumbing', 'electrical', 'handyman', 'construction'];
async function who(next = '/neighbors') { const me = await getMe(); if (!me) redirect(`/login?next=${encodeURIComponent(next)}`); return { me, sb: await supabaseServer() }; }

export async function saveNeighbor(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; const sb = await supabaseServer();
  const open = f.get('open') === '1';
  const city = String(f.get('city') ?? '');
  const scope = ['street', 'city', 'bayarea'].includes(String(f.get('scope'))) ? String(f.get('scope')) : 'city';
  const street = String(f.get('street') ?? '').replace(/^\s*\d+[a-z]?\s+/i, '').trim().slice(0, 80) || null; // never store a house number
  if (open && !CITIES.some((c) => c.name === city)) return { error: 'Choose your city.' };
  if (open && scope === 'street' && !street) return { error: 'Enter your street name (no house number) to talk with neighbors on your street.' };
  const about = formText(f.get('about'), 200) || null; const bad = openTextError(about, street); if (bad && open) return { error: bad };
  const interests = f.getAll('interest').map(String).filter((x) => TRADES.includes(x));
  // Turning it off always works: what cannot be saved (words the rules do not take, a fourth city this week) stays as it was, unseen.
  const off = () => sb.from('neighbor_settings').update({ open: false, updated_at: new Date().toISOString() }).eq('user_id', me.id);
  let { error } = bad ? await off() : await sb.from('neighbor_settings').upsert({ user_id: me.id, open, city: city || null, street, scope, interests, about, updated_at: new Date().toISOString() });
  if (error && !open && !bad) ({ error } = await off());
  if (error) return { error: openRefusal(error.message) ?? (/no such city/.test(error.message) ? 'Choose your city.'
    : /3 cities per week/.test(error.message) ? 'You changed your city several times this week already. Try again in a few days.' : said(error.code) ? 'Could not save. Try again.' : LOST) };
  revalidatePath('/neighbors', 'layout');
  if (open && f.get('was') === '1') return { ok: 'Saved.' }; // on already: the form stays where it is, and the answer stands under "Save"
  redirect(`/neighbors?ok=${open ? 'on' : 'off'}#said`);
}

/** "Message": the chat with this neighbor opens. When it does not, the reason stands in their row, under the button (without a script: at the
 *  head of the page, ./words). */
export async function messageNeighbor(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { me, sb } = await who(); const plain = !(await headers()).has('next-action');
  const no = (why: 'busy' | 'gone' | 'error'): S => { if (plain) redirect(`/neighbors?ok=${why}#said`); return { error: NO_CHAT[why] }; };
  const peer = String(f.get('id'));
  const { data: found, error: unread } = await sb.from('conversations').select('id').or(`and(client_id.eq.${me.id},peer_id.eq.${peer}),and(client_id.eq.${peer},peer_id.eq.${me.id})`).maybeSingle();
  if (unread) return no('error');
  if (found) redirect(`/messages/${found.id}`);
  const { data, error } = await sb.from('conversations').insert({ client_id: me.id, peer_id: peer }).select('id').single();
  if (error) return no(error.message.includes('too many new chats') ? 'busy' : error.code === '42501' || error.code === 'P0001' ? 'gone' : 'error'); // (refused, or nobody answered)
  redirect(`/messages/${data.id}`);
}

/** What the database refused (0101), in the visitor's words. `lost`: what is said when no answer came. */
const refused = (e: { message: string; code?: string }, lost = LOST): string => openRefusal(e.message) ?? blockedSay(e.message) ?? (e.code === '23505' ? 'You have already recommended this pro here.'
  : ([[/turn it on first/, 'Turn neighbors on first: it takes a minute, on the Neighbors page.'], [/3 questions per day/, 'You asked your neighbors 3 times today. Try again tomorrow.'],
    [/10 recommendations per day/, 'You recommended 10 pros today. Try again tomorrow.'], [/3 pros for one question/, 'You recommended 3 pros here already, the most for one question.'],
    [/removed by NovaFides/, 'NovaFides removed your recommendation of this pro, so it cannot be given again. If you do not agree, ask to look again: My account → Removed posts and comments.'],
    [/only a checked pro/, 'Only a pro checked by NovaFides can be recommended.'], [/no such question/, 'This question is not open to you any more.'], [/your own question/, 'This is your own question: your neighbors answer it.'],
    [/found already/, 'This neighbor has just found someone, so the question is closed. Your answer was not sent.']] as [RegExp, string][])
    .find(([r]) => r.test(e.message))?.[1] ?? (said(e.code) ? 'Could not send. Please try again.' : lost));

/** "Who would you recommend?": the neighbors of my city read it (whom each of them opened themselves to is their choice). */
export async function askNeighbors(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; const sb = await supabaseServer();
  const body = formText(f.get('body'), 300), trade = String(f.get('trade') ?? '');
  if (body.length < 5) return { error: 'Write in a few words what the pro is for.' };
  const bad = openTextError(body); if (bad) return { error: bad };
  const t = TRADES.includes(trade) ? trade : null, circle = f.get('circle') === null ? null : String(f.get('circle')), town = circle?.split('|')[1];
  // The answer to the first press was lost, or it was tapped twice: the same words of today still ask the same city, so that question opens.
  const stands = async () => { const { data: mine, error: unread } = await sb.from('neighbor_asks').select('id, trade, body, city').eq('user_id', me.id).is('found_at', null).gt('created_at', dayBack(f));
    return unread ? null : mine.find((x) => x.body === body && x.trade === t && (!town || x.city.toLowerCase() === town.toLowerCase())); };
  const twin = await stands(); if (twin === null) return { error: 'Could not send. Please try again.' }; if (twin) redirect(`/neighbors/${twin.id}`);
  // The form says who will read the question: the street, the city or the whole Bay Area. Chosen anew in another window since, it is shown
  // again first, and nothing goes to more people than the page named (ask_neighbors, 0111).
  const { data, error } = await sb.rpc('ask_neighbors', { t, words: body, circle });
  if (error?.message.includes('another circle')) { revalidatePath('/neighbors'); return { error: 'Your settings for neighbors have changed since this page was opened. Check above who will read this now, then send it again.' }; }
  // (from two tabs at one moment: the database refuses the second one, as the same (said_twice, 0109) or by the limit of the day, and the first stands there)
  const first = error && said(error.code) ? await stands() : null;
  if (first) { revalidatePath('/neighbors'); redirect(`/neighbors/${first.id}`); }
  if (error || !data) return { error: refused(error ?? { message: '' }) };
  revalidatePath('/neighbors'); redirect(`/neighbors/${data}`);
}
export async function askFound(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = String(f.get('id') ?? ''); const { sb } = await who(`/neighbors/${id}`);
  const { error } = await sb.rpc('ask_found', { p_ask: id, yes: f.get('found') === '1' });
  if (error) return notSaved(error);
  revalidatePath('/neighbors', 'layout');
  return { ok: 'ok' };
}
export async function deleteAsk(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const id = String(f.get('id') ?? ''); const { me, sb } = await who(`/neighbors/${id}`);
  const { error } = await sb.from('neighbor_asks').delete().eq('id', id).eq('user_id', me.id);
  if (error) return notSaved(error);
  revalidatePath('/neighbors', 'layout'); redirect('/neighbors');
}

/** A pro for a neighbor who asked, with a few words. */
export async function recommendTo(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const ask = String(f.get('ask') ?? ''); const me = await getMe(); if (!me) return { error: SIGNED_OUT }; const sb = await supabaseServer();
  const note = formText(f.get('note'), 300); const bad = openTextError(note); if (bad) return { error: bad };
  const { data: pro, error: unread } = await sb.from('pros').select('id, slug').eq('slug', String(f.get('pro') ?? '')).maybeSingle();
  if (unread) return { error: 'Could not send. Please try again.' }; if (!pro) return { error: 'Choose a pro.' };
  const { error } = await sb.from('neighbor_recs').insert({ user_id: me.id, ask_id: ask, pro_id: pro.id, note });
  // (a pro is named once under a question: when this one stands there already, the first press did its work)
  const why = error && await standing(sb.from('neighbor_recs').select('note, at:created_at').eq('user_id', me.id).eq('ask_id', ask).eq('pro_id', pro.id).is('hidden_at', null).maybeSingle(), (r) => (r.note ?? '') === note, f, refused(error));
  if (why && why !== WENT_FIRST) return { error: why };
  revalidatePath('/neighbors', 'layout'); revalidatePath(`/pro/${pro.slug}`);
  return why ? { error: why } : { ok: 'Thank you. Your neighbor gets a note.' };
}
/** The button on a pro's page: my recommendation counts there, without a question and without words. */
export async function recommendHere(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const back = safePath(String(f.get('back') ?? ''), '/neighbors'); const { me, sb } = await who(back);
  const { error } = await sb.from('neighbor_recs').insert({ user_id: me.id, pro_id: String(f.get('pro') ?? '') });
  if (error && error.code !== '23505') return { error: refused(error, LOST_PRESS) };
  revalidatePath(back); revalidatePath('/neighbors', 'layout');
  return { ok: 'ok' };
}
/** Taken back: one answer (`rec`), or this pro everywhere (`pro`), so the number on their page goes down too. */
export async function takeBack(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const back = safePath(String(f.get('back') ?? ''), '/neighbors'); const { me, sb } = await who(back);
  const rec = String(f.get('rec') ?? ''), pro = String(f.get('pro') ?? ''); if (!rec && !pro) return { error: NOT_SAVED };
  const { error } = await (rec ? sb.from('neighbor_recs').delete().eq('user_id', me.id).eq('id', rec) : sb.from('neighbor_recs').delete().eq('user_id', me.id).eq('pro_id', pro));
  if (error) return notSaved(error);
  revalidatePath(back.split(/[?#]/)[0]); revalidatePath('/neighbors', 'layout');
  return { ok: 'ok' };
}
