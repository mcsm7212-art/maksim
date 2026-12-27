'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { failed, justNow, LOST, pressedAgain, silent } from '@/lib/lost';
import { openRefusal, openTextError } from '@/lib/open-text';
import { dropPhotos } from '@/lib/photo-place';
import { projectPrint } from '@/lib/projects';
import { ownPhotoUrl, samePhotos } from '@/lib/photos';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';

type St = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.', NOT_SAVED = 'Could not save. Please try again.';
const UUID = /^[0-9a-f-]{36}$/;
/** What the database refused, in the client's words, or that it gave no answer. */
const why = (e: { code?: string; message: string }) => openRefusal(e.message) ?? blockedSay(e.message) ?? (e.message.startsWith('twice') ? 'You have already sent this project to this pro.' : e.message.startsWith('project limit') ? 'You can share up to 3 projects in 24 hours. Try again later.' : e.message.startsWith('pick a verified') ? 'Choose a verified pro.' : failed(e, 'Could not send. Please try again.'));
/** Pressed once more because no answer came: is the project of the first press there, for this pro (`same`: with these words and photos)?
 *  null: the database does not answer, so nobody knows and nothing is sent. */
const sentNow = async (sb: Awaited<ReturnType<typeof supabaseServer>>, f: FormData, me: string, pro: string, same: (x: { body: string; photos: string[] | null }) => boolean) => {
  if (!pressedAgain(f)) return false;
  const { data, error } = await sb.from('client_projects').select('body, photos').eq('client_id', me).eq('pro_id', pro).gte('created_at', justNow(f));
  return error ? null : data.some(same);
};

/** A client shares finished work and tags the pro; it goes public after the pro confirms. */
export async function createProject(_p: St, f: FormData): Promise<St> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; // the photos and the words stay in the form
  if (me.pro) return { error: 'Projects are for clients. Pros share work in their posts.' };
  const pro = String(f.get('pro') ?? '');
  const body = formText(f.get('body'), 1000);
  const photos = f.getAll('photo_url').map(String).filter((u) => ownPhotoUrl(u, me.id)).slice(0, 6);
  if (!UUID.test(pro)) return { error: 'Choose the pro who did the work.' };
  if (!photos.length) return { error: 'Add at least one photo of the finished work.' };
  const bad = openTextError(body); if (bad) return { error: bad };
  const sb = await supabaseServer(), there = await sentNow(sb, f, me.id, pro, (x) => x.body === body && samePhotos(x.photos, photos)); if (there === null) return { error: LOST };
  const { error } = there ? { error: null } : await sb.from('client_projects').insert({ client_id: me.id, pro_id: pro, body, photos });
  // ('twice': the same words and photos went to this pro from another tab, or by a press whose answer is still on its way; the database keeps one)
  if (error && !error.message.startsWith('twice')) return { error: why(error) };
  redirect(`/client/${me.id}?sent=1`);
}

/** The pro said that it was not their job: the same photos and words go to another one, nothing to do again. */
export async function sendToAnother(_p: St, f: FormData): Promise<St> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const id = String(f.get('id') ?? ''), pro = String(f.get('pro') ?? ''); if (!UUID.test(pro)) return { error: 'Choose the pro who did the work.' };
  // (the new one and the end of the old one are one step, 0109)
  const sb = await supabaseServer(), { error } = await sb.rpc('project_to_another', { p: id, new_pro: pro });
  if (silent(error)) return { error: LOST };
  if (error?.message.startsWith('project gone')) {
    const there = await sentNow(sb, f, me.id, pro, (x) => projectPrint(x) === f.get('of')); if (there === null) return { error: LOST }; // (`of`: the words and photos of the project the page showed)
    if (!there) { revalidatePath(`/client/${me.id}`); return { error: 'This project was sent or removed already. The page shows how it stands now.' }; }
  } else if (error) return { error: why(error) };
  redirect(`/client/${me.id}?sent=1`);
}

async function decide(f: FormData, ok: boolean): Promise<St> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; if (!me.pro) redirect('/');
  const { error } = await (await supabaseServer()).rpc('decide_project', { pid: String(f.get('id') ?? ''), ok });
  // answered in another tab, or the client took it away: the page shows how it stands
  if (error && !/already decided|not your project/.test(error.message)) return { error: failed(error, NOT_SAVED, false) };
  revalidatePath('/account/projects'); revalidatePath(`/${me.pro.slug}`);
  return { ok: 'ok' };
}
// One action per button: a form does not reliably tell the server which button was pressed.
export async function confirmProject(_p: St, f: FormData): Promise<St> { return decide(f, true); }
export async function declineProject(_p: St, f: FormData): Promise<St> { return decide(f, false); }

export async function deleteProject(_p: St, f: FormData): Promise<St> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const sb = await supabaseServer();
  const { data, error } = await sb.from('client_projects').delete().eq('id', String(f.get('id') ?? '')).eq('client_id', me.id).select('photos');
  if (error) return { error: failed(error, NOT_SAVED, false) };
  await dropPhotos(sb, (data ?? []).flatMap((r) => r.photos ?? []));
  revalidatePath(`/client/${me.id}`);
  return { ok: 'ok' };
}
