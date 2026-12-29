// One clear phrase for every order state, from the point of view of the person looking at it.
import { jobHours, visitDays, type VisitLength } from './visit-length';
import { pacificDayPlus, pacificToday } from './time';
/** 'pro': the one on the visit; 'office': the owner or a manager of its company. */
export type OrderRole = 'client' | 'pro' | 'office';
/** How a cancelled order ended, when it was not simply cancelled: nobody confirmed it in time, a "no" to the request, a visit
 *  that did not take place (0102), a job that was started and not done (0109), or NovaFides stopped the page of the pro or the company (0103). */
export type OrderEnd = 'expired' | 'declined' | 'missed' | 'undone' | 'stopped' | null;
type VisitTime = VisitLength & { starts_at?: string | null; hours: number | null | undefined };
export type OrderLike = VisitTime & { status: string; client_confirmed_at?: string | null; /** as public_name says it: 'Former client' once the account is closed */ client_name?: string | null; /** null: no quote was accepted (undefined: the page did not ask) */ quote_id?: string | null;
  end?: OrderEnd; swap_proposed_pro?: string | null };

/** The client of this order has closed the account (delete_my_account): nobody reads it on their side any more. */
export const clientGone = (b: { client_name?: string | null }): boolean => b.client_name === 'Former client';

/** The day of a visit is over in the Bay Area (and `days` more days after it): the database counts the same (0102). */
export function dayPassed(startsAt: string | null | undefined, days = 0, now = Date.now()): boolean {
  if (!startsAt) return false;
  return pacificDayPlus(days, new Date(startsAt)) < pacificToday(new Date(now));
}
/** The last day of a visit is over (and `days` more days after it): a job of several days ends with its last one (0109). */
export const visitPassed = (b: VisitTime, days = 0, now = Date.now()): boolean => dayPassed(b.starts_at, visitDays(jobHours(b)) - 1 + days, now);
/** A confirmed visit whose day has passed and that nobody closed: the work is done, or it did not take place. */
export const visitUnclosed = (b: VisitTime & { status: string }, now = Date.now()): boolean =>
  ['confirmed', 'on_the_way'].includes(b.status) && visitPassed(b, 0, now);

type Ev = { type: string; payload?: { status?: string; declined?: boolean; missed?: boolean; undone?: boolean; stopped?: boolean; kept?: boolean; nobody?: boolean } | null; actor_id?: string | null; created_at?: string };
/** The step that closed a cancelled order, from its record: who and when (null: it closed by itself). */
export const cancelStep = <E extends Ev>(events: E[]): E | null => events.filter((e) => e.type === 'status' && e.payload?.status === 'cancelled').pop() ?? null;
export function orderEnd(status: string, events: Ev[]): OrderEnd {
  if (status !== 'cancelled') return null;
  const c = cancelStep(events);
  if (!c) return events.some((e) => e.type === 'expired' && !e.payload?.kept && !e.payload?.nobody) ? 'expired' : null;
  return c.payload?.stopped ? 'stopped' : c.payload?.undone ? 'undone' : c.payload?.missed ? 'missed' : c.payload?.declined ? 'declined' : null;
}

/** A job that its pro or office closed as not done, or as a visit that did not take place, or cancelled after the hour it was to begin: until when
 *  its client can say that it was done after all (confirm_done, 0109: 30 days). null: it ended another way, or that time is over. `off`: the step
 *  that closed it (cancelStep). */
export function doneUntil(b: { client_id: string; pro_id?: string | null; starts_at?: string | null }, end: OrderEnd, off: { actor_id?: string | null; created_at?: string } | null, now = Date.now()): string | null {
  if (!b.pro_id || !off?.actor_id || !off.created_at || off.actor_id === b.client_id) return null;
  const at = new Date(off.created_at).getTime(), until = at + 30 * 864e5;
  const theirs = end === 'undone' || end === 'missed' || (end === null && Boolean(b.starts_at) && at >= new Date(b.starts_at as string).getTime());
  return theirs && until > now ? new Date(until).toISOString() : null;
}
/** A job that is over opens a new chat for its pro or office for 30 days (job_lately, 0109): `closedAt`: when it was done or closed. */
export const lately = (closedAt: string | null | undefined, now = Date.now()): boolean => Boolean(closedAt) && now - new Date(closedAt as string).getTime() < 30 * 864e5;
/** The steps of a visit that its pro (or the office) presses, in their order. */
export const PRESSED: readonly string[] = ['on_the_way', 'in_progress', 'done'];
/** A step that did not reach the site as its page was closed still goes out for 10 minutes (lib/pressed.ts); later "arriving in 30 min" or
 *  "the work has started" would not be true any more, and whoever pressed it is told. */
