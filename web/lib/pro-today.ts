import 'server-only';
import { cache } from 'react';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';
import { atPacific, pacificParts, pacificToday } from './time';
import { overdueDays } from './invoices';
import { lastAsked } from './asked-at';
import { proPrice, quoteWaits } from './order-price';
import { requestClosing, visitUnclosed } from './orders';
import { proOrders, reportsToAnswer } from './order-count';
import { dayOfVisit, visitDays } from './office-free';
import { extra, read } from './read';
import { jobHours, visitEndMs, type VisitLength } from './visit-length';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Waiting = { conversation_id: string; client_id: string; client_name: string | null; since: string; quiet: boolean };
export type TodayJob = VisitLength & { id: string; service_id: string | null; status: string; starts_at: string | null; hours: number | null; created_at: string; address: string | null;
  /** a job of several days that began before today and stands today too: which of its days this is */
  day?: { n: number; of: number };
  title: string | null; client: string | null; eta_at: string | null;
  /** nobody named a price for it yet (no quote accepted or waiting, no price of the pro's own): a quote is due before the work */
  unpriced: boolean;
  /** what the price of the job stands on, for the question before "Start work" (lib/order-price startAsk); `waits`: a quote is with the client */
  price_estimate: number | null; price_usual: boolean | null; price_whole: boolean | null; pro_id: string; price_by: string | null; quote_id: string | null; ref_photo_id: string | null; photo?: { price?: number | null } | null; own_job: string | null; waits: boolean; /** the extra for an urgent visit the client saw */ urgent_fee?: number | null;
  /** the chat of the accepted quote, and since when the client has it */
  chat: string | null; agreed_at: string | null;
  /** a request: when the pro was last asked for an answer (sent, moved by the client, or its time picked) */
  asked_at?: string; /** a request whose time is taken in the pro's own calendar */ busy?: boolean };
/** A visit kept on the pro's phone for Today with no signal (lib/today-offline.ts), with the client's notes. */
export type KeptJob = VisitLength & { id: string; service_id: string | null; status: string; starts_at: string | null; address: string | null; notes: string | null;
  title: string | null; client: string | null };

/** The pro's own words for a job: the title of the quote, else of the work photo, else the job of the pro's own list (as in
 *  lib/job-name.ts); null: a job of the site's list, named in the reader's language where it is shown. */
export const ownTitle = (b: any): string | null => b.quote?.title || b.photo?.title || b.own_job || null;

/** A request inside a chat that waits: "call me back" or "I need an estimate", as it is stored (lib/request-frame). */
export type ChatAsk = { body: string; call: boolean; at: string };
/** What the waiting chats ask for, chat by chat: the newest request the pro has not answered since (with a message or a quote). When
 *  the database does not say what was asked or what was answered, the chat stands as a chat, never as a call already made. */
async function chatAsks(uid: string, waiting: Waiting[]): Promise<Map<string, ChatAsk>> {
  const ids = waiting.slice(0, 100).map((w) => w.conversation_id); if (!ids.length) return new Map();
  const sb = await supabaseServer(); const CALL = '📞 Call-back request', EST = '📋 Estimate request';
  const asked = extra(await sb.from('messages').select('conversation_id, body, created_at').in('conversation_id', ids).neq('sender_id', uid)
    .or(`body.like."${CALL}%",body.like."${EST}%"`).order('created_at', { ascending: false }).limit(300));
  const with_ = [...new Set((asked ?? []).map((m) => m.conversation_id as string))]; if (!with_.length) return new Map();
  const [said, sent] = await Promise.all([
    sb.from('messages').select('conversation_id, created_at').in('conversation_id', with_).eq('sender_id', uid).not('auto', 'is', true).order('created_at', { ascending: false }).limit(1000).then(extra),
    sb.from('quotes').select('conversation_id, created_at').in('conversation_id', with_).order('created_at', { ascending: false }).limit(500).then(extra),
  ]);
  if (!said || !sent) return new Map();
  const last = new Map<string, number>(); for (const m of [...said, ...sent]) last.set(m.conversation_id, Math.max(last.get(m.conversation_id) ?? 0, new Date(m.created_at).getTime()));
  const out = new Map<string, ChatAsk>();
  // the newest one of a chat; a call-back request goes before an estimate: somebody sits at the phone
  for (const m of asked ?? []) {
    if (new Date(m.created_at).getTime() <= (last.get(m.conversation_id) ?? 0)) continue;
    const call = m.body.startsWith(CALL), had = out.get(m.conversation_id);
    if (!had || (call && !had.call)) out.set(m.conversation_id, { body: m.body, call, at: m.created_at });
  }
  return out;
}

