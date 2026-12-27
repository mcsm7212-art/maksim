'use server';
import { revalidatePath } from 'next/cache';
import { ENGLISH_ONLY, nonLatin } from '@/lib/clean-words';
import { LETTERS_ERROR, NAME_CLAIM_ERROR, claimsLicense, oddLetters } from '@/lib/claims';
import { siteName } from '@/lib/first-name';
import { getLang, getT } from '@/lib/i18n';
import { TEAM_WAITS } from '@/lib/invites';
import { firstAt, LOST, LOST_PRESS, pressedAgain, refused, silent as noAnswer } from '@/lib/lost';
import { stampText } from '@/lib/notes';
import { jobStepError, lengthError } from '@/lib/orders';
import { USUAL_LENGTH, lengthOk } from '@/lib/visit-length';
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
  if (m.includes('same technician')) return 'This technician is already on the visit. Pick another technician, another time or another length.';
  if (m.includes('arrival time:')) return 'Pick the arrival time for the technician.';
  if (m.includes('pick a time in the future')) return 'That arrival time has passed. Pick a time in the future.';
  if (m.includes('too late to confirm')) return 'Too late to confirm the time the client asked for: the request closed an hour before the visit. Set a new arrival time agreed with the client.';
  if (m.includes('time changed: the visit time changed')) return 'The visit time changed meanwhile. Check the new time and save again.';
  if (m.includes('time changed')) return 'The client moved this visit meanwhile. Check the new time and save again.';
  if (m.includes('technician changed: no technician')) return 'This visit changed meanwhile: no technician is on it now. Check it and save again.';
  if (m.includes('technician changed')) return 'This visit changed meanwhile: another technician is on it now. Check it and save again.';
  if (m.includes('bookings_no_overlap') || m.includes('bookings_no_double')) return 'This technician already has a visit at that time. Pick another time, a shorter visit or another technician.';
  if (m.includes('technician busy')) return 'This technician is busy at that time in their own calendar. Pick another time, a shorter visit or another technician.';
  if (m.includes('visit is under way')) return 'The visit is under way: the technician cannot be changed now.';
  if (m.includes('not on this company team')) return 'This technician is not on your team any more.';
  if (m.includes('technician not checked')) return 'NovaFides has not checked this technician yet, so the office cannot give them visits. Choose another technician.';
  if (m.includes('technician unavailable')) return 'This technician cannot take jobs now. Choose another technician.';
  // (the client and they have blocked one another, or it is their own order: the office does not read which, 0109)
  if (m.includes('technician barred')) return 'This technician cannot take this client’s visits. Choose another technician.';
  if (m.includes('request closed')) return 'This request closed an hour before the visit: nobody confirmed it in time. The client gets a notification and can book again.';
  if (m.includes('job is closed')) return 'This job is already closed.';
  return 'Could not save. Please try again.';
}
async function need() { const me = await getMe(); if (!me) redirect('/login?next=/business'); return await supabaseServer(); }
/** A page of the office that was left open by somebody who has left it since, or was taken off it: nothing they press there is done. */
const OUT = 'You are not in this company’s office any more, so nothing was changed.';
const out = (e: { message: string } | null) => Boolean(e?.message.includes('not allowed'));
const inOffice = async (company: string) => Boolean((await getMe())?.companies.some((c) => c.id === company && c.role !== 'technician'));

/** What a form of the office gives back: words under its button (the form stays as it was typed). */
export type OfficeState = { error?: string; ok?: string } | undefined;
/** The answer of the assign form. `changed`: refused because the visit is another one than the page showed; the page is drawn again as
 *  it is now, and the pick stays under the reason (components/AssignForm.tsx). */
export type AssignState = { error?: string; ok?: string; changed?: boolean } | undefined;
/** Why it did not work: `say` when the database refused. Without an answer of the database nobody knows whether it was done, and that is
 *  what the form says (lib/lost.ts). `typed`: something was typed or picked in it. */
const no = (e: { code?: string }, say: string, typed = false): { error: string } => ({ error: refused(e.code) ? say : typed ? LOST : LOST_PRESS });

const CHANGED = 'This visit has changed since you opened the page. Look at it as it is now, then decide again.';
const ASK_OVER = 'This was settled already, so nothing was sent now. The page shows how the visit stands.';