export const STEP_KEPT_MS = 10 * 60e3;

/** A technician change waits for the client until the visit starts or the request closes (answer_swap). */
export const swapWaiting = (b: OrderLike, now = Date.now()): boolean => Boolean(b.swap_proposed_pro)
  && ['assigning', 'needs_time', 'requested', 'confirmed'].includes(b.status) && !requestClosing(b, now);

/** The client may give the outcome a full Pacific day after the last day of the job, even if the pro already started work.
 *  A started job never offers "The visit did not take place" (visitUnclosed). */
export const clientResultDue = (b: OrderLike, now = Date.now()): boolean =>
  ['confirmed', 'on_the_way', 'in_progress'].includes(b.status) && visitPassed(b, 1, now);

/** One direct link for each open order that needs the client. A pending quote can still be read while the client waits
 *  for the pro to report how the visit went. Each decision is made on the order itself. */
export function clientOrderStep(b: OrderLike & { id: string }, quoted: boolean, now = Date.now()): { href: string; label: string } | null {
  const href = `/orders/${b.id}`;
  if (swapWaiting(b, now)) return { href: href + '#technician-change', label: 'Review technician change' };
  if (b.status === 'needs_time') return { href, label: 'Pick a time' };
  if (clientResultDue(b, now)) return { href: href + '#how', label: 'Say how it went' };
  if (quoted && !['cancelled', 'done'].includes(b.status)) return { href: href + '#quote', label: 'See the quote' };
  if (b.status === 'done' && !b.client_confirmed_at) return { href: href + '#rate', label: '✓ Confirm the job' };
  return null;
}

export function orderPhrase(b: OrderLike, role: OrderRole, now = Date.now()): { text: string; tone: 'wait' | 'act' | 'ok' | 'off' } {
  if (role === 'client' && swapWaiting(b, now)) return { text: 'The office proposed another technician', tone: 'act' };
  if (role === 'client' && b.status === 'in_progress' && clientResultDue(b, now)) return { text: 'Is the work finished?', tone: 'act' };
  // the pro is asked first; from the second day after it the client can close the visit too
  if (visitUnclosed(b, now)) return role === 'client' ? { text: 'The day of the visit has passed', tone: clientResultDue(b, now) ? 'act' : 'wait' } : { text: 'The day has passed: say how it went', tone: 'act' };
  switch (b.status) {
    case 'assigning': return role === 'office' ? { text: 'Choose a technician', tone: 'act' } : { text: 'The office is choosing your technician', tone: 'wait' };
    case 'needs_time': return role === 'client' ? { text: b.quote_id === null ? 'Pick a time' : 'Price agreed: pick a time', tone: 'act' } : { text: b.quote_id === null ? 'Waiting for the client to pick a time' : 'Price agreed: waiting for the client to pick a time', tone: 'wait' };
    // less than an hour is left: it can no longer be confirmed, and it closes by itself
    case 'requested': return requestClosing(b, now) ? { text: 'Not confirmed in time', tone: 'wait' } : role === 'client' ? { text: 'Waiting for the pro to confirm the visit', tone: 'wait' } : { text: 'Confirm the visit', tone: 'act' };
    case 'confirmed': return { text: 'Visit scheduled', tone: 'ok' };
    case 'on_the_way': return { text: role === 'client' ? 'The pro is on the way' : role === 'office' ? 'The technician is on the way' : 'You are on the way', tone: 'ok' };
    case 'in_progress': return { text: 'Work in progress', tone: 'ok' };
    case 'done': return b.client_confirmed_at ? { text: 'Job complete', tone: 'ok' }
      : role === 'client' ? { text: 'The pro reported the job done: please confirm', tone: 'act' }
      : clientGone(b) ? { text: 'Job done: the client closed the account', tone: 'ok' } : { text: 'Waiting for the client to confirm', tone: 'wait' };
    case 'cancelled': return { text: b.end === 'expired' ? 'Not confirmed in time' : b.end === 'declined' ? 'Request declined' : b.end === 'missed' ? 'The visit did not take place' : b.end === 'undone' ? 'The work was not done' : b.end === 'stopped' ? 'Closed by NovaFides' : 'Cancelled', tone: 'off' };
    default: return { text: b.status, tone: 'wait' };
  }
}

