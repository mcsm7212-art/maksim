'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificDayPlus, pacificToday } from '@/lib/time';
import { EXT_SITES } from '@/lib/ext-sites';
import { parseMoney } from '@/lib/money';
import { DEAL_WHY, dealError, reviewDeal } from '@/lib/text-rules';

type S = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.';
const FEE_RANGE = 'Visit fee: type a sum from 0 to 1,000 dollars, for example 95, or leave it empty.';
async function pro() {
  const me = await getMe(); if (!me) redirect('/login?next=/account/work');
  if (!me.pro) redirect('/join/pro');
  return { me, sb: await supabaseServer() };
}
const refreshPro = (slug: string) => { revalidatePath('/account/work'); revalidatePath('/account'); revalidatePath(`/pro/${slug}`); revalidatePath(`/${slug}`); revalidatePath('/search'); };

/** Taking jobs, or a pause (optionally until a date). */
export async function setAccepting(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { me, sb } = await pro();
  const take = f.get('take') === '1';
  const until = String(f.get('until') ?? '');
  if (!take && until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { error: 'Pick the day from the calendar.' };
  // the end of a pause is the day the pro takes jobs again: after today (a pause "until today" did nothing), within a year
  if (!take && until && (until <= pacificToday() || until > pacificDayPlus(366))) return { error: 'Pick a day after today and within a year: on that day you take jobs again.' };
  const { error } = await sb.rpc('set_accepting', { take, until: !take && until ? until : null });
  if (error) return { error: /pause end date/.test(error.message) ? 'Pick a day after today and within a year: on that day you take jobs again.' : 'Could not save. Check the connection and try again.' };
  refreshPro(me.pro!.slug);
  return { ok: 'ok' };
}

/** Working days with their own hours. */
export async function saveSchedule(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { me, sb } = await pro();
  const rows: { pro_id: string; weekday: number; start_time: string; end_time: string }[] = [];
  for (let d = 0; d < 7; d++) {
    if (!f.get(`on_${d}`)) continue;
    const a = String(f.get(`start_${d}`) ?? ''), b = String(f.get(`end_${d}`) ?? '');
    if (!/^\d{2}:\d{2}$/.test(a) || !/^\d{2}:\d{2}$/.test(b) || b <= a) return { error: 'Check the hours: the end must be after the start.' };
    rows.push({ pro_id: me.id, weekday: d, start_time: a, end_time: b });
  }
  if (!rows.length) return { error: 'Choose at least one working day, or pause new jobs instead.' };
  await sb.from('availability_rules').delete().eq('pro_id', me.id);
  const { error } = await sb.from('availability_rules').insert(rows);
  if (error) return { error: error.message };
  refreshPro(me.pro!.slug);
  return { ok: 'Schedule saved.' };
}

/** Who may message me: all pros, only my colleagues, or nobody. */
export async function setColleagueChat(f: FormData) {
  if (!isLive()) return;
  const { me, sb } = await pro();
  const v = String(f.get('mode'));
  if (['all', 'contacts', 'off'].includes(v)) await sb.from('pros').update({ colleague_chat: v }).eq('id', me.id);
  revalidatePath('/account/work'); revalidatePath('/friends');
  // From the friends page: come back with a visible "Saved" (bots: the button seemed to do nothing).
  const back = String(f.get('back') ?? '');
  if (/^\/friends\?[\w=&]*$/.test(back)) redirect(back);
}

export async function toggleColleague(f: FormData) {
  if (!isLive()) return;
  const { me, sb } = await pro();
  const id = String(f.get('id'));
  if (f.get('on') === '1') await sb.from('pro_contacts').insert({ pro_id: me.id, colleague_id: id });
  else await sb.from('pro_contacts').delete().eq('pro_id', me.id).eq('colleague_id', id);
  revalidatePath('/account/work'); revalidatePath(String(f.get('path') ?? '/account/work'));
}

// Phone and calls: who sees the number, call hours, and what happens while the pro is not taking jobs.
export async function saveContact(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { me, sb } = await pro();
  const phone = String(f.get('phone') ?? '').trim().slice(0, 30);
  const ok = phone.replace(/\D/g, '').length >= 10;
  if (phone && !ok) return { error: 'Enter a phone number with area code.' };
  const onlyClients = f.get('call_from') === 'clients';
  let days: Record<string, { start: string; end: string }> | null = null;
  if (f.get('call_sched') === 'own') {
    days = {};
    for (let d = 0; d < 7; d++) {
      if (!f.get(`day_${d}`)) continue;
      const start = String(f.get(`start_${d}`) ?? ''), end = String(f.get(`end_${d}`) ?? '');
      if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || end <= start) return { error: 'The end must be after the start' };
      days[d] = { start, end };
    }
  }
  const { error } = await sb.from('pros').update({ public_phone: ok && !onlyClients ? phone : null, call_hours: null, call_from: onlyClients ? 'clients' : 'all', call_days: days,
    call_pause: Boolean(f.get('call_pause')), hide_paused: Boolean(f.get('hide_paused')) }).eq('id', me.id);
  if (error) return { error: 'Could not save. Try again.' };
  if (ok && onlyClients) await sb.from('pro_client_phone').upsert({ pro_id: me.id, phone }, { onConflict: 'pro_id' });
  else await sb.from('pro_client_phone').delete().eq('pro_id', me.id);
  refreshPro(me.pro!.slug); revalidatePath('/account/work'); revalidatePath('/account');
  return { ok: 'Saved.' };
}

