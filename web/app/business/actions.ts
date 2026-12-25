'use server';
import { revalidatePath } from 'next/cache';
import { ENGLISH_ONLY, nonLatin } from '@/lib/clean-words';
import { LETTERS_ERROR, NAME_CLAIM_ERROR, claimsLicense, oddLetters } from '@/lib/claims';
import { TEAM_WAITS } from '@/lib/invites';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, pacificParts } from '@/lib/time';
import { safePath } from '@/lib/safe-path';

// datetime-local value "2026-11-16T14:00" is Bay Area wall-clock time
const fromLocal = (v: string) => { const m = v.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/); return m ? atPacific(+m[1], +m[2], +m[3], +m[4], +m[5]).toISOString() : null; };

const s = (f: FormData, k: string) => String(f.get(k) ?? '');
/** Why the office could not assign or move a technician, in words the office can act on (never the database's text). */
function assignError(m: string): string {
  if (m.includes('license needed')) return 'This job needs a CSLB license ($1,000 or more, or a permit), and this technician cannot take licensed work. Choose another technician.';
  // before "arrival time": the same-technician refusal also ends with the words "a new arrival time"
  if (m.includes('same technician')) return 'This technician is already on the visit. Pick another technician, or set a new arrival time.';
  if (m.includes('arrival time:')) return 'Pick the arrival time for the technician.';
  if (m.includes('pick a time in the future')) return 'That arrival time has passed. Pick a time in the future.';
  if (m.includes('too late to confirm')) return 'Too late to confirm the time the client asked for: the request closed an hour before the visit. Set a new arrival time agreed with the client.';
  if (m.includes('time changed: the visit time changed')) return 'The visit time changed meanwhile. Check the new time and save again.';
  if (m.includes('time changed')) return 'The client moved this visit meanwhile. Check the new time and save again.';
  if (m.includes('technician changed: no technician')) return 'This visit changed meanwhile: no technician is on it now. Check it and save again.';
  if (m.includes('technician changed')) return 'This visit changed meanwhile: another technician is on it now. Check it and save again.';
  if (m.includes('bookings_no_overlap') || m.includes('bookings_no_double')) return 'This technician already has a visit at that time. Pick another time or another technician.';
  if (m.includes('technician busy')) return 'This technician is busy at that time in their own calendar. Pick another time or another technician.';
  if (m.includes('visit is under way')) return 'The visit is under way: the technician cannot be changed now.';
  if (m.includes('not on this company team')) return 'This technician is not on your team any more.';
  if (m.includes('technician not checked')) return 'NovaFides has not checked this technician yet, so the office cannot give them visits. Choose another technician.';
  if (m.includes('technician unavailable')) return 'This technician cannot take jobs now. Choose another technician.';
  if (m.includes('request closed')) return 'This request closed an hour before the visit: nobody confirmed it in time. The client gets a notification and can book again.';
  if (m.includes('job is closed')) return 'This job is already closed.';
  return 'Could not save. Please try again.';
}
async function need() { const me = await getMe(); if (!me) redirect('/login?next=/business'); return await supabaseServer(); }

/** What a form of the office gives back: words under its button (the form stays as it was typed). */
export type OfficeState = { error?: string; ok?: string } | undefined;

