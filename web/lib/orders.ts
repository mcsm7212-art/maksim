// One clear phrase for every order state, from the point of view of the person looking at it.
export type OrderRole = 'client' | 'pro';
export type OrderLike = { status: string; client_confirmed_at?: string | null; /** null: no quote was accepted (undefined: the page did not ask) */ quote_id?: string | null };

export function orderPhrase(b: OrderLike, role: OrderRole): { text: string; tone: 'wait' | 'act' | 'ok' | 'off' } {
  switch (b.status) {
    case 'assigning': return { text: 'The office is choosing your technician', tone: 'wait' };
    case 'needs_time': return role === 'client' ? { text: b.quote_id === null ? 'Pick a time' : 'Price agreed: pick a time', tone: 'act' } : { text: b.quote_id === null ? 'Waiting for the client to pick a time' : 'Price agreed: waiting for the client to pick a time', tone: 'wait' };
    case 'requested': return role === 'client' ? { text: 'Waiting for the pro to confirm the visit', tone: 'wait' } : { text: 'Confirm the visit', tone: 'act' };
    case 'confirmed': return { text: 'Visit scheduled', tone: 'ok' };
    case 'on_the_way': return { text: 'The pro is on the way', tone: 'ok' };
    case 'in_progress': return { text: 'Work in progress', tone: 'ok' };
    case 'done': return b.client_confirmed_at ? { text: 'Job complete', tone: 'ok' }
      : role === 'client' ? { text: 'The pro reported the job done: please confirm', tone: 'act' } : { text: 'Waiting for the client to confirm', tone: 'wait' };
    case 'cancelled': return { text: 'Cancelled', tone: 'off' };
    default: return { text: b.status, tone: 'wait' };
  }
}

/** Why a job did not move to its next step: the database refused it (shown next to the button). */
export function jobStepError(m: string): string {
  if (/license needed/i.test(m)) return 'The job did not move: it needs a valid CSLB license ($1,000 or more, or a permit), and there is none for it now. Write to the client, or cancel the job.';
  if (/job is closed/i.test(m)) return 'This job is already closed.';
  if (/not picked a time/i.test(m)) return 'The client has not picked a time yet.';
  if (/assign a technician/i.test(m)) return 'Assign a technician to this job first.';
  if (/time changed: reload/i.test(m)) return 'This page is out of date. Reload it, check the visit time and confirm again.';
  if (/time changed/i.test(m)) return 'The client moved this visit to another time. Check the new time above and confirm again.';
  if (/too late to confirm/i.test(m)) return 'Less than an hour is left before the visit, so the request has closed and can no longer be confirmed. Write to the client in the chat to agree on a new time.';
  if (/technician unavailable/i.test(m)) return 'The visit cannot be confirmed: this profile is not approved now, so it takes no new visits. A company office can propose another technician to the client.';
  if (/step changed/i.test(m)) return 'This job has changed since the page was opened. Reload the page to see where it stands now.';
  if (/time has passed/i.test(m)) return 'The visit time has already passed, so it cannot be confirmed. Agree on a new time with the client in the chat.';
  if (/too late to cancel/i.test(m)) return 'The work has started, so it can no longer be cancelled here. Write in the chat, or report a problem below.';
  if (/office cancels/i.test(m)) return 'This visit is your company’s: its office cancels it. Tap “I can’t make it” to tell the office, and it decides.';
  if (/too early/i.test(m)) return '“On my way” and “Start work” open on the day of the visit. To go earlier, agree on a new time first.';
  if (/technician changed/i.test(m)) return 'This visit was given to another technician meanwhile. Reload the page to see it as it is now.';
  return 'Something went wrong. Please try again.';
}

/** Why "I can't make it" or "I want another technician" did not reach the office (0088), in words. */
export function officeAskError(m: string): string {
  if (/no technician yet/i.test(m)) return 'The office has not assigned a technician yet.';
  if (/step changed/i.test(m)) return 'This visit has changed since the page was opened. Reload the page to see where it stands now.';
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
  return jobStepError(m);
}

/** A request nobody confirmed an hour before its time is closing (the database cancels it): no answer to a proposal. */
export function requestClosing(b: { status: string; starts_at?: string | null }): boolean {
  return b.status === 'requested' && Boolean(b.starts_at) && new Date(b.starts_at as string).getTime() <= Date.now() + 36e5;
}
/** Why the client's answer to another technician did not go through (the code the answer sends back as ?swap=). */
export function swapNote(code: string): string {
  return code === 'license' ? 'The technician was not changed: this job needs a CSLB license ($1,000 or more, or a permit), and the proposed technician cannot take licensed work now. Your pro stays the same.'
    : code === 'busy' ? 'The technician was not changed: the proposed technician is busy at that time. Your pro stays the same, and the office can propose someone else.'
    : code === 'late' ? 'The technician was not changed: the visit is already under way. Your pro stays the same.'
    : code === 'changed' ? 'Nothing was changed: the office proposed another technician meanwhile. See the new proposal below.'
    : code === 'gone' ? 'The technician was not changed: the proposed technician cannot take jobs now. Your pro stays the same, and the office can propose someone else.'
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
/** The steps this order really goes through and how many are complete: "Price agreed" only after a quote was accepted. */
export function orderSteps(b: OrderLike & { quote_id?: string | null }, priced: boolean): { steps: readonly string[]; at: number } {
  if (priced || b.quote_id) return { steps: STEPS, at: stepIndex(b) };
  const at = b.status === 'done' ? (b.client_confirmed_at ? 4 : 3) : ['confirmed', 'on_the_way', 'in_progress'].includes(b.status) ? 2 : 1;
  return { steps: REQUEST_STEPS, at };
}

/** "Book again": the booking form for the same job with the same pro, or with the same company office for a company job
 *  (the office picks the technician again; a technician cannot be booked around the office). `from` lets the form fill in
 *  that job's address (only for its own client); nothing is sent until the client presses Send. Null when neither can be
 *  linked (a pro or company the client cannot see any more). */
export function bookAgainHref(b: { id?: string; service_id?: string | null; company_id?: string | null; pro?: { slug?: string | null } | null; company?: { slug?: string | null } | null }): string | null {
  const rest: Record<string, string> = { ...(b.service_id ? { svc: b.service_id } : {}), ...(b.id ? { from: b.id } : {}) };
  if (b.company_id) return b.company?.slug ? `/book?${new URLSearchParams({ company: b.company.slug, ...rest })}` : null;
  return b.pro?.slug ? `/book?${new URLSearchParams({ pro: b.pro.slug, ...rest })}` : null;
}

export type QuoteLine = { kind: 'labor' | 'material' | 'trip' | 'urgent' | 'discount' | 'other'; label: string; amount: number };
export const LINE_KINDS: Record<QuoteLine['kind'], string> = { labor: 'Labor', material: 'Materials', trip: 'Trip / call-out', urgent: 'Urgency', discount: 'Discount', other: 'Other' };
export const PROBLEM_KINDS = { no_show: 'Pro did not come', quality: 'Quality of the work', price: 'Price is different from the quote', damage: 'Something was damaged', behavior: 'Behavior', other: 'Something else' } as const;

/** How many minutes until the pro arrives ("On my way") or how late they run ("Running late"): the choices offered. */
export const ETA_MINUTES = [15, 30, 45, 60] as const;
export const LATE_MINUTES = [10, 15, 30, 45, 60] as const;
