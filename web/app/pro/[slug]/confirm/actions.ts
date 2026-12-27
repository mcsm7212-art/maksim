'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { failed } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { saveFirstName } from '@/lib/first-name';

type S = { error?: string; ok?: string } | undefined;

/** A past client confirms a job done before or outside NovaFides and leaves a review. It goes to a separate shelf, never into the rating. */
export async function addOutsideReview(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.' };
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const stars = Number(f.get('stars')); const job = String(f.get('job') ?? '').trim().slice(0, 200);
  const body = formText(f.get('body'), 1000); const yr = Number(f.get('year')) || null;
  if (!(stars >= 1 && stars <= 5)) return { error: 'Please choose a rating.' };
  if (job.length < 3) return { error: 'Write what the pro did for you.' };
  if (!f.get('truth')) return { error: 'Please confirm that this pro really did this job for you.' };
  const sb = await supabaseServer();
  const nameErr = await saveFirstName(sb, me, f); if (nameErr) return { error: nameErr }; // it stands under the review
  const { error } = await sb.rpc('add_outside_review', { p: String(f.get('pro')), stars, what: job, words: body || null, yr });
  if (error) {
    const m = error.message;
    return { error: m.includes('pros cannot') ? 'A pro account cannot leave this kind of review.' : m.includes('own profile') ? 'You cannot review yourself.' : m.includes('own team') ? 'You are in the same company as this pro, so you cannot review their work.' : m.includes('name needed') ? 'Please write your name: the pro sees it.'
      : m.includes('inappropriate') || m.includes('english only') ? 'Please write in English and without rude words: everyone sees this text.'
      : m.includes('too many') ? 'You left several such reviews recently. Please try later.' : m.includes('full') ? 'This pro already has the maximum number of such reviews.' : failed(error, 'Could not save. Try again.') };
  }
  const slug = String(f.get('slug') ?? '');
  revalidatePath(`/pro/${slug}`); revalidatePath('/my-home');
  return { ok: 'Thank you! Your review is saved and shown on the pro’s page.' };
}