/** The page a form of a visit stands on (the office page or a day of the board), with that visit in its address: its card says what was
 *  done, wherever it stands by now (Saved.tsx): in another place of the list, in a technician's column. */
const atCard = (f: FormData, id: string, did = ''): string => {
  const back = safePath(s(f, 'back'), '/business'), page = back.startsWith('/business') ? back : '/business';
  return `${page}${page.includes('?') ? '&' : '?'}saved=${encodeURIComponent(id)}${did ? `&did=${did}` : ''}#job-${encodeURIComponent(id)}`;
};

export async function assign(_p: AssignState, f: FormData): Promise<AssignState> {
  const sb = await need();
  const t = s(f, 'time');
  // A wall-clock time the spring clock change skips (2:30 AM that Sunday) does not exist: say so, never move it quietly.
  const iso = t ? fromLocal(t) : null;
  if (t && (!iso || (() => { const p = pacificParts(new Date(iso)); const m = t.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)!;
    return p.y !== +m[1] || p.m !== +m[2] || p.d !== +m[3] || p.h !== +m[4] || p.min !== +m[5]; })()))
    return { error: 'That time does not exist: the clocks move forward then. Pick another time.' };
  // How long it takes goes along only when the office changed it: "2 hours" that stood there because nobody had said it stays unsaid.
  const long = Number(s(f, 'hrs')) || 0, hrs = long && long !== (Number(s(f, 'had')) || USUAL_LENGTH) ? long : null;
  if (hrs != null && !lengthOk(hrs)) return { error: 'Choose how long the visit takes.' };
  // Pressed once more because no answer came: when the visit stands as this form asks by now, the first press did it. (Without this the office
  // read that "another technician is on it now", and a proposal went to the client twice.)
  if (pressedAgain(f)) {
    const { data: b, error: silent } = await sb.from('bookings').select('pro_id, starts_at, hours, swap_proposed_pro').eq('id', s(f, 'id')).maybeSingle();
    if (silent) return { error: LOST };
    const at = (x: string | null) => (x ? Date.parse(x) : 0), seen = at(s(f, 'seen')), start = iso ? at(iso) : seen, pro = s(f, 'pro'), onlyLength = pro === s(f, 'shown') && start === seen;
    const given = b?.pro_id === pro && at(b.starts_at) === start && !(onlyLength && hrs == null), proposed = b?.swap_proposed_pro === pro && !f.has('time');
    if ((given || proposed) && (hrs == null || Number(b.hours) === hrs)) { revalidatePath('/business'); revalidatePath('/business/board'); redirect(atCard(f, s(f, 'id'), given && onlyLength ? 'hours' : '')); }
  }
  // The visit time the office saw: keeping it confirms the client's request only if the client has not moved it since.
  // The technician the page showed ('' for none) too: a save from a page that is out of date changes nothing.
  const { data: did, error } = await sb.rpc('office_assign', { b_id: s(f, 'id'), new_pro: s(f, 'pro'), new_start: iso, seen_start: s(f, 'seen') || null,
    seen_pro: f.has('shown') ? s(f, 'shown') : null, hrs });
  if (error) {
    if (out(error)) return { error: OUT };
    // Someone changed the visit meanwhile: the page is drawn again with what is true now.
    if (/changed|closed|under way/.test(error.message)) { revalidatePath('/business'); revalidatePath('/business/board'); return { error: assignError(error.message), changed: true }; }
    // The same technician and time, only longer, and their next visit or a promise to a colleague stands in the way: the database
    // says when that one starts.
    const next = lengthError(error.message, true);
    if (next.at) return { error: (await getT())(next.text, { time: stampText(next.at, await getLang()) }) };
    return no(error, assignError(error.message), true);
  }
  revalidatePath('/business'); revalidatePath('/business/board');
  redirect(atCard(f, s(f, 'id'), did === 'hours_set' ? 'hours' : ''));
}
/** "Confirm" for the technician, on the office page and on the day board. The visit time and the technician the page showed go along: a
 *  press on a page that is out of date changes nothing. */