/** The client chats where the client spoke last, the longest wait first (database: pro_waiting_chats, 0082). The same list
 *  makes the number on Today, the marks in "Messages from clients" and the Messages tab, so they agree. */
export const waitingChats = cache(async (): Promise<Waiting[]> => {
  if (!isLive()) return [];
  return read<Waiting[] | null>(await (await supabaseServer()).rpc('pro_waiting_chats')) ?? [];
});

/** The number on a pro's Messages tab: chats where the client waits for a reply, and chats with a notice not opened yet,
 *  each chat once (database: pro_chat_badge, 0082). */
export const proChatBadge = cache(async (): Promise<number> => {
  if (!isLive()) return 0;
  return Number(extra<unknown>(await (await supabaseServer()).rpc('pro_chat_badge')) ?? 0) || 0; // (a mark in the menu: without an answer there is none)
});

/** What a pro has ready for clients, counted once for Today and for "Your checks": the jobs they can be booked for (chosen ones of
 *  the list, also those that wait for the license check, and own ones with a price), photos of work, working days; and the
 *  insurance, which is the pro's own word until NovaFides has seen the paper. */
export const proReady = cache(async (uid: string) => {
  const sb = await supabaseServer(); const head = { count: 'exact', head: true } as const;
  const [{ count: listed }, { count: own }, { count: photos }, { count: days }, paper] = await Promise.all([
    sb.from('pro_services').select('service_id', head).eq('pro_id', uid).or('active.eq.true,needs_approval.eq.true'),
    sb.from('pro_custom_services').select('id', head).eq('pro_id', uid).not('price', 'is', null),
    sb.from('pro_photos').select('id', head).eq('pro_id', uid).eq('kind', 'portfolio'),
    sb.from('availability_rules').select('id', head).eq('pro_id', uid),
    sb.from('pros').select('insured, insurance_kind, insurance_claimed, insurance_checked_at').eq('id', uid).maybeSingle(),
  ]);
  // a count that could not be read is null: nothing is said about it, neither "done" nor "not yet" ("Insurance: not stated" is a word about the pro: read())
  return { jobs: (listed ?? 0) + (own ?? 0) || (listed == null || own == null ? null : 0), photos, days, insurance: (read(paper) ?? null) as { insured: boolean; insurance_kind: string | null; insurance_claimed: boolean; insurance_checked_at: string | null } | null };
});

