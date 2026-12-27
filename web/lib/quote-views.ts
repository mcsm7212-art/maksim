import type { SupabaseClient } from '@supabase/supabase-js';
import type { QuoteView } from '@/components/QuoteCard';
import { serviceById, SERVICES } from '@/lib/catalog';
import { LICENSE_COLS, licenseOf } from '@/lib/license-of';
import { counted } from '@/lib/read';
import { pacificToday } from '@/lib/time';

/** What a query of `quotes` asks for: the quote, the pro's license, the license that covers its job now (license_now, 0109), whether that job goes on, and the company the work
 *  is offered for. */
export const QUOTE_COLS = `*, pro:pros(trade, ${LICENSE_COLS}), job:bookings!quotes_booking_id_fkey(status, pro_id, license_now), firm:companies!quotes_company_id_fkey(name)`;
/* eslint-disable @typescript-eslint/no-explicit-any */
/** Quote rows as cards: each new version carries the one it replaced (the card shows what changed), and only the newest
 *  quote offers the client to ask for a new one when it can no longer be accepted. `extra` holds earlier versions that are
 *  not in the list (the order page lists the job's quotes; a replaced first version may have no job yet). `msgs`: the
 *  messages of the chat, so the card knows that the client has asked already. */
export function quoteViews(rows: any[], conv?: string, extra: any[] = [], msgs: any[] = []): QuoteView[] {
  const today = pacificToday();
  const jobAgreed = (q: any) => Boolean(q.booking_id) && rows.some((r) => r.booking_id === q.booking_id && r.status === 'accepted');
  const view = (q: any): QuoteView => ({ id: q.id, conv: conv ?? q.conversation_id, title: q.title, lines: q.lines ?? [], total: Number(q.total),
    includes: q.includes, notes: q.notes, validUntil: q.valid_until, hours: q.hours ?? null, duration: q.duration, license: q.pro_license, licenseGone: gone(q), permit: q.permit ?? null, service: q.service_id ?? null, servicePermit: q.service_id ? serviceById(q.service_id)?.permit === true : false, names: named([q.title, ...(q.lines ?? []).map((l: any) => l.label)]), version: q.version,
    status: q.status, bookingId: q.booking_id, at: q.created_at, decidedAt: q.decided_at ?? null, declineReason: q.decline_reason ?? null, closedWhy: q.closed_why ?? null, firm: q.booking_id ? null : q.firm?.name ?? null, jobStays: Boolean(q.job) && q.job.pro_id === q.pro_id && !['done', 'cancelled'].includes(q.job.status), jobAgreed: jobAgreed(q), together: together(rows, q, today) });
  const all = new Map([...extra, ...rows].map((q) => [q.id, view(q)]));
  const list = rows.map((q) => ({ ...all.get(q.id)!, prev: q.replaces ? all.get(q.replaces) ?? null : null }));
  const newest = list.reduce<QuoteView | null>((a, q) => (!a || q.at > a.at ? q : a), null);
  return list.map((q) => ({ ...q, askable: newest?.id === q.id, askedAt: newest?.id === q.id ? asked(msgs, rows.find((r) => r.id === q.id)) : null }));
}
/** How many quotes for jobs nobody has booked yet close when this pro begins to take jobs for a company, or takes none for it any more (firm_changed, 0109):
 *  all that are open. Said before the button that does it. */
export const openOffers = async (sb: SupabaseClient, pro: string): Promise<number> => counted(await sb.from('quotes').select('id', { count: 'exact', head: true }).eq('pro_id', pro).eq('status', 'sent').is('booking_id', null)
  .or(`valid_until.is.null,valid_until.gte.${pacificToday()}`));
/** The CSLB number this quote was sent under covers its job no more: it ended, or another one does (the pro joined a company, or left it).
 *  Counted as accept_quote counts it: a booked job by the database (license_now: work under way keeps the license it was begun under), a new
 *  job by the one of licenseOf; a handyman works without. Not known (the pro's page is not to be read: NovaFides stopped it): nothing is said. */
function gone(q: any): boolean {
  if (q.status !== 'sent' || !q.pro_license || (q.booking_id ? !q.job : !q.pro)) return false;
  return q.booking_id ? q.job.license_now !== q.pro_license : q.pro.trade === 'handyman' || licenseOf(q.pro).license !== q.pro_license;
}
/** The words of a quote that are exactly the name of a catalog job, with its names in Russian and Spanish: what jobWords
 *  (lib/job-name.ts) does on the server, for the card, which is drawn in the browser without the catalog. */
function named(words: unknown[]): QuoteView['names'] {
  return Object.fromEntries(words.map(String).flatMap((w) => { const s = SERVICES.find((x) => x.name.toLowerCase() === w.trim().toLowerCase()); return s ? [[w, { ru: s.ru, es: s.es }]] : []; }));
}
/** When the client asked for a new version of this quote (askNewQuote in app/orders/actions.ts writes the words), while
 *  nobody has answered and three days have not passed: as long as that the action does not send the same words again. */
function asked(msgs: any[], q: any): string | null {
  const ask = msgs.filter((m) => m.sender_id === q.client_id && String(m.body ?? '').startsWith('Could you send me a new ') && m.body.includes(`“${q.title}”`)
    && m.created_at > q.created_at && Date.now() - Date.parse(m.created_at) < 3 * 864e5).reduce<any>((a, m) => (!a || m.created_at > a.created_at ? m : a), null);
  return ask && !msgs.some((m) => m.sender_id !== q.client_id && !m.auto && m.created_at > ask.created_at) ? ask.created_at : null;
}
/** A pro without a license may not take a job of $1,000 or more, also not in small parts: the sum of this open quote and the
 *  others this client has from the same pro (open, or agreed on in the last 30 days for another job), when it reaches the limit. */
function together(rows: any[], q: any, today: string): number | null {
  if (q.status !== 'sent' || q.pro_license) return null;
  const sum = rows.reduce((n, r) => n + (r.id !== q.id && r.pro_id === q.pro_id && !(q.booking_id && r.booking_id === q.booking_id)
    && ((r.status === 'sent' && !(r.valid_until && r.valid_until < today)) || (r.status === 'accepted' && Date.now() - Date.parse(r.decided_at ?? r.created_at) < 30 * 864e5)) ? Number(r.total) : 0), 0);
  return sum > 0 && Math.round((sum + Number(q.total)) * 100) >= 100000 ? sum + Number(q.total) : null;
}
