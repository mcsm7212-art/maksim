'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { formText } from '@/lib/form-words';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificDayPlus, pacificToday } from '@/lib/time';
import { EXT_SITES } from '@/lib/ext-sites';
import { getT } from '@/lib/i18n';
import { LICENSE_COLS, licenseOf } from '@/lib/license-of';
import { parseMoney } from '@/lib/money';
import { minSet } from '@/lib/pro-price';
import { wasOf } from '@/lib/profile-known';
import { DEAL_WHY, dealError, reviewDeal } from '@/lib/text-rules';
import { HOURS_WRONG, mergeWeek, NO_DAY, sameDay, saveWeek, weekFromRows, weekOf } from '@/lib/week-hours';

type S = { error?: string; ok?: string } | undefined;
const DEMO = 'Demo mode: nothing was saved. Connect the database to accept real sign-ups.';
const AGAIN = 'Could not save. Check the connection and try again.';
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
  if (error) return { error: /pause end date/.test(error.message) ? 'Pick a day after today and within a year: on that day you take jobs again.' : AGAIN };
  if (!take) { await sb.rpc('set_online_spot', { hours: 0 }); revalidatePath('/online'); } // "Online now" is for pros who take jobs
  refreshPro(me.pro!.slug);
  return { ok: 'ok' };
}

/** Working days with their own hours. Only the days changed on this page are written (lib/week-hours). */
export async function saveSchedule(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { me, sb } = await pro();
  const now = weekOf(f); if (!now) return { error: HOURS_WRONG };
  const read = () => sb.from('availability_rules').select('weekday, start_time, end_time').eq('pro_id', me.id);
  const { data: rows, error } = await read();
  if (error) return { error: AGAIN };
  const saved = weekFromRows(rows), was = wasOf(f)?.week ?? saved, { week, mine, newer: before } = mergeWeek(now, was, saved);
  if (!Object.keys(now).length || !Object.keys(week).length) return { error: NO_DAY };
  const bad = await saveWeek(sb, me.id, week, mine); if (bad) return { error: bad };
  // Read again: a day saved elsewhere in this very second is in the list too, and this page still shows its older hours.
  const after = await read(), now2 = weekFromRows(after.data), newer = after.error ? before : [0, 1, 2, 3, 4, 5, 6].some((d) => !mine.includes(d) && !sameDay(now2[d], was[d]));
  refreshPro(me.pro!.slug);
  return { ok: newer ? 'Schedule saved. Days you changed meanwhile in another tab or on another device keep those newer hours: they are in the list now.' : 'Schedule saved.' };
}

/** Who may message me: all pros, only my colleagues, or nobody. */
export async function setColleagueChat(f: FormData) {
  if (!isLive()) return;
  const { me, sb } = await pro();
  const v = String(f.get('mode'));
  const { error } = ['all', 'contacts', 'off'].includes(v) ? await sb.from('pros').update({ colleague_chat: v }).eq('id', me.id) : { error: null };
  revalidatePath('/account/work'); revalidatePath('/friends');
  // Back on the friends page the box says "Saved" (bots: the button seemed to do nothing), or that it was not.
  const back = String(f.get('back') ?? '');
  if (/^\/friends\?[\w=&]*$/.test(back)) redirect(error ? '/friends?tab=friends&ok=nochat' : back);
}

// Phone and calls: who sees the number, call hours, and what happens while the pro is not taking jobs.
export async function saveContact(_p: S, f: FormData): Promise<S> {
  if (!isLive()) return { error: DEMO };
  const { me, sb } = await pro();
  const phone = String(f.get('phone') ?? '').trim().slice(0, 30);
  const ok = phone.replace(/\D/g, '').length >= 10;
  if (phone && !ok) return { error: 'Enter a phone number with area code.' };
  const onlyClients = f.get('call_from') === 'clients';
  // Own call hours need a day: a week without one said "no hours", and the "Call" button then stood on the page at any hour.
  const days = f.get('call_sched') === 'own' ? weekOf(f) : null;
  if (f.get('call_sched') === 'own' && !days) return { error: HOURS_WRONG };
  if (days && !Object.keys(days).length) return { error: 'Choose at least one day when you take calls, or “Same as my work schedule”. If you do not want calls, choose “Only my clients” or leave the phone empty.' };
  // the settings and the number that only clients see are saved together, or nothing is (0111)
  const { error } = await sb.rpc('save_calls', { tel: phone, only_clients: onlyClients, days, pause: Boolean(f.get('call_pause')), hide: Boolean(f.get('hide_paused')) });
  if (error) return { error: 'Could not save. Try again.' };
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
    // said in the reader's language here: the form shows an error as one text, without places to fill
    if (!site.re.test(v)) return { error: (await getT())('This does not look like a {site} profile link. Open your profile on {site} and copy the address from the browser.', { site: site.name }) };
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
  const reply = formText(f.get('auto_reply'), 300);
  const { badText, notEnglish, ENGLISH_ONLY } = await import('@/lib/clean-words');
  if (reply && badText(reply)) return { error: 'Please remove rude or offensive words. Clients see this text.' };
  if (reply && notEnglish(reply)) return { error: ENGLISH_ONLY };
  // Nothing offered for a review (FTC 16 CFR 465): the same check as the database (0078).
  const deal = reviewDeal(reply); if (deal) return { error: DEAL_WHY[deal] };
  const n = Math.round(Number(String(f.get('min_job') ?? '').replace(/[^\d.]/g, '')) || 0);
  // California: without a CSLB license every job stays under $1,000, so a smallest job of $1,000 or more is not possible.
  if (n >= 1000) {
    const [{ data: may, error: e1 }, { data: lic, error: e2 }] = await Promise.all([sb.rpc('pro_works_licensed', { p: me.id }), sb.from('pros').select(LICENSE_COLS).eq('id', me.id).maybeSingle()]);
    if (e1 || e2) return { error: 'Could not save. Try again.' }; // no answer does not mean "no license"
    if (!may) return { error: minSet(licenseOf(lic)) };
  }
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
  const { me, sb } = await pro();
  const body = formText(f.get('body'), 300);
  if (body.length < 2) return { error: 'Write a few words.' };
  const deal = reviewDeal(body); if (deal) return { error: DEAL_WHY[deal] };
  // The same words twice are two equal buttons over the message box, and both count toward the ten.
  const { data: have, error: silent } = await sb.from('pro_snippets').select('body').eq('pro_id', me.id); if (silent) return { error: 'Could not save. Try again.' };
  if ((have ?? []).some((x) => x.body.trim().toLowerCase() === body.toLowerCase())) return { error: 'You have this reply already.' };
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