/** Links to the pro's profiles on other review sites (checked by an admin before they get the "checked" mark). */
export async function saveExtLinks(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { me, sb } = await pro();
  const links: Record<string, string> = {};
  for (const site of EXT_SITES) {
    const v = String(f.get(site.key) ?? '').trim().split('?')[0].slice(0, 400);
    if (!v) continue;
    if (!site.re.test(v)) return { error: `This does not look like a ${site.name} profile link. Open your profile on ${site.name} and copy the address from the browser.` };
    links[site.key] = v;
  }
  const { error } = await sb.from('pros').update({ ext_links: links }).eq('id', me.id);
  if (error) return { error: 'Could not save. Check the links.' };
  refreshPro(me.pro!.slug);
  return { ok: 'Saved. NovaFides will check that these profiles are yours.' };
}

/** Auto-reply text, the smallest job the pro takes and their visit fee. */
export async function saveTerms(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { me, sb } = await pro();
  const reply = String(f.get('auto_reply') ?? '').trim().slice(0, 300);
  const { badText, notEnglish, ENGLISH_ONLY } = await import('@/lib/clean-words');
  if (reply && badText(reply)) return { error: 'Please remove rude or offensive words. Clients see this text.' };
  if (reply && notEnglish(reply)) return { error: ENGLISH_ONLY };
  // Nothing offered for a review (FTC 16 CFR 465): the same check as the database (0078).
  const deal = reviewDeal(reply); if (deal) return { error: DEAL_WHY[deal] };
  const n = Math.round(Number(String(f.get('min_job') ?? '').replace(/[^\d.]/g, '')) || 0);
  // California: without a CSLB license every job stays under $1,000, so a smallest job of $1,000 or more is not possible.
  if (n >= 1000 && !(await sb.rpc('pro_works_licensed', { p: me.id })).data) return { error: 'Without a checked CSLB license, every job must stay under $1,000, so your smallest job must be under $1,000 too.' };
  // An empty box is "not set" (clients are told to ask), 0 is "no visit fee": two answers, so the box is looked at first.
  const typed = String(f.get('trip_fee') ?? '').trim(); const visit = typed ? (/\d/.test(typed) ? parseMoney(typed) : NaN) : null;
  if (visit != null && !(visit >= 0 && visit <= 1000)) return { error: FEE_RANGE };
  // A form without that box (a page opened before it existed) says nothing about the fee: it stays as it is.
  const { error } = await sb.rpc('set_pro_terms', { reply, smallest: n >= 1 && n <= 100000 ? n : 0, ...(f.has('trip_fee') ? { visit } : {}) });
  if (error) return { error: dealError(error.message) ?? (error.message.includes('english only') ? ENGLISH_ONLY : error.message.includes('visit fee') ? FEE_RANGE : 'Could not save. Try again.') };
  refreshPro(me.pro!.slug);
  return { ok: 'Saved.' };
}

/** Ready replies for the chat (up to 10). */
export async function addSnippet(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { sb } = await pro();
  const body = String(f.get('body') ?? '').trim().slice(0, 300);
  if (body.length < 2) return { error: 'Write a few words.' };
  const deal = reviewDeal(body); if (deal) return { error: DEAL_WHY[deal] };
  const { error } = await sb.from('pro_snippets').insert({ body });
  if (error) return { error: dealError(error.message) ?? (error.message.includes('limit') ? 'You can keep up to 10 ready replies.' : error.message.includes('inappropriate') ? 'Please remove rude or offensive words. Clients see this text.' : 'Could not save. Try again.') };
  revalidatePath('/account/work');
  return { ok: 'Saved.' };
}
export async function deleteSnippet(f: FormData) {
  if (!isLive()) return;
  const { me, sb } = await pro();
  await sb.from('pro_snippets').delete().eq('id', Number(f.get('id'))).eq('pro_id', me.id);
  revalidatePath('/account/work');
}
