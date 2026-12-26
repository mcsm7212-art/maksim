'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { HANDLE_CLAIM_ERROR, claimsLicense } from '@/lib/claims';
import { failed } from '@/lib/lost';
import { supabaseServer } from '@/lib/supabase/server';

export type HandleState = { error?: string; ok?: string } | undefined;

const AGAIN = 'Could not save. Check the connection and try again.';

export async function saveHandle(_p: HandleState, f: FormData): Promise<HandleState> {
  const me = await getMe(); if (!me?.pro) redirect('/account');
  const sb = await supabaseServer();
  // The address is printed on business cards: like a name, it never says "licensed" (the database refuses it too).
  if (claimsLicense(String(f.get('handle') ?? ''))) return { error: HANDLE_CLAIM_ERROR };
  const { error } = await sb.rpc('set_handle', { new_handle: String(f.get('handle') ?? '') });
  if (error) {
    const m = error.message;
    return { error: m.includes('license claim') ? HANDLE_CLAIM_ERROR : m.includes('rude words') ? 'This address has a rude word in it. Choose another one.' : m.includes('reserved') ? 'This address is reserved by the site.'
      : m.includes('taken') ? 'This address is already taken.' : m.includes('3-30 letters') ? 'Use 3–30 Latin letters, digits or single dashes. A dash cannot be first or last.' : failed(error, AGAIN) };
  }
  revalidatePath('/account/card');
  return { ok: 'Saved. Your old address keeps working.' };
}

/** The phone is printed as it was typed: a wrong one is refused with words, and the number on the card stays as it was. */
export async function saveCardPhone(_p: HandleState, f: FormData): Promise<HandleState> {
  const me = await getMe(); if (!me?.pro) redirect('/account');
  const sb = await supabaseServer();
  const phone = String(f.get('phone') ?? '').trim().slice(0, 30);
  if (phone && !(/^[\d+()\-.\s]+((x|ext\.?)\s*\d+)?$/i.test(phone) && phone.replace(/\D/g, '').length >= 10)) return { error: 'Enter a phone number with area code.' };
  const { error } = await sb.from('pro_private').upsert({ pro_id: me.id, card_phone: phone || null }, { onConflict: 'pro_id' });
  if (error) return { error: failed(error, AGAIN) };
  revalidatePath('/account/card');
  return { ok: 'Saved.' };
}
