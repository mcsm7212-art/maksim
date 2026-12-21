'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { toneCheck } from '@/lib/tone';
import { aiToneCheck } from '@/lib/ai-tone';
import { getLang } from '@/lib/i18n';
import { DEAL_WHY, dealError, reviewDeal } from '@/lib/text-rules';

export type ReplyState = { error?: string; ok?: string } | undefined;
const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function replyToReview(_p: ReplyState, f: FormData): Promise<ReplyState> {
  const me = await getMe(); if (!me) redirect('/login?next=/account/reviews');
  const body = s(f, 'body');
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
  const me = await getMe(); if (!me) redirect('/login?next=/account/reviews');
  const reason = s(f, 'reason');
  if (!['not_a_customer', 'extortion', 'abuse', 'personal_data', 'competitor', 'other'].includes(reason)) return { error: 'Choose a reason.' };
  const sb = await supabaseServer();
  const { error } = await sb.from('review_reports').insert({ review_id: s(f, 'review'), reporter_id: me.id, reason, details: s(f, 'details').slice(0, 1000) || null });
  // One open report per person and review: a second one (another tab, a second tap) is answered in words, not refused raw.
  // A review a moderator already hid takes no report (one sent from a page opened before that) (Codex Part 6 review 15).
  if (error) return { error: error.code === '23505' ? 'You already reported this review. A moderator is checking it.' : error.message.startsWith('review hidden') ? 'A moderator already hid this review.' : 'Could not send the report. Try again.' };
  return { ok: 'Sent to a moderator. The review stays up while it is checked.' };
}

export async function rateClient(f: FormData) {
  const me = await getMe(); if (!me) redirect('/login?next=/account');
  const n = (k: string) => Math.min(5, Math.max(1, Number(s(f, k)) || 5));
  const sb = await supabaseServer();
  const booking = s(f, 'booking');
  await sb.from('client_ratings').insert({ booking_id: booking, pro_id: me.id, client_id: s(f, 'client'), agreements: n('agreements'), access: n('access'), payment: n('payment') });
  revalidatePath('/account'); revalidatePath('/account/reviews');
  if (/^[0-9a-f-]{36}$/i.test(booking)) revalidatePath(`/orders/${booking}`);
}