export async function confirmVisit(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const sb = await need(); const id = s(f, 'id'), pro = s(f, 'seen_pro');
  const { error } = await sb.rpc('set_booking_status', { b_id: id, new_status: 'confirmed', seen_start: s(f, 'seen') || null, ...(/^[0-9a-f-]{36}$/i.test(pro) ? { seen_pro: pro } : {}) });
  if (noAnswer(error)) return { error: LOST_PRESS };
  if (out(error)) return { error: OUT };
  revalidatePath('/account'); revalidatePath('/business'); revalidatePath('/business/board');
  // (both pages are drawn again with this answer: nobody has to reload them to see who is on the visit now)
  if (error) return no(error, /technician changed|step changed/.test(error.message) ? CHANGED : jobStepError(error.message));
  redirect(atCard(f, id, 'confirmed'));
}
/** "Keep the technician": the office answers what the technician or the client asked, without changing the visit. An ask is settled too when
 *  a colleague gives the visit to somebody else, and the database then does nothing with this press: the visit says who stays on it. */
export async function keepTechnician(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const sb = await need(); const id = s(f, 'id');
  const { data: closed, error } = await sb.rpc('close_office_request', { req: s(f, 'req') });
  const { data: b, error: silent } = await sb.from('bookings').select('pro_id, status').eq('id', id).maybeSingle();
  if (noAnswer(error) || silent) return { error: LOST_PRESS };
  if (out(error)) return { error: OUT };
  revalidatePath('/business'); revalidatePath('/business/board');
  if (error) return { error: 'Could not save. Reload the page and try again.' };
  if (!b || ['done', 'cancelled'].includes(b.status) || (f.has('shown') && b.pro_id !== s(f, 'shown'))) return { error: CHANGED };
  if (closed === false && !pressedAgain(f)) return { error: ASK_OVER }; // (nobody is told anything by this press)
  redirect(atCard(f, id, 'stays'));
}
/** The office opens the chat with a technician of its own team: the same one the technician opens with "Write to the office". */
export async function writeToTech(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const sb = await need();
  const { data: chat, error } = await sb.rpc('open_team_chat', { tech: s(f, 'tech') });
  if (chat) redirect(`/messages/${chat}`);
  const m = error?.message ?? '';
  return { error: m.includes('not on your team') ? 'This technician is not on your team any more.' : m.includes('not accepting messages') ? 'This person is not accepting messages right now.' : 'The chat did not open. Please try again.' };
}
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const LINK_READY = 'The link is ready: it stands above. Send it yourself, the site does not send it for you.';
/** Makes an invite link, unless the same one is open already: a second tap a moment later (the same details or none), or the same
 *  manager's email (one person, one open link). */
async function newInvite(f: FormData, v: { role: 'technician' | 'manager'; email?: string; prefill?: { name: string } & Record<string, unknown> }): Promise<OfficeState> {
  const me = await getMe(); if (!me) redirect('/login?next=/business/team');
  const sb = await supabaseServer(), company = s(f, 'company');
  if (!(await inOffice(company))) return { error: OUT };
  const { data: open, error: silent } = await sb.from('company_invites').select('email, prefill, created_by, created_at').eq('company_id', company).eq('role', v.role).is('used_by', null)
    .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(100);
  if (silent) return no(silent, 'Could not create the invite link.', Boolean(v.email || v.prefill));
  const list = (open ?? []) as { email: string | null; prefill: Record<string, unknown> | null; created_by: string | null; created_at: string }[];
  const same = (x: Record<string, unknown> | null) => ['name', 'trade', 'area', 'years'].every((k) => String(x?.[k] ?? '') === String(v.prefill?.[k] ?? '')); // (changed before the second press: a link of its own)
  if (v.email && list.some((i) => i.email?.toLowerCase() === v.email)) { revalidatePath('/business/team'); return { ok: pressedAgain(f) ? LINK_READY : 'This email has an open invite already: its link stands above. Send it to the person yourself.' }; }
  if (v.role === 'technician' && list.some((i) => i.created_by === me.id && same(i.prefill) && new Date(i.created_at).getTime() > (pressedAgain(f) ? firstAt(f) : Date.now() - 8000))) { revalidatePath('/business/team'); return { ok: LINK_READY }; }
  const { error } = await sb.from('company_invites').insert({ company_id: company, role: v.role, email: v.email ?? null, ...(v.prefill ? { prefill: v.prefill } : {}) });
  if (error) return no(error, v.role === 'manager' ? 'Only the owner can invite a manager.' : await techInviteError(sb, company), Boolean(v.email || v.prefill));
  revalidatePath('/business'); revalidatePath('/business/team');
  return { ok: LINK_READY };
}
// Technicians join only once NovaFides has checked the company's CSLB license (the database refuses the link before).
async function techInviteError(sb: Awaited<ReturnType<typeof supabaseServer>>, company: string) {
  const { data } = await sb.rpc('company_license_ok', { cid: company });
  return data === false ? TEAM_WAITS : 'Could not create the invite link.';
}
export async function inviteTechnician(_p: OfficeState, f: FormData): Promise<OfficeState> { return newInvite(f, { role: 'technician' }); }
// A manager invite works only for the one email the owner names (office access is a lot of trust).
export async function inviteManager(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const email = s(f, 'email').trim().toLowerCase().slice(0, 120);
  return EMAIL.test(email) ? newInvite(f, { role: 'manager', email }) : { error: 'Enter the email the new manager signs in with.' };
}