export async function assign(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const sb = await need();
  const t = s(f, 'time');
  // The page the form stands on (the office page or a day of the board): it says at its top what was saved, because the
  // card itself moves to another place of the list, to a technician's column or to another day.
  const back = safePath(s(f, 'back'), '/business'); const page = back.startsWith('/business') ? back : '/business';
  const to = (k: string, v: string) => `${page}${page.includes('?') ? '&' : '?'}${k}=${encodeURIComponent(v)}#${page === '/business' ? 'jobs' : 'said'}`;
  // A wall-clock time the spring clock change skips (2:30 AM that Sunday) does not exist: say so, never move it quietly.
  const iso = t ? fromLocal(t) : null;
  if (t && (!iso || (() => { const p = pacificParts(new Date(iso)); const m = t.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)!;
    return p.y !== +m[1] || p.m !== +m[2] || p.d !== +m[3] || p.h !== +m[4] || p.min !== +m[5]; })()))
    return { error: 'That time does not exist: the clocks move forward then. Pick another time.' };
  // The visit time the office saw: keeping it confirms the client's request only if the client has not moved it since.
  // The technician the page showed ('' for none) too: a save from a page that is out of date changes nothing.
  const { error } = await sb.rpc('office_assign', { b_id: s(f, 'id'), new_pro: s(f, 'pro'), new_start: iso, seen_start: s(f, 'seen') || null,
    seen_pro: f.has('shown') ? s(f, 'shown') : null });
  if (error) {
    // Someone changed the visit meanwhile: the page is drawn again with what is true now, and the form starts again.
    if (/changed|closed|under way/.test(error.message)) { revalidatePath('/business'); revalidatePath('/business/board'); redirect(to('error', assignError(error.message))); }
    return { error: assignError(error.message) };
  }
  revalidatePath('/business'); revalidatePath('/business/board');
  redirect(to('saved', s(f, 'id')));
}
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
async function createInvite(f: FormData, role: 'technician' | 'manager') {
  const sb = await need();
  // A manager invite works only for the one email the owner names (office access is a lot of trust).
  const email = role === 'manager' ? s(f, 'email').trim().toLowerCase().slice(0, 120) : null;
  if (role === 'manager' && !EMAIL.test(email ?? '')) redirect('/business/team?error=' + encodeURIComponent('Enter the email the new manager signs in with.'));
  const { error } = await sb.from('company_invites').insert({ company_id: s(f, 'company'), role, email });
  if (error) redirect('/business/team?error=' + encodeURIComponent(role === 'manager' ? 'Only the owner can invite a manager.' : await techInviteError(sb, s(f, 'company'))));
  revalidatePath('/business'); revalidatePath('/business/team');
}
// Technicians join only once NovaFides has checked the company's CSLB license (the database refuses the link before).
async function techInviteError(sb: Awaited<ReturnType<typeof supabaseServer>>, company: string) {
  const { data } = await sb.rpc('company_license_ok', { cid: company });
  return data === false ? TEAM_WAITS : 'Could not create the invite link.';
}
export async function inviteTechnician(f: FormData) { await createInvite(f, 'technician'); }
export async function inviteManager(f: FormData) { await createInvite(f, 'manager'); }

// The owner approves or declines a manager who accepted an invite.
export async function answerManager(f: FormData) {
  const sb = await need();
  const yes = s(f, 'answer') === 'yes';
  const { error } = await sb.rpc('answer_manager', { invite_code: s(f, 'code'), yes });
  if (error) redirect('/business/team?error=' + encodeURIComponent(/another office/.test(error.message) ? 'This person already works in another company office, so they cannot be your manager. Decline the request.' : 'Could not save the answer. Reload the page and try again.'));
  revalidatePath('/business'); revalidatePath('/business/team');
  redirect(`/business/team?manager=${yes ? 'yes' : 'no'}`);
}