/** What a person reads when the database refuses a quote, a time or a report (never the database's own words). */
const SAY: [RegExp, string][] = [
  [/not picked a time/, 'The client has not picked a time yet.'],
  [/no longer open/, 'This quote is no longer open.'],
  [/expired/, 'This quote has expired. Ask the pro for a new one.'],
  [/bookings_no_double|bookings_no_overlap|time was just taken/, 'That time was just taken. Please pick another.'],
  [/pick a time in the future/, 'That time is too soon or has passed. Please pick another time.'],
  [/pick a time from the calendar/, 'Please pick one of the times shown in the calendar.'],
  [/too late for this job/, 'The whole job does not fit before the end of that day. Please pick an earlier time or another day.'],
  [/cannot be moved/, 'This visit cannot be moved now. Write to the pro in the chat.'],
  [/pro not accepting/, 'This pro is not taking new jobs right now.'],
  [/address/, 'Please enter the job address.'],
  [/problem limit/, 'You reached the limit for 24 hours. Try again later.'],
  [/license needed/, 'This pro has no valid CSLB license for this job now ($1,000 or more, or a permit), so the quote cannot be accepted. Write to the pro, or choose a licensed pro.'],
  [/license lapsed/, 'This quote was sent under a CSLB license that is not valid now, so it cannot be accepted. Ask the pro for a new quote.'],
];
const SORRY = 'Something went wrong. Please try again.';
/** "Ask for a new quote" pressed again while the pro has not answered: the same words are not sent twice (M20). */
export const ASKED_ALREADY = 'You have already asked for a new quote. The pro has not answered yet.';
export const orderSay = (m: string): string => SAY.find(([re]) => re.test(m))?.[1] ?? SORRY;

/** The visit was given to somebody else meanwhile (or was never theirs). */
export const NOT_YOURS = 'This visit is no longer yours. Reload the page to see it as it is now.';
/** A write about a visit that the database refused because the visit is not this person's (any more): they left the company, or another technician has it. Else null. */
export const notYours = (e: { code?: string; message: string }): string | null => (e.code === '42501' || /not allowed|not your job/i.test(e.message) ? NOT_YOURS : null);
/** Why a job did not move to its next step: the database refused it (shown next to the button). */
export function jobStepError(m: string): string {
  // a started job is closed as not done only while no bill stands on it (0109)
  if (/job billed/i.test(m)) return 'A bill for this job is open. Cancel the bill first, or, when the client pays only for the visit, close the job with “Job done”.';
  if (/job paid/i.test(m)) return 'The client has paid a bill for this job: close it with “Job done”.';
  if (/license needed: a helper comes/i.test(m)) return 'The job did not move: a helper comes with you, and without a confirmed contractor license nobody may work for you. Call the helper off, or wait until NovaFides has confirmed your license.';
  if (/license needed/i.test(m)) return 'The job did not move: it needs a valid CSLB license ($1,000 or more, or a permit), and there is none for it now. Write to the client, or cancel the job.';
  if (/job is closed/i.test(m)) return 'This job is already closed.';
  if (/not picked a time/i.test(m)) return 'The client has not picked a time yet.';
  if (/assign a technician/i.test(m)) return 'Assign a technician to this job first.';
  if (/another time stands there/i.test(m)) return 'This visit has another time now, so this was not sent. Reload the page to see it.';
  if (/time changed: reload/i.test(m)) return 'This page is out of date. Reload it, check the visit time and confirm again.';
  if (/time changed/i.test(m)) return 'The client moved this visit to another time. Check the new time above and confirm again.';
  if (/too late to confirm/i.test(m)) return 'Less than an hour is left before the visit, so it can no longer be confirmed. The client gets a notification and can pick another time.';
  if (/technician unavailable/i.test(m)) return 'The visit cannot be confirmed: NovaFides has closed this profile, so it takes no new visits. A company office can propose another technician to the client.';
  if (/step changed/i.test(m)) return 'This job has changed since the page was opened. Reload the page to see where it stands now.';
  if (/time has passed/i.test(m)) return 'The visit time has already passed, so it cannot be confirmed. The client can pick a new time.';
  if (/too late to cancel/i.test(m)) return 'The work has started, so it can no longer be cancelled here. Write in the chat, or report a problem below.';
  if (/office cancels/i.test(m)) return 'This visit is your company’s: its office cancels it. Tap “I can’t make it” to tell the office, and it decides.';
  if (/too early/i.test(m)) return '“On my way” and “Start work” open on the day of the visit. To go earlier, agree on a new time first.';
  if (/technician changed/i.test(m)) return 'This visit was given to another technician meanwhile. Reload the page to see it as it is now.';
  // the technician's chat with the client of a company visit (0103)
  if (/company job/i.test(m)) return 'The chat with the client opens here once the visit is confirmed. Until then the client writes to the office.';
  if (/account closed/i.test(m)) return 'This client closed the account, so nobody would read it.';
  if (/not allowed|not your job/i.test(m)) return NOT_YOURS;
  return 'Something went wrong. Please try again.';
}