// The owner approves or declines a manager who accepted an invite.
export async function answerManager(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const sb = await need();
  const yes = s(f, 'answer') === 'yes';
  const { error } = await sb.rpc('answer_manager', { invite_code: s(f, 'code'), yes });
  // Nothing waits any more: pressed once more because no answer came, and this very answer stands.
  const was = error?.message.includes('nothing to answer') ? (await sb.from('company_invites').select('waiting, declined_at').eq('code', s(f, 'code')).maybeSingle()).data : null;
  if (error && !(was && !was.waiting && Boolean(was.declined_at) !== yes)) return no(error, /another office/.test(error.message) ? 'This person already works in another company office, so they cannot be your manager. Decline the request.' : 'Could not save the answer. Reload the page and try again.');
  revalidatePath('/business'); revalidatePath('/business/team');
  redirect(`/business/team?manager=${yes ? 'yes' : 'no'}`);
}

// The office fills in a technician's profile; the technician gets a link, checks it, adds a photo and joins.
export async function addTechnician(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const trade = ['plumbing', 'electrical', 'handyman', 'construction'].includes(s(f, 'trade')) ? s(f, 'trade') : 'plumbing';
  const prefill = { name: s(f, 'name').trim().slice(0, 60), trade, area: s(f, 'area').trim().slice(0, 60), years: Math.max(0, Math.min(60, Number(s(f, 'years')) || 0)) };
  if (prefill.name.length < 3 || siteName(prefill.name)) return { error: 'Enter the technician’s name.' }; // ("NovaFides Support" is nobody's name: the database refused it only when the person joined)
  if (nonLatin(prefill.name + ' ' + prefill.area)) return { error: ENGLISH_ONLY };
  // The technician's name is a person's name: it never says "licensed" (the company's checked license shows instead).
  if (oddLetters(prefill.name)) return { error: LETTERS_ERROR };
  if (claimsLicense(prefill.name)) return { error: NAME_CLAIM_ERROR };
  return newInvite(f, { role: 'technician', prefill });
}

// The owner or a manager who also does the work: their pro page joins the own team as a technician's, or leaves it. Their
// place in the office stays.
export async function joinOwnTeam(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const sb = await need();
  const into = s(f, 'into') === 'yes';
  if (!(await inOffice(s(f, 'company')))) return { error: OUT };
  const { error } = await sb.rpc('join_own_team', { c_id: s(f, 'company'), join_it: into });
  const m = error?.message ?? '';
  if (m.includes('no pro page')) return { error: 'You have no pro page yet. Make it first, then come back here.' };
  if (m.includes('on another team')) return { error: 'Your pro page is on the team of another company. Leave that team first: “Leave the team…” in “Edit profile”.' };
  if (m.includes('your page is not checked')) return { error: 'NovaFides has not checked your pro page yet. Press this button after the check.' };
  if (m.includes('the company is not checked')) return { error: TEAM_WAITS };
  if (m.includes('open visits')) return { error: 'You still have visits of the company. Finish them, or give them to another technician first.' };
  if (error) return no(error, 'Could not save. Please try again.');
  revalidatePath('/business'); revalidatePath('/business/team'); revalidatePath('/business/board'); revalidatePath('/account');
  redirect(`/business/team?own=${into ? 'in' : 'out'}`);
}

