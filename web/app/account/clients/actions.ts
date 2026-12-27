'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { failed } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { supabaseServer } from '@/lib/supabase/server';

/** A private note about a client: only the pro sees it. */
export async function saveClientNote(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT }; if (!me.pro) redirect('/account');
  const sb = await supabaseServer();
  const client = String(f.get('client') ?? ''); const note = formText(f.get('note'), 500);
  const { error } = await sb.from('pro_client_notes').upsert({ pro_id: me.id, client_id: client, note, updated_at: new Date().toISOString() }, { onConflict: 'pro_id,client_id' });
  if (error) return { error: failed(error, 'Could not save. Try again.') };
  revalidatePath('/account/clients');
  return { ok: note ? 'Note saved.' : 'Note cleared.' };
}
