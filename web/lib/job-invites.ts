import 'server-only';
import { getMe } from './auth';
import { callName } from './display-name';
import { asFriend, FRIEND_COLS, type Friend } from './social';
import { openRefusal } from './open-text';
import type { T } from './i18n-base';
import { LICENSE_COLS, licenseOf } from './license-of';
import { read } from './read';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { slotLabel } from './time';
import { blockedSay } from './things';

/** "Invite a colleague to a job" (database: 0097). A pro with a contractor license asks another pro to help on a day, for
 *  so many hours and a pay in their own words; the colleague answers "Yes" or "Can't make it". */
export type InviteStatus = 'asked' | 'yes' | 'no' | 'withdrawn' | 'cancelled';
export type JobInvite = { id: string; fromId: string; toId: string; startsAt: string; hours: number; city: string; task: string; pay: string; bookingId: string | null;
  status: InviteStatus; moved: boolean; /** they had said yes, and the visit moved since: a promised job is always told about (0103) */ wasYes: boolean; answerNote: string; answeredAt: string | null; closedAt: string | null; /** null: nobody of the two (the visit was cancelled, moved to another pro or is over) */ closedBy: string | null; closeNote: string; createdAt: string; /** when the colleague was last asked: with the invite, or when the visit moved (0111) */ askedAt: string;
  /** closed by the site: the inviter has no confirmed license any more, NovaFides stopped their page or that of their company, or the visit was done before this time (0111, 0112) */ closedWhy: 'license' | 'stopped' | 'company' | 'done' | null;
  /** the visit ended while the helper was there: the time after it is free again in both calendars (0111) */ overAt: string | null };
/** The other one of the two, as a list line shows them. */
export type InviteWith = JobInvite & { mine: boolean; name: string; slug: string | null };

const COLS = 'id, from_id, to_id, starts_at, hours, city, task, pay, booking_id, status, moved, was_yes, answer_note, answered_at, closed_at, closed_by, close_note, created_at, asked_at, closed_why, over_at';
/* eslint-disable @typescript-eslint/no-explicit-any */
const map = (r: any): JobInvite => ({ id: r.id, fromId: r.from_id, toId: r.to_id, startsAt: r.starts_at, hours: Number(r.hours), city: r.city, task: r.task, pay: r.pay, bookingId: r.booking_id ?? null,
  status: r.status, moved: Boolean(r.moved), wasYes: Boolean(r.was_yes), answerNote: r.answer_note ?? '', answeredAt: r.answered_at ?? null, closedAt: r.closed_at ?? null, closedBy: r.closed_by ?? null, closeNote: r.close_note ?? '', createdAt: r.created_at, askedAt: r.asked_at ?? r.created_at, closedWhy: r.closed_why ?? null, overAt: r.over_at ?? null });
const WITH = `${COLS}, from:pros!job_invites_from_id_fkey(display_name, slug), to:pros!job_invites_to_id_fkey(display_name, slug)`;
const withName = (me: string) => (r: any): InviteWith => { const mine = r.from_id === me; const p = mine ? r.to : r.from; return { ...map(r), mine, name: p?.display_name ?? '', slug: p?.slug ?? null }; };

/** When the job ends. */
export const inviteEnd = (v: Pick<JobInvite, 'startsAt' | 'hours'>) => new Date(new Date(v.startsAt).getTime() + v.hours * 36e5);
/** Still ahead or going on, and nobody said no: waits for an answer, or agreed. */
export const inviteOpen = (v: JobInvite, now = Date.now()) => (v.status === 'asked' && new Date(v.startsAt).getTime() > now) || (v.status === 'yes' && !v.overAt && inviteEnd(v).getTime() > now);

