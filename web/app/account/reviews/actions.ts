'use server';
import { revalidatePath } from 'next/cache';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { supabaseServer } from '@/lib/supabase/server';
import { toneCheck } from '@/lib/tone';
import { aiToneCheck } from '@/lib/ai-tone';
import { getLang } from '@/lib/i18n';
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
  if (error) return { error: error.message.startsWith('cool-off') ? 'Take a breath: you can reply 1 hour after a low rating.' : error.code === '23505' ? 'You already replied to this review.' : 'Could not post the reply. Try again.' };
  revalidatePath('/account/reviews'); revalidatePath('/business');
  return { ok: 'Reply posted.' };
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
  if (error) return { error: error.code === '23505' ? 'You already reported this review. A moderator is checking it.' : error.message.startsWith('review hidden') ? 'A moderator already hid this review.' : 'Could not send the report. Try again.' };
  revalidatePath('/account/reviews');
  return { ok: 'Sent to a moderator. The review stays up while it is checked.' };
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
  if (error) return { error: error.code === '23505' ? 'You already rated this client for this job.' : 'Could not save the rating. Check the connection and try again.' };
  revalidatePath('/account'); revalidatePath('/account/reviews');
  if (/^[0-9a-f-]{36}$/i.test(booking)) revalidatePath(`/orders/${booking}`);
  return { ok: 'ok' };
}

/** The mark for the payment, given later: "Not paid yet" had left it open (0109). */
export async function ratePayment(_p: unknown, f: FormData): Promise<{ error?: string; ok?: string }> {
  if (!(await getMe())) return { error: SIGNED_OUT };
  const mark = Number(s(f, 'payment')), booking = s(f, 'booking'); if (![1, 2, 3, 4, 5].includes(mark)) return { error: 'Choose a mark from 1 to 5 on each line.' };
  const { error } = await (await supabaseServer()).rpc('rate_payment', { b_id: booking, mark });
  if (error) return { error: error.message.startsWith('rating: not open') ? 'You already rated this client for this job.' : 'Could not save the rating. Check the connection and try again.' };
  revalidatePath(`/orders/${booking}`); return { ok: 'ok' };
}