/** Why somebody could not be taken off the team, in words (never the database's text). */
const removeError = (m: string) => (m.includes('owner cannot') ? 'The owner cannot leave the company or be removed from it.' : m.includes('not allowed') ? 'Only the owner can remove a manager.' : 'Could not save. Please try again.');

// Remove someone from the team: office access closes at once, their open visits come back to Open jobs.
export async function removeMember(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const sb = await need();
  if (!(await inOffice(s(f, 'company')))) return { error: OUT };
  const { error } = await sb.rpc('company_remove_member', { cid: s(f, 'company'), member: s(f, 'member') });
  if (error) return no(error, removeError(error.message));
  revalidatePath('/business'); revalidatePath('/business/team'); revalidatePath('/business/board');
  redirect(`/business/team?removed=${s(f, 'role') === 'technician' ? 'tech' : '1'}`);
}

// A manager leaves the company office (a manager may have no pro profile, so this lives in the office).
export async function leaveOffice(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const me = await getMe();
  if (!me) redirect('/login?next=/business');
  const sb = await supabaseServer();
  const { error } = await sb.rpc('company_remove_member', { cid: s(f, 'company'), member: me.id });
  if (error) return no(error, 'Could not leave the company. Reload the page and try again.');
  revalidatePath('/account'); revalidatePath('/business'); revalidatePath('/business/team');
  redirect(`/account?left=${me.pro && me.pro.company_id === s(f, 'company') ? 'both' : 'office'}`);
}

// A technician or manager leaves the company team themself.
export async function leaveTeam(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const me = await getMe();
  if (!me) redirect('/login?next=/account/profile');
  const sb = await supabaseServer();
  const { error } = await sb.rpc('company_remove_member', { cid: s(f, 'company'), member: me.id });
  if (error) return no(error, removeError(error.message));
  revalidatePath('/account'); revalidatePath('/business'); revalidatePath('/business/team');
  redirect('/account/profile?left=1');
}

// The office cancels an invite link it no longer wants (or clears an expired one): the link stops working at once.
export async function cancelInvite(_p: OfficeState, f: FormData): Promise<OfficeState> {
  const sb = await need();
  if (!(await getMe())?.companies.some((c) => c.role !== 'technician')) return { error: OUT };
  const { data, error } = await sb.from('company_invites').delete().eq('code', s(f, 'code')).is('used_by', null).select('code');
  if (error) return no(error, 'Could not cancel the link. Reload the page and try again.');
  // Nothing was deleted: someone joined with the link meanwhile, or it is gone already (a second tap), which is what was asked.
  const still = data?.length ? null : await sb.from('company_invites').select('code').eq('code', s(f, 'code'));
  if (still?.error) return { error: LOST_PRESS };
  if (still?.data?.length) return { error: 'Somebody joined with this link meanwhile. Reload the page.' };
  revalidatePath('/business'); revalidatePath('/business/team');
  return { ok: 'ok' };
}

// The office's phone for its own technicians ("Call the office" on their Today screen). Only the team reads it.
export async function saveOfficePhone(_p: { error?: string; ok?: string } | undefined, f: FormData): Promise<{ error?: string; ok?: string }> {
  const sb = await need();
  const phone = s(f, 'phone').replace(/\s+/g, ' ').trim().slice(0, 30);
  const company = s(f, 'company');
  if (!(await inOffice(company))) return { error: OUT };
  if (phone && (!/^[0-9+().\- ]{10,30}$/.test(phone) || phone.replace(/\D/g, '').length < 10)) return { error: 'Enter a phone number with area code.' }; // (a technician taps it: without its area code the call goes nowhere)
  const { error } = phone
    ? await sb.from('company_private').upsert({ company_id: company, office_phone: phone, updated_at: new Date().toISOString() })
    : await sb.from('company_private').delete().eq('company_id', company);
  if (error) return no(error, 'Could not save. Please try again.', true);
  revalidatePath('/business'); revalidatePath('/business/team'); revalidatePath('/account');
  redirect('/business/team?saved=phone#office-phone'); // (the form folds into a line, or unfolds: what was done is said above it, CardSaid)
}