// The office fills in a technician's profile; the technician gets a link, checks it, adds a photo and joins.
export async function addTechnician(f: FormData) {
  const sb = await need();
  const trade = ['plumbing', 'electrical', 'handyman', 'construction'].includes(s(f, 'trade')) ? s(f, 'trade') : 'plumbing';
  const prefill = { name: s(f, 'name').trim().slice(0, 60), trade, area: s(f, 'area').trim().slice(0, 60), years: Math.max(0, Math.min(60, Number(s(f, 'years')) || 0)) };
  if (prefill.name.length < 3) redirect('/business/team?error=' + encodeURIComponent('Enter the technician’s name.'));
  if (nonLatin(prefill.name + ' ' + prefill.area)) redirect('/business/team?error=' + encodeURIComponent(ENGLISH_ONLY));
  // The technician's name is a person's name: it never says "licensed" (the company's checked license shows instead).
  if (oddLetters(prefill.name)) redirect('/business/team?error=' + encodeURIComponent(LETTERS_ERROR));
  if (claimsLicense(prefill.name)) redirect('/business/team?error=' + encodeURIComponent(NAME_CLAIM_ERROR));
  const { error } = await sb.from('company_invites').insert({ company_id: s(f, 'company'), role: 'technician', prefill });
  if (error) redirect('/business/team?error=' + encodeURIComponent(await techInviteError(sb, s(f, 'company'))));
  revalidatePath('/business'); revalidatePath('/business/team');
}

// Remove someone from the team: office access closes at once, their open visits come back to Open jobs.
export async function removeMember(f: FormData) {
  const sb = await need();
  const { error } = await sb.rpc('company_remove_member', { cid: s(f, 'company'), member: s(f, 'member') });
  if (error) redirect(`/business/team?error=${encodeURIComponent(error.message)}`);
  revalidatePath('/business'); revalidatePath('/business/team'); revalidatePath('/business/board');
  redirect('/business/team?removed=1');
}

// A manager leaves the company office (a manager may have no pro profile, so this lives in the office).
export async function leaveOffice(f: FormData) {
  const me = await getMe();
  if (!me) redirect('/login?next=/business');
  const sb = await supabaseServer();
  const { error } = await sb.rpc('company_remove_member', { cid: s(f, 'company'), member: me.id });
  if (error) redirect('/business/team?error=' + encodeURIComponent('Could not leave the company. Reload the page and try again.'));
  revalidatePath('/account'); revalidatePath('/business'); revalidatePath('/business/team');
  redirect('/account?left=office');
}

// A technician or manager leaves the company team themself.
export async function leaveTeam(f: FormData) {
  const me = await getMe();
  if (!me) redirect('/login?next=/account/profile');
  const sb = await supabaseServer();
  const { error } = await sb.rpc('company_remove_member', { cid: s(f, 'company'), member: me.id });
  if (error) redirect(`/account/profile?error=${encodeURIComponent(error.message)}`);
  revalidatePath('/account'); revalidatePath('/business'); revalidatePath('/business/team');
  redirect('/account/profile?left=1');
}

// The office cancels an invite link it no longer wants (or clears an expired one): the link stops working at once.
export async function cancelInvite(f: FormData) {
  const sb = await need();
  const { data, error } = await sb.from('company_invites').delete().eq('code', s(f, 'code')).is('used_by', null).select('code');
  if (error || !data?.length) redirect('/business/team?error=' + encodeURIComponent('Could not cancel the link. Reload the page and try again.'));
  revalidatePath('/business'); revalidatePath('/business/team');
}

// The office's phone for its own technicians ("Call the office" on their Today screen). Only the team reads it.
export async function saveOfficePhone(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const sb = await need();
  const phone = s(f, 'phone').replace(/\s+/g, ' ').trim().slice(0, 30);
  const company = s(f, 'company');
  if (phone && (!/^[0-9+().\- ]{7,30}$/.test(phone) || (phone.match(/[0-9]/g) ?? []).length < 7)) return { error: 'Enter a phone number, like (650) 555-0123.' };
  const { error } = phone
    ? await sb.from('company_private').upsert({ company_id: company, office_phone: phone, updated_at: new Date().toISOString() })
    : await sb.from('company_private').delete().eq('company_id', company);
  if (error) return { error: 'Could not save. Please try again.' };
  revalidatePath('/business'); revalidatePath('/business/team'); revalidatePath('/account');
  return { ok: phone ? 'Saved: your technicians see “Call the office” now.' : 'Removed: your technicians no longer see an office phone.' };
}