/** What the pro's Today needs, in one round of small queries: open jobs, waiting clients, money and reviews to answer. */
export async function proToday(uid: string) {
  const sb = await supabaseServer();
  const n = pacificParts(new Date());
  const dayStart = atPacific(n.y, n.m, n.d, 0).getTime(), dayEnd = atPacific(n.y, n.m, n.d + 1, 0).getTime();
  const day2End = atPacific(n.y, n.m, n.d + 2, 0).getTime();
  const today = pacificToday();
  const since7 = new Date(Date.now() - 7 * 864e5).toISOString();
  const [opened, waiting, quoted, billed, rated, finished, summed, own, { data: kept, error: keptErr }, shared, reports] = await Promise.all([
    // Every open job of the pro: requests, visits, the job under way (whatever day it started), agreed prices without a time.
    sb.from('bookings').select('id, pro_id, service_id, own_job, status, starts_at, hours, job_hours, created_at, address, price_estimate, price_usual, price_whole, price_by, urgent_fee, quote_id, ref_photo_id, eta_at, client_name, quote:quotes!bookings_quote_fk(title, conversation_id, decided_at), photo:pro_photos!bookings_ref_photo_id_fkey(title, price), quotes!quotes_booking_id_fkey(status, valid_until)')
      .eq('pro_id', uid).in('status', ['needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress']).order('starts_at', { ascending: true, nullsFirst: false }).limit(200),
    waitingChats(),
    // Quotes the client has not answered yet (a quote past its "valid until" day can no longer be accepted).
    sb.from('quotes').select('id, conversation_id, title, total, created_at, valid_until').eq('pro_id', uid).eq('status', 'sent').order('created_at').limit(50),
    // The pro's own unpaid invoices (a company's are the office's to follow; a bill of $0 asks for nothing).
    sb.from('invoices').select('id, number, total, status, booking_id, issued_at, due_days, client_paid_at, reminders, reminded_at, auto_remind, client_name, client:profiles!invoices_client_id_fkey(full_name)')
      .eq('pro_id', uid).is('company_id', null).eq('status', 'sent').gt('total', 0).order('issued_at').limit(1000),
    // Reviews with no reply yet (the reviews the pro can see are the ones they can answer): filtered in the query, so
    // many answered reviews never push a new one out of the list.
    sb.from('reviews').select('id, overall, author_name, created_at, hidden, review_replies(review_id)').eq('pro_id', uid).eq('hidden', false).is('review_replies', null).order('created_at').limit(50),
    // Jobs finished in the last 7 days with no invoice yet (the pro's own jobs: a company's office bills its jobs). Older
    // ones drop off: a job is often paid on the spot, and a list that never empties stops being read.
    sb.from('bookings').select('id, service_id, own_job, done_at, quote:quotes!bookings_quote_fk(title), photo:pro_photos!bookings_ref_photo_id_fkey(title), invoices(id, status)').eq('pro_id', uid).eq('status', 'done').is('company_id', null).gte('done_at', since7).order('done_at').limit(50),
    // What is owed and what the pro marked paid in the last 7 days, summed in the database (a list stops at 1,000 rows,
    // a sum must not; Codex Part 7 review 2).
    sb.rpc('my_invoice_totals'),
    // the pro's name as the client's notes give it ("Pat B. is on the way…"), and what the first steps of a new pro look at
    sb.from('pros').select('display_name, status, photo_url, service_polygon, base_lat, bio').eq('id', uid).maybeSingle(),
    // Today's and tomorrow's confirmed visits (also the later days of a longer job) and the job under way, with the client's notes: kept on the pro's
    // phone so Today opens with no signal (the "No connection" page lists them; package 7). Not requests: before a visit
    // is confirmed the pro sees only the area of the job.
    sb.from('bookings').select('id, service_id, own_job, status, starts_at, hours, job_hours, address, notes, client_name, quote:quotes!bookings_quote_fk(title), photo:pro_photos!bookings_ref_photo_id_fkey(title), client:profiles!bookings_client_id_fkey(full_name)')
      .eq('pro_id', uid).in('status', ['confirmed', 'on_the_way', 'in_progress'])
      .or(`status.neq.confirmed,and(last_day.gte.${new Date(dayStart).toISOString()},starts_at.lt.${new Date(day2End).toISOString()})`)
      .order('starts_at', { ascending: true, nullsFirst: false }).limit(40),
    // projects of past clients that name this pro and wait for a yes or a no (/account/projects)
    sb.from('client_projects').select('id, author_name, created_at').eq('pro_id', uid).eq('status', 'pending').order('created_at').limit(50),
    // problems that clients reported on my jobs: my answer has 48 hours (/rules)
    reportsToAnswer(uid, proOrders(uid)),
  ]);
  // a database that does not answer never looks like a free day, “nothing owed”, “none marked paid” or “Nothing waits for you”
  const open = read<any[] | null>(opened), invs = read<any[] | null>(billed), quotes = read<any[] | null>(quoted), revs = read<any[] | null>(rated), done = read<any[] | null>(finished),
    totals = read<unknown>(summed), mine = read<Record<string, any> | null>(own), projects = read<{ id: string; author_name: string | null; created_at: string }[] | null>(shared);
  const asks = await chatAsks(uid, waiting);
  /** which day of the visit today is: 0 when the visit does not stand today */
  const dayNow = (b: VisitLength & { starts_at: string | null }) => (b.starts_at ? dayOfVisit(b.starts_at, jobHours(b), n.y, n.m, n.d) : 0);
  const jobs: TodayJob[] = ((open ?? []) as any[]).map((b) => ({ id: b.id, service_id: b.service_id, status: b.status, starts_at: b.starts_at, job_hours: b.job_hours, hours: b.hours, created_at: b.created_at,
    ...(dayNow(b) > 1 && { day: { n: dayNow(b), of: visitDays(jobHours(b)) } }),
    address: b.address, title: ownTitle(b), own_job: b.own_job, client: b.client_name ?? null, eta_at: b.eta_at ?? null, unpriced: proPrice(b) == null && !quoteWaits(b.quotes, today),
    price_estimate: b.price_estimate, price_usual: b.price_usual, price_whole: b.price_whole, pro_id: b.pro_id, price_by: b.price_by ?? null, urgent_fee: b.urgent_fee ?? null, quote_id: b.quote_id, ref_photo_id: b.ref_photo_id, photo: b.photo ?? null, waits: quoteWaits(b.quotes, today), chat: b.quote?.conversation_id ?? null, agreed_at: b.quote?.decided_at ?? null }));
  const at = (j: TodayJob) => (j.starts_at ? new Date(j.starts_at).getTime() : Infinity);
  // Visits of a past day that nobody closed (0102): the pro says how each one went, the oldest first.
  const unclosed = jobs.filter((j) => visitUnclosed(j)).sort((a, b) => at(a) - at(b));
  // The job of the moment: the one under way (started or on the way), today's before one from another day; else the next
  // confirmed visit today. A job of several days stands on each of its days (0109).
  const going = jobs.filter((j) => (j.status === 'in_progress' || j.status === 'on_the_way') && !visitUnclosed(j)).sort((a, b) => Number(!dayNow(a)) - Number(!dayNow(b)) || at(a) - at(b));
  const todayVisits = jobs.filter((j) => ['confirmed', 'on_the_way', 'in_progress'].includes(j.status) && dayNow(j) > 0).sort((a, b) => at(a) - at(b));
  const current = going[0] ?? todayVisits.find((j) => j.status === 'confirmed') ?? null;
  const later = jobs.filter((j) => j.status === 'confirmed' && at(j) >= dayEnd).sort((a, b) => at(a) - at(b));
  // A request waits from the last time the pro was asked (one the client moved waits from the move), not from when it was
  // first sent. One that can no longer be confirmed (less than an hour is left) waits for nobody: it closes by itself, and
  // the Requests tab does not count it either.
  const toConfirm = jobs.filter((j) => j.status === 'requested' && !requestClosing(j));
  const askedAt = await lastAsked(sb, toConfirm.map((j) => j.id));
  // A time taken in the pro's own calendar meets a request: said before the yes.
  const timed = toConfirm.filter((j) => j.starts_at), end = (j: TodayJob) => visitEndMs(j.starts_at!, j.hours);
  const taken = timed.length ? read<{ starts_at: string; ends_at: string }[] | null>(await sb.from('pro_busy').select('starts_at, ends_at').eq('pro_id', uid).eq('from_invite', false)
    .lt('starts_at', new Date(Math.max(...timed.map(end))).toISOString()).gt('ends_at', new Date(Math.min(...timed.map(at))).toISOString()).order('starts_at').limit(1000)) ?? [] : [];
  const busy = (j: TodayJob) => Boolean(j.starts_at) && taken.some((t) => new Date(t.starts_at).getTime() < end(j) && new Date(t.ends_at).getTime() > at(j));
  const requests = toConfirm.map((j) => ({ ...j, asked_at: askedAt.get(j.id) ?? j.created_at, busy: busy(j) })).sort((a, b) => at(a) - at(b));
  const money = ((invs ?? []) as any[]).map((v) => ({ ...v, client: v.client?.full_name || v.client_name || null, total: Number(v.total), late: overdueDays(v, today) }));
  const sum = (xs: { total: number | string }[]) => Math.round(xs.reduce((n, v) => n + Number(v.total) * 100, 0)) / 100;
  const tot = totals && typeof totals === 'object' ? (totals as { owed: number | string; owed_n: number; late?: number | string; late_n?: number; paid7: number | string; paid7_n: number }) : null;
  return {
    me: String(mine?.display_name ?? ''),
    mine: mine ?? {},
    current,
    // today's other visits (the current one is shown on its own), the next visit after today
    visits: todayVisits.filter((j) => j.id !== current?.id),
    /** the job of the moment is one of today's visits: the list below holds the others */
    currentToday: Boolean(current && dayNow(current)),
    unclosed,
    // started on another day and still not done, while another job is the one of the moment
    halfDone: going.filter((j) => j.status === 'in_progress' && !dayNow(j) && at(j) < dayStart && j.id !== current?.id),
    next: later[0] ?? null,
    openCount: jobs.length,
    requests,
    reports,
    waiting: waiting.map((w) => ({ ...w, ask: asks.get(w.conversation_id) ?? null })),
    /** agreed prices that wait for the client to pick a time, the oldest first */
    toPick: jobs.filter((j) => j.status === 'needs_time').sort((a, b) => String(a.agreed_at ?? a.created_at).localeCompare(String(b.agreed_at ?? b.created_at))),
    projects: projects ?? [],
    quotes: (quotes ?? []).filter((q) => !q.valid_until || q.valid_until >= today).map((q) => ({ ...q, total: Number(q.total) })),
    claimed: money.filter((v) => v.client_paid_at),
    overdue: money.filter((v) => !v.client_paid_at && v.late > 0).sort((a, b) => b.late - a.late),
    // the overdue sum and count from the database too (the list above stops at the oldest 1,000 unpaid)
    overdueSum: tot?.late != null ? Number(tot.late) : null,
    overdueCount: tot?.late_n != null ? Number(tot.late_n) : null,
    unpaid: money,
    owed: tot ? Number(tot.owed) : sum(money),
    owedCount: tot ? Number(tot.owed_n) : money.length,
    /** null: the database did not say, and the card leaves the figure out */
    paid7: tot && { total: Number(tot.paid7), count: Number(tot.paid7_n) },
    reviews: (revs ?? []).filter((r) => !(Array.isArray(r.review_replies) ? r.review_replies.length : r.review_replies)),
    toInvoice: (done ?? []).filter((b) => !(b.invoices ?? []).some((v: any) => v.status !== 'void')),
    // null when the query failed: then the list already on the phone stays as it is (an empty one would replace it)
    kept: keptErr || !kept ? null : (kept as any[]).filter((b) => !visitUnclosed(b)).map((b): KeptJob => ({ id: b.id, service_id: b.service_id, status: b.status, starts_at: b.starts_at, job_hours: b.job_hours, hours: b.hours ?? null, address: b.address,
      notes: b.notes ?? null, title: ownTitle(b), client: b.client?.full_name || b.client_name || null })),
  };
}
export type Today = Awaited<ReturnType<typeof proToday>>;