/** My invites, both ways: the open ones by day, and the latest of the closed ones. */
export async function myInvites(o: { past?: number } = {}): Promise<{ open: InviteWith[]; past: InviteWith[] }> {
  const me = isLive() ? await getMe() : null; if (!me?.pro) return { open: [], past: [] };
  const sb = await supabaseServer(); const now = Date.now();
  const [a, z] = await Promise.all([
    sb.from('job_invites').select(WITH).in('status', ['asked', 'yes']).gt('starts_at', new Date(now - 12 * 36e5).toISOString()).order('starts_at').limit(200),
    o.past ? sb.from('job_invites').select(WITH).order('created_at', { ascending: false }).limit(200) : null,
  ]);
  const open = ((read(a) ?? []) as any[]).map(withName(me.id)).filter((v) => inviteOpen(v, now));
  const ids = new Set(open.map((v) => v.id));
  return { open, past: (((z ? read(z) : null) ?? []) as any[]).map(withName(me.id)).filter((v) => !ids.has(v.id) && !inviteOpen(v, now)).slice(0, o.past ?? 0) };
}
export async function inviteById(id: string): Promise<JobInvite | null> {
  if (!isLive() || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const data = read(await (await supabaseServer()).from('job_invites').select(COLS).eq('id', id).maybeSingle());
  return data ? map(data) : null;
}
/** The open invites between me and this pro (their shared chat). */
export async function invitesWith(proId: string): Promise<InviteWith[]> { return (await myInvites()).open.filter((v) => v.fromId === proId || v.toId === proId); }
/** The help asked for one of my visits, the newest first (only the pro of the visit reads it). */
export async function invitesOfVisit(bookingId: string): Promise<InviteWith[]> {
  const me = isLive() ? await getMe() : null; if (!me?.pro) return [];
  const data = read(await (await supabaseServer()).from('job_invites').select(WITH).eq('booking_id', bookingId).eq('from_id', me.id).order('created_at', { ascending: false }).limit(20));
  return ((data ?? []) as any[]).map(withName(me.id));
}
/** Who comes to a visit together with its pro: the helpers who said yes (the visit's client and its pro may ask, 0097). */
export async function visitHelpers(bookingId: string): Promise<{ f: Friend; startsAt: string }[]> {
  if (!isLive()) return [];
  const sb = await supabaseServer(); const data = read(await sb.rpc('visit_helpers', { visit: bookingId }));
  const rows = (data ?? []) as { pro_id: string; starts_at: string }[]; if (!rows.length) return [];
  const pros = read<any[] | null>(await sb.from('pros').select(FRIEND_COLS).in('id', rows.map((r) => r.pro_id)));
  return rows.flatMap((r) => { const p = ((pros ?? []) as any[]).find((x) => x.id === r.pro_id); return p ? [{ f: asFriend(p, 'friend'), startsAt: r.starts_at }] : []; });
}
/** The address and the phone for the day: the inviter always, the helper after a "Yes" and until 3 days after the job. */
export async function invitePlace(id: string): Promise<{ address: string; phone: string } | null> {
  const data = read(await (await supabaseServer()).rpc('invite_place', { i: id }));
  const r = (data as any[] | null)?.[0]; return r ? { address: r.address ?? '', phone: r.phone ?? '' } : null;
}
export type MayInvite = 'yes' | 'office' | 'license' | 'pending';
/** May I bring a helper, and if not, why: a license is needed (7048), or my company's office decides. */
export async function mayInvite(uid: string): Promise<MayInvite> {
  const sb = await supabaseServer();
  const [ok, lic] = (await Promise.all([sb.rpc('may_hire', { p: uid }), sb.rpc('pro_license_no', { p: uid })])).map((r) => read(r));
  if (ok || lic) return ok ? 'yes' : 'office';
  // a license number NovaFides is still checking is not "no license": the page says so
  return licenseOf(read(await sb.from('pros').select(LICENSE_COLS).eq('id', uid).maybeSingle())).state === 'pending' ? 'pending' : 'license';
}

/** What an invite is at now, in two words, for the one who reads it. */
export function inviteState(v: JobInvite, mine: boolean, name: string, tr: T, now = Date.now()): { text: string; tone: 'ok' | 'p' | 'n' | 'e' } {
  const first = name ? callName(name) : tr('A colleague'); // (a stopped profile has no name to show)
  const past = v.status === 'asked' ? new Date(v.startsAt).getTime() <= now : inviteEnd(v).getTime() <= now;
  if (v.status === 'asked') return past ? { text: tr(mine ? 'No answer in time' : 'You did not answer in time'), tone: 'n' } : mine ? { text: tr('No answer yet'), tone: 'p' } : { text: tr('Needs your answer'), tone: 'p' };
  if (v.status === 'yes' && v.overAt) return { text: tr('The work is done'), tone: 'n' };
  if (v.status === 'yes') return past ? { text: tr('The day has passed'), tone: 'n' } : { text: mine ? tr('{name} is coming', { name: first }) : tr('You said yes'), tone: 'ok' };
  if (v.status === 'no') return { text: mine ? tr('{name} can’t make it', { name: first }) : tr('You said you can’t make it'), tone: mine ? 'e' : 'n' };
  const promised = v.wasYes || v.status === 'cancelled'; // they had said yes: whoever was to come reads it in red
  if (!v.closedBy) return { text: tr('Closed: nobody needs to come'), tone: !mine && promised ? 'e' : 'n' };
  if (v.closedBy === v.toId) return { text: mine ? tr('{name} can’t come after all', { name: first }) : tr('You said you can’t come after all'), tone: mine ? 'e' : 'n' };
  if (v.status === 'withdrawn' && (mine || !promised)) return { text: tr('Taken back'), tone: 'n' };
  return { text: tr(mine ? 'You called it off' : 'Called off'), tone: mine ? 'n' : 'e' };
}
/** "Tue 12/30 · 8:00 AM–12:00 PM" */
export function inviteWhen(v: Pick<JobInvite, 'startsAt' | 'hours'>, tr: T): string {
  const [day, from] = slotLabel(v.startsAt, tr); return `${day} · ${from}–${slotLabel(inviteEnd(v).toISOString(), tr)[1]}`;
}

/** What the database refused, in a plain sentence with what to do. */
const SAY: [RegExp, string][] = [
  [/invite: only checked pros/, 'Job invites open once your profile is checked.'],
  [/invite: pick a checked pro/, 'Pick who you invite.'],
  [/invite: not taking invites/, 'This pro does not take messages or invites from other pros right now.'],
  [/invite: their license is being checked/, 'NovaFides is still checking the contractor license of the pro who invites you, and until it is confirmed nobody may work for them. Say “Yes” after the check, or write to them.'],
  [/invite: license/, 'For contractor work: without a contractor license you may do small jobs only, and with no hired helper. Pass the job to a colleague instead.'],
  [/invite: ask the office/, 'Your company’s office decides who comes to its jobs. Write to the office.'],
  [/invite: fill in/, 'Write what to do and the pay, a few words each.'],
  [/invite: pick a time ahead/, 'This time has passed. Pick a later one.'],
  [/invite: too far ahead/, 'Pick a day within the next 6 months.'],
  [/invite: pick a time/, 'Pick the day, the time and how long it takes.'],
  [/invite: phone/, 'Write the phone with its area code, or leave it empty.'],
  [/invite: the day of the visit/, 'Help for a visit is for the day of that visit. For another day press “It is another job”.'],
  [/invite: no longer open/, 'This job is no longer open. Write to the colleague who invited you.'],
  [/invite: not for this visit/, 'This colleague cannot be invited to this visit. Pick somebody else.'],
  [/invite: pick a confirmed visit/, 'You can invite a colleague only to a visit of yours that is confirmed and still open.'],
  [/invite: address/, 'Write the address with the city, e.g. 12 Oak St, San Mateo.'],
  [/invite: already asked/, 'You already invited this pro for these hours. The invite is in “My pro friends”.'],
  [/invite limit: 5 per pro/, 'That is 5 invites to this pro in 24 hours, the most there can be.'],
  [/invite limit/, 'That is 15 invites in 24 hours, the most there can be. You can go on later.'],
  [/invite: already answered/, 'You already answered this invite.'],
  [/invite: already closed/, 'This invite is closed already.'],
  [/invite: changed/, 'The time of this job changed a moment ago. Look at the new time and answer again.'],
  [/invite: too late/, 'This job is over, or its time has passed.'],
];
export const inviteRefusal = (msg: string | null | undefined): string =>
  SAY.find(([re]) => re.test(msg ?? ''))?.[1] ?? openRefusal(msg) ?? blockedSay(msg) ?? 'Could not save. Try again.';
