import type { QuoteView } from '@/components/QuoteCard';
import { serviceById } from '@/lib/catalog';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Quote rows as cards: each new version carries the one it replaced (the card shows what changed), and only the newest
 *  quote offers the client to ask for a new one when it can no longer be accepted. `extra` holds earlier versions that are
 *  not in the list (the order page lists the job's quotes; a replaced first version may have no job yet). */
export function quoteViews(rows: any[], conv?: string, extra: any[] = []): QuoteView[] {
  const view = (q: any): QuoteView => ({ id: q.id, conv: conv ?? q.conversation_id, title: q.title, lines: q.lines ?? [], total: Number(q.total),
    includes: q.includes, notes: q.notes, validUntil: q.valid_until, duration: q.duration, license: q.pro_license, permit: q.permit ?? null, service: q.service_id ?? null, servicePermit: q.service_id ? serviceById(q.service_id)?.permit === true : false, version: q.version,
    status: q.status, bookingId: q.booking_id, at: q.created_at, decidedAt: q.decided_at ?? null, declineReason: q.decline_reason ?? null });
  const all = new Map([...extra, ...rows].map((q) => [q.id, view(q)]));
  const list = rows.map((q) => ({ ...all.get(q.id)!, prev: q.replaces ? all.get(q.replaces) ?? null : null }));
  const newest = list.reduce<QuoteView | null>((a, q) => (!a || q.at > a.at ? q : a), null);
  return list.map((q) => ({ ...q, askable: newest?.id === q.id }));
}
