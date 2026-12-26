'use server';
import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { normalizeIcsUrl, syncBusy } from '@/lib/calendar-sync';
import { failed, pressedAgain } from '@/lib/lost';
import { supabaseServer } from '@/lib/supabase/server';

type S = { error?: string; ok?: string } | undefined;
const AGAIN = 'Could not save. Check the connection and try again.';
async function pro() { const me = await getMe(); if (!me?.pro) redirect('/account'); return me; }

/** A new secret link; the old one stops working at once. A save that failed is said: the old link would go on working. */
export async function makeFeedLink(): Promise<S> {
  const me = await pro(); const sb = await supabaseServer();
  const { error } = await sb.from('pro_private').upsert({ pro_id: me.id, calendar_token: randomBytes(24).toString('hex') }, { onConflict: 'pro_id' });
  if (error) return { error: failed(error, AGAIN, false) };
  revalidatePath('/account/calendar');
  return { ok: 'This is your new link. Add it to your calendar again.' };
}
export async function saveBusyLink(_p: S, f: FormData): Promise<S> {
  const me = await pro(); const sb = await supabaseServer();
  const raw = String(f.get('url') ?? ''), url = normalizeIcsUrl(raw);
  const row = () => sb.from('pro_private').select('busy_ics_url, busy_sync_error').eq('pro_id', me.id).maybeSingle();
  const times = () => sb.from('pro_busy').select('id', { count: 'exact', head: true }).eq('pro_id', me.id).eq('from_invite', false);
  if (!raw.trim()) {
    const [was, busy] = await Promise.all([row(), times()]); if (was.error || busy.error) return { error: AGAIN };
    const there = was.data?.busy_ics_url || busy.count;
    if (there || pressedAgain(f)) { // (nothing is there any more when it is pressed once more because no answer came: the first press did it)
      // The address and its busy times go in one step: a read of the calendar that is still on its way puts nothing back (0109).
      const { error: e } = there ? await sb.rpc('busy_off') : { error: null }; if (e) return { error: failed(e, AGAIN) };
      revalidatePath('/account/calendar');
      return { ok: 'We no longer read your calendar. The times that were busy there are free again.' };
    }
  }
  if (!url) return { error: 'Use the secret iCal address from Google, Apple iCloud or Outlook calendar.' }; // the link saved before stays
  const { error } = await sb.from('pro_private').upsert({ pro_id: me.id, busy_ics_url: url }, { onConflict: 'pro_id' });
  if (error) return { error: failed(error, AGAIN) };
  const read = await syncBusy(me.id, url);
  revalidatePath('/account/calendar');
  return read < 0 ? { error: (await row()).data?.busy_sync_error ?? AGAIN } : { ok: 'Saved.' };
}
export async function syncNow(): Promise<S> {
  const me = await pro(); const sb = await supabaseServer();
  const { data, error } = await sb.from('pro_private').select('busy_ics_url').eq('pro_id', me.id).maybeSingle();
  if (error) return { error: 'Could not read your calendar. Check the connection and try again.' };
  if (data?.busy_ics_url) await syncBusy(me.id, data.busy_ics_url); // how it went stands in the card with the button
  revalidatePath('/account/calendar');
  return { ok: 'ok' };
}
