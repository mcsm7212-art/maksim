'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { supabaseServer } from '@/lib/supabase/server';
import { toneCheck } from '@/lib/tone';
import { aiToneCheck } from '@/lib/ai-tone';
import { getLang } from '@/lib/i18n';
import { failed, standing, WENT_FIRST } from '@/lib/lost';
import { SIGNED_OUT } from '@/lib/signed-out';
import { DEAL_WHY, dealError, reviewDeal } from '@/lib/text-rules';

export type ReplyState = { error?: string; ok?: string } | undefined;
const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function replyToReview(_p: ReplyState, f: FormData): Promise<ReplyState> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const body = formText(f.get('body'), 600);
  const deal = reviewDeal(body); if (deal) return { error: DEAL_WHY[deal] };
  const tone = toneCheck(body); if (tone) return { error: tone };
  const sb = await supabaseServer();
  const { data: review } = await sb.from('reviews').select('body').eq('id', s(f, 'review')).maybeSingle();
  const ai = await aiToneCheck(body, review?.body ?? '', await getLang());
  if (ai && !ai.ok) return { error: ai.suggestion || 'Please make the reply calmer before posting.' };
  const { error } = await sb.from('review_replies').insert({ review_id: s(f, 'review'), author_id: me.id, body });
  if (error && dealError(error.message)) return { error: dealError(error.message)! };
  const ALREADY = 'You already replied to this review.', { data: found } = error?.code === '23505' ? await sb.from('review_replies').select('review_id').eq('review_id', s(f, 'review')).eq('author_id', me.id) : { data: null };
  // (23505: one reply to a review. These very words stand there: the first press has done its work)
  const no = error?.code === '23505' ? await standing(sb.from('review_replies').select('body, at:created_at').eq('review_id', s(f, 'review')).eq('author_id', me.id).maybeSingle(), (r) => r.body === body, f, ALREADY)
    : error ? (error.message.startsWith('cool-off') ? 'Take a breath: you can reply 1 hour after a low rating.' : failed(error, 'Could not post the reply. Try again.')) : undefined;
  // The technician and the office answer the same reviews: the one reply there may be the other's. The page then shows it.
  const other = no === ALREADY && found?.length === 0;
  if (no && no !== WENT_FIRST && !other) return { error: no };
  revalidatePath('/account/reviews'); revalidatePath('/business');
  return other ? { error: 'This review has a reply already: your office or your technician was first. It stands on the page now.' } : no ? { error: no } : { ok: 'Reply posted.' };
}

export async function reportReview(_p: ReplyState, f: FormData): Promise<ReplyState> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  const reason = s(f, 'reason');
  if (!['not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other'].includes(reason)) return { error: 'Choose a reason.' };
  const details = formText(f.get('details'), 1000); if (reason === 'other' && details.length < 5) return { error: 'Write in a few words why.' };
  const sb = await supabaseServer();
  const { error } = await sb.from('review_reports').insert({ review_id: s(f, 'review'), reporter_id: me.id, reason, details: details || null });
  // One open report per person and review: a second one (another tab, a second tap) is answered in words, not refused raw.
  // A review a moderator already hid takes no report (one sent from a page opened before that) (Codex Part 6 review 15).
  const no = error?.code === '23505' ? await standing(sb.from('review_reports').select('reason, details, at:created_at').eq('review_id', s(f, 'review')).eq('reporter_id', me.id).eq('status', 'open').maybeSingle(), (r) => r.reason === reason && (r.details ?? '') === details, f, 'You already reported this review. A moderator is checking it.')
    : error ? (error.message.startsWith('review hidden') ? 'A moderator already hid this review.' : failed(error, 'Could not send the report. Try again.')) : undefined;
  if (no && no !== WENT_FIRST) return { error: no };
  revalidatePath('/account/reviews');
  return no ? { error: no } : { ok: 'Sent to a moderator. The review stays up while it is checked.' };
}

export async function rateClient(_p: unknown, f: FormData): Promise<{ error?: string; ok?: string }> {
  const me = await getMe(); if (!me) return { error: SIGNED_OUT };
  // Each mark is chosen by the pro (no mark is filled in for them): 1 to 5.
  const n = (k: string) => { const x = Number(s(f, k)); return Number.isInteger(x) && x >= 1 && x <= 5 ? x : null; };
  const agreements = n('agreements'), access = n('access'), payment = n('payment');
  if (agreements == null || access == null || (payment == null && s(f, 'payment') !== 'later')) return { error: 'Choose a mark from 1 to 5 on each line.' };
  const sb = await supabaseServer();
  const booking = s(f, 'booking');
  const { error } = await sb.from('client_ratings').insert({ booking_id: booking, pro_id: me.id, client_id: s(f, 'client'), agreements, access, payment });
  const no = error?.code === '23505' ? await standing(sb.from('client_ratings').select('agreements, access, payment, at:created_at').eq('booking_id', booking).maybeSingle(), (r) => r.agreements === agreements && r.access === access && r.payment === payment, f, 'You already rated this client for this job.')
    : error ? error.message.startsWith('account closed') ? 'This client closed the account, so nobody rates them any more.' : failed(error, 'Could not save the rating. Check the connection and try again.') : undefined;
  if (no && no !== WENT_FIRST) return { error: no };
  revalidatePath('/account'); revalidatePath('/account/reviews');
  if (/^[0-9a-f-]{36}$/i.test(booking)) revalidatePath(`/orders/${booking}`);
  return no ? { error: no } : { ok: 'ok' };
}

/** The mark for the payment, given later: "Not paid yet" had left it open (0109). */
export async function ratePayment(_p: unknown, f: FormData): Promise<{ error?: string; ok?: string }> {
  if (!(await getMe())) return { error: SIGNED_OUT };
  const mark = Number(s(f, 'payment')), booking = s(f, 'booking'); if (![1, 2, 3, 4, 5].includes(mark)) return { error: 'Choose a mark from 1 to 5 on each line.' };
  const sb = await supabaseServer(), { error } = await sb.rpc('rate_payment', { b_id: booking, mark });
  const no = error?.message.startsWith('rating: not open') ? await standing(sb.from('client_ratings').select('payment').eq('booking_id', booking).maybeSingle(), (r) => r.payment === mark, f, 'You already rated this client for this job.')
    : error ? failed(error, 'Could not save the rating. Check the connection and try again.') : undefined;
  if (no && no !== WENT_FIRST) return { error: no };
  revalidatePath(`/orders/${booking}`); return no ? { error: no } : { ok: 'ok' };
}
