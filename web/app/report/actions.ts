'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { firstPress, LOST, LOST_PRESS, refused, silent } from '@/lib/lost';
import { safePath } from '@/lib/safe-path';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { thingOf } from '@/lib/thing-of';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isReason, isThing } from '@/lib/things';

type S = { error?: string; ok?: string } | undefined;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.';
const NOT_SAVED = 'Could not save. Reload the page and try again.';

/** "Report this comment": one report per person and record; the owner of the site sees it on /admin with the words as they
 *  were (the database copies them). With "Also block" the writer is blocked everywhere at once. */
export async function reportThing(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const what = String(f.get('what') ?? ''), id = String(f.get('id') ?? '');
  if (!isThing(what)) return { error: 'Could not send. Please try again.' };
  const page = `/report/${what}/${id}`;
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const kind = String(f.get('kind') ?? ''), words = formText(f.get('words'), 1000);
  if (!isReason(kind)) return { error: 'Choose what is wrong.' };
  if (kind === 'other' && words.length < 5) return { error: 'Write in a few words what is wrong.' };
  const t = await thingOf(what, id); if (!t) return { error: 'It is not on the site any more.' };
  const sb = await supabaseServer();
  const { error } = await sb.from('user_reports').insert({ what, thing_id: id, kind, body: words });
  // reported already: the block may still be what the person came for
  if (error && error.code !== '23505') return { error: !refused(error.code) ? LOST : error.message.startsWith('report limit') ? 'You sent 10 reports in 24 hours. Please try again later.' : error.message.startsWith('report: your own') ? 'This is yours. You can delete it yourself.' : 'Could not send. Please try again.' };
  const block = f.get('block') === '1' && t.authorId !== '' && t.authorId !== me.id;
  if (block) {
    const { error: e } = await sb.from('user_blocks').upsert({ user_id: me.id, blocked_id: t.authorId }, { onConflict: 'user_id,blocked_id', ignoreDuplicates: true });
    if (e) return { error: 'The report was sent, but the person was not blocked. Please try again.' };
    for (const p of ['/feed', '/questions', '/lounge', '/neighbors']) revalidatePath(p, 'layout'); // the lists and the pages of single records
  }
  // There is one report from each person. It stands there from the first press, whose answer was lost: as it was sent then (the page says so when
  // something was changed after it). Else from before.
  const was = error ? firstPress(f) : null, same = was?.get('kind') === kind && formText(was.get('words'), 1000) === words;
  redirect(`${page}?sent=${!error || (was && same) ? '1' : was ? 'first' : 'before'}${block ? '&blocked=1' : ''}`);
}

/** One block for everything (0094): chats, comments, likes, answers, friend requests, projects, new job requests and
 *  neighbors. The other person is not told; visits already booked stay. A second press changes nothing. */
async function setBlock(meId: string, f: FormData, back: string): Promise<string | null> {
  const id = String(f.get('id') ?? ''); if (!UUID.test(id) || id === meId) return NOT_SAVED;
  const sb = await supabaseServer();
  const { error } = f.get('on') === '1' ? await sb.from('user_blocks').upsert({ user_id: meId, blocked_id: id }, { onConflict: 'user_id,blocked_id', ignoreDuplicates: true })
    : await sb.from('user_blocks').delete().eq('user_id', meId).eq('blocked_id', id);
  if (silent(error)) return LOST_PRESS;
  for (const p of [back.split(/[?#]/)[0], '/account/contact', '/friends', '/messages']) revalidatePath(p);
  for (const p of ['/neighbors', '/feed', '/questions', '/lounge']) revalidatePath(p, 'layout'); // the lists and the pages of single records
  return error ? NOT_SAVED : null;
}
/** The same with an answer in place (components/BlockPerson). */
export async function blockStep(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const back = safePath(String(f.get('back') ?? ''), '/account/contact');
  const error = await setBlock(me.id, f, back); if (error) return { error };
  if (f.get('go') === '1') redirect(back);
  return { ok: 'ok' };
}
