'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { openRefusal, openTextError } from '@/lib/open-text';
import { dropPhotos } from '@/lib/photo-place';
import { ownPhotoUrl } from '@/lib/photos';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { blockedSay } from '@/lib/things';

type St = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.', NOT_SAVED = 'Could not save. Please try again.';
const UUID = /^[0-9a-f-]{36}$/;
/** What the database refused, in the client's words. */
const refused = (m: string) => openRefusal(m) ?? blockedSay(m) ?? (m.startsWith('project limit') ? 'You can share up to 3 projects a day.' : m.startsWith('pick a verified') ? 'Choose a verified pro.' : 'Could not send. Please try again.');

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
  const { error } = await (await supabaseServer()).from('client_projects').insert({ client_id: me.id, pro_id: pro, body, photos });
  if (error) return { error: refused(error.message) };
  redirect(`/client/${me.id}?sent=1`);
}

/** The pro said that it was not their job: the same photos and words go to another one, nothing to do again. */
export async function sendToAnother(_p: St, f: FormData): Promise<St> {
  if (!isLive()) return { error: DEMO };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const id = String(f.get('id') ?? ''), pro = String(f.get('pro') ?? ''); if (!UUID.test(pro)) return { error: 'Choose the pro who did the work.' };
  const sb = await supabaseServer();
  const { data: old } = await sb.from('client_projects').select('body, photos').eq('id', id).eq('client_id', me.id).eq('status', 'declined').maybeSingle();
  if (!old) return { error: 'Could not send. Please try again.' };
  const { error } = await sb.from('client_projects').insert({ client_id: me.id, pro_id: pro, body: old.body, photos: old.photos });
  if (error) return { error: refused(error.message) };
  await sb.from('client_projects').delete().eq('id', id).eq('client_id', me.id); // its photos stay: the new one shows them
  redirect(`/client/${me.id}?sent=1`);
}

async function decide(f: FormData, ok: boolean): Promise<St> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; if (!me.pro) redirect('/');
  const { error } = await (await supabaseServer()).rpc('decide_project', { pid: String(f.get('id') ?? ''), ok });
  // answered in another tab, or the client took it away: the page shows how it stands
  if (error && !/already decided|not your project/.test(error.message)) return { error: NOT_SAVED };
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
  if (error) return { error: NOT_SAVED };
  await dropPhotos(sb, (data ?? []).flatMap((r) => r.photos ?? []));
  revalidatePath(`/client/${me.id}`);
  return { ok: 'ok' };
}
