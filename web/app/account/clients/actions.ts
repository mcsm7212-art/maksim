'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';

/** A private note about a client: only the pro sees it. */
export async function saveClientNote(f: FormData) {
  const me = await getMe(); if (!me?.pro) redirect('/account');
  const sb = await supabaseServer();
  const client = String(f.get('client') ?? ''); const note = String(f.get('note') ?? '').trim().slice(0, 500);
  await sb.from('pro_client_notes').upsert({ pro_id: me.id, client_id: client, note, updated_at: new Date().toISOString() }, { onConflict: 'pro_id,client_id' });
  revalidatePath('/account/clients');
}