/** Why the length of a visit was not saved (0104). The next visit's start comes as the database writes it (pacific_stamp). */
export function lengthError(m: string, office = false): { text: string; at?: string } {
  const next = m.match(/next visit starts at (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/);
  if (next) return { text: office ? 'Not saved: the next visit of this technician starts at {time}. Pick a shorter time, or move one of the two visits.' : 'Not saved: your next visit starts at {time}. Pick a shorter time, or move one of the two visits.', at: next[1] };
  const other = m.match(/other work starts at (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/); // a promise to a colleague (0109)
  if (other) return { text: office ? 'Not saved: this technician promised to help a colleague from {time}. Pick a shorter time, or ask them first.' : 'Not saved: you promised to help a colleague from {time}. Pick a shorter time, or write to your colleague first.', at: other[1] };
  if (/pick how long/i.test(m)) return { text: 'Choose how long the visit takes.' };
  if (/not allowed/i.test(m)) return { text: 'This visit is no longer yours to change. Reload the page to see it as it is now.' };
  return { text: jobStepError(m) };
}

/** Why "I can't make it" or "I want another technician" did not reach the office (0088), in words. */
export function officeAskError(m: string): string {
  if (/no technician yet/i.test(m)) return 'The office has not assigned a technician yet.';
  if (/(step|time) changed/i.test(m)) return 'This visit has changed since the page was opened. Reload the page to see where it stands now.';
  if (/technician changed/i.test(m)) return 'The office has already given this visit to another technician. Reload the page to see who comes now.';
  if (/not allowed/i.test(m)) return 'This visit is no longer yours to ask about. Reload the page to see it as it is now.';
  return 'Something went wrong. Please try again.';
}

/** "On my way" and "Start work" open on the visit's own day (Bay Area time) or 3 hours before it (0088). */
export function tooEarly(startsAt: string | null | undefined, now = Date.now()): boolean {
  if (!startsAt) return false;
  const t = new Date(startsAt).getTime();
  if (t <= now + 3 * 36e5) return false;
  const day = (x: number) => new Date(x).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  return day(t) > day(now);
}

/** Why "Running late" did not go out (database job_running_late, 0084), in words for the pro. */
export function lateError(m: string): string {
  if (/too many late/i.test(m)) return 'Five late notes went out for this visit. Write to the client in the chat instead.';
  if (/too soon/i.test(m)) return 'A late note went out less than 10 minutes ago. Wait a little, or write in the chat.';
  if (/bad arrival/i.test(m)) return 'Pick how many minutes late, then send again.';
  if (/arrival changed/i.test(m)) return 'This job has changed since the page was opened. Reload the page to see where it stands now.';
  return jobStepError(m);
}

/** A request nobody confirmed an hour before its time is closing (the database cancels it): no answer to a proposal. */
export function requestClosing(b: { status: string; starts_at?: string | null }, now = Date.now()): boolean {
  return b.status === 'requested' && Boolean(b.starts_at) && new Date(b.starts_at as string).getTime() <= now + 36e5;
}
/** Why the client's answer to another technician did not go through (answer_swap). */
export function swapError(m: string): string {
  return /license needed/i.test(m) ? 'The technician was not changed: this job needs a CSLB license ($1,000 or more, or a permit), and the proposed technician cannot take licensed work now. Your pro stays the same.'
    : /bookings_no_overlap|bookings_no_double|technician busy/.test(m) ? 'The technician was not changed: the proposed technician is busy at that time. Your pro stays the same, and the office can propose someone else.'
    : /visit is under way/.test(m) ? 'The technician was not changed: the visit is already under way. Your pro stays the same.'
    : /proposal changed/.test(m) ? 'Nothing was changed: the office proposed another technician meanwhile. Look at the new proposal, then answer again.'
    // (another page of the client, or an earlier press, has answered already, 0109)
    : /you kept your pro/.test(m) ? 'Nothing was changed: you have kept your pro already. The office can propose someone else.'
    : /you said yes already/.test(m) ? 'Nothing was changed: you have agreed to the new technician already.'
    : /no proposal/.test(m) ? 'The technician was not changed: the office has taken this proposal back. Your pro stays the same.'
    : /technician unavailable/.test(m) ? 'The technician was not changed: the proposed technician cannot take jobs now. Your pro stays the same, and the office can propose someone else.'
    : 'The technician was not changed: the request is no longer open. Your pro stays the same.';
}
export const STEPS = ['Price agreed', 'Time picked', 'Visit confirmed', 'Work done', 'Client confirmed'] as const;
/** A request sent from the booking form has no agreed price yet: the pro's quote comes at or before the visit. */
export const REQUEST_STEPS = ['Request sent', 'Visit confirmed', 'Work done', 'Client confirmed'] as const;
/** How many of STEPS are complete. */
export function stepIndex(b: OrderLike & { quote_id?: string | null }): number {
  const order = ['needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress', 'done'];
  const i = order.indexOf(b.status);
  if (b.status === 'done') return b.client_confirmed_at ? 5 : 4;
  if (i < 0) return 0;
  return [1, 2, 3, 3, 3][i] ?? 0;
}
/** The price was agreed on after the visit was confirmed (at the door): the steps stand as they happened. */
export const DOOR_STEPS = ['Request sent', 'Visit confirmed', 'Price agreed', 'Work done', 'Client confirmed'] as const;
/** The steps this order really goes through and how many are complete: "Price agreed" only after a quote was accepted, and no "Client
 *  confirmed" to wait for when the client has closed the account. */
export function orderSteps(b: OrderLike & { quote_id?: string | null }, priced: boolean, atDoor = false): { steps: readonly string[]; at: number } {
  const all = everyStep(b, priced, atDoor); return b.status === 'done' && !b.client_confirmed_at && clientGone(b) ? { ...all, steps: all.steps.slice(0, -1) } : all;
}
function everyStep(b: OrderLike & { quote_id?: string | null }, priced: boolean, atDoor: boolean): { steps: readonly string[]; at: number } {
  if (priced && atDoor && ['confirmed', 'on_the_way', 'in_progress', 'done'].includes(b.status)) return { steps: DOOR_STEPS, at: b.status !== 'done' ? 3 : b.client_confirmed_at ? 5 : 4 };
  if (priced || b.quote_id) return { steps: STEPS, at: stepIndex(b) };
  const at = b.status === 'done' ? (b.client_confirmed_at ? 4 : 3) : ['confirmed', 'on_the_way', 'in_progress'].includes(b.status) ? 2 : 1;
  return { steps: REQUEST_STEPS, at };
}

/** A client may have joined the company since ordering the work. The order remains visible, but they cannot
 *  rate their own team or ask it for another visit. */
export const worksAtCompany = (me: { companies: { id: string }[]; pro?: { company_id: string | null } | null }, id?: string | null): boolean =>
  Boolean(id) && (me.companies.some((c) => c.id === id) || me.pro?.company_id === id);

/** Help tied to a visit is limited to its starting day by invite_to_job (0111). Later days of a multi-day order
 *  still show the existing invitations, but opening a new one would lead to "The day of this visit has passed". */
export const inviteDayOpen = (startsAt: string | null | undefined, now = Date.now()): boolean =>
  Boolean(startsAt) && !dayPassed(startsAt, 0, now);

/** "Book again": the booking form for the same job with the same pro, or with the same company office for a company job
 *  (the office picks the technician again; a technician cannot be booked around the office). `from` lets the form fill in
 *  that job's address (only for its own client); nothing is sent until the client presses Send. Null when neither can be
 *  linked (a pro or company the client cannot see any more). */
export function bookAgainHref(b: { id?: string; service_id?: string | null; own_job?: string | null; company_id?: string | null; pro?: { slug?: string | null } | null; company?: { slug?: string | null } | null }): string | null {
  const rest: Record<string, string> = { ...(b.service_id ? { svc: b.service_id } : b.own_job && !b.company_id ? { own: b.own_job } : {}), ...(b.id ? { from: b.id } : {}) };
  if (b.company_id) return b.company?.slug ? `/book?${new URLSearchParams({ company: b.company.slug, ...rest })}` : null;
  return b.pro?.slug ? `/book?${new URLSearchParams({ pro: b.pro.slug, ...rest })}` : null;
}

export type QuoteLine = { kind: 'labor' | 'material' | 'trip' | 'urgent' | 'discount' | 'other'; label: string; amount: number };
export const LINE_KINDS: Record<QuoteLine['kind'], string> = { labor: 'Labor', material: 'Materials', trip: 'Trip / call-out', urgent: 'Urgency', discount: 'Discount', other: 'Other' };
export const PROBLEM_KINDS = { no_show: 'Pro did not come', quality: 'Quality of the work', price: 'Price is different from the quote', damage: 'Something was damaged',
  no_access: 'Nobody was there, or no access', unpaid: 'Not paid', behavior: 'Behavior', other: 'Something else' } as const;
export type ProblemKind = keyof typeof PROBLEM_KINDS;
/** What each side can report: a pro does not report that "the pro did not come" (0102). */
export const problemKinds = (role: OrderRole): ProblemKind[] => (role === 'client' ? ['no_show', 'quality', 'price', 'damage', 'behavior', 'other'] : ['no_access', 'unpaid', 'behavior', 'other']);
/** How long the other side has to answer a report (/rules), in hours. */
export const ANSWER_HOURS = 48;
/** An answer to a report over one that somebody of the same side has sent since the typing began. */
export const OTHER_ANSWER = 'Another answer was sent meanwhile: it stands above. Read it, then send yours if it is still needed.';
/** The team has answered it already, in another window or by somebody else. */
export const ANSWERED_SINCE = 'The other side has answered since you opened this page, and its answer stands above now. Read it, then press the button again: your words are still here.';
export const REPORT_ANSWERED = 'This report has already been answered. Reload the page to see the answer.';

/** Why the question about photos of the client's home, or its answer, was refused (0103), in words. */
export function photoError(m: string): string {
  if (/after the work/i.test(m)) return 'You can ask once the work has started.';
  if (/account closed/i.test(m)) return 'This client closed the account, so nobody can agree. The photos stay private.';
  if (/none yet/i.test(m)) return 'Add the photos first, then ask.';
  if (/said no/i.test(m)) return 'The client asked to keep these photos private.';
  if (/asked already/i.test(m)) return 'You have already asked. The client has not answered yet.';
  if (/nothing new/i.test(m)) return 'The client has already agreed to these photos.';
  if (/nobody asked/i.test(m)) return 'The pro does not ask about these photos any more.';
  if (/photos changed/i.test(m)) return 'The photos have changed since you opened the page. Look at them again, then answer.';
  return 'Could not save. Check the connection and try again.';
}

/** How many minutes until the pro arrives ("On my way") or how late they run ("Running late"): the choices offered. */
export const ETA_MINUTES = [15, 30, 45, 60] as const;
export const LATE_MINUTES = [10, 15, 30, 45, 60] as const;
