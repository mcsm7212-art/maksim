/* eslint-disable @typescript-eslint/no-explicit-any */
import { extra } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { supabaseServer } from '@/lib/supabase/server';
import { inlineSlot } from '@/lib/time';
import { lengthWords } from '@/lib/visit-length';
import type { T } from '@/lib/i18n-core';

type Row = { type: string; created_at: string; payload: any; actor: string | null; actor_role: string };
const ID = /^[0-9a-f-]{36}$/i;
const STEP: Record<string, string> = { confirmed: 'Visit confirmed', on_the_way: 'On the way', in_progress: 'Work started', done: 'Job done', cancelled: 'Cancelled' };
const ROLE: Record<string, string> = { client: 'client', office: 'office', technician: 'technician', site: 'NovaFides' };

/** A company visit's history for its office (0088): each step with when and who (the client, a technician, the office
 *  or the site itself), so the office sees who assigned the technician, who moved the time and who marked it done. The
 *  database gives it only to the company's owner and managers. */
export default async function VisitHistory({ id, tr }: { id: string; tr: T }) {
  const sb = await supabaseServer();
  const rows = (extra(await sb.rpc('visit_history', { b_id: id })) ?? []) as Row[]; // (without it the page of the visit still stands)
  if (!rows.length) return null;
  const techIds = [...new Set(rows.filter((r) => ['assigned', 'reassigned', 'swap_proposed', 'swap_off', 'tech_left', 'turned_back', 'tech_kept', 'tech_coming', 'asked_cant_make'].includes(r.type))
    .flatMap((r) => [r.payload?.from, r.payload?.to]).filter((x) => typeof x === 'string' && ID.test(x)))];
  const { data: ps } = techIds.length ? await sb.from('pros').select('id, display_name').in('id', techIds) : { data: [] as any[] };
  const tech = new Map<string, string>(((ps ?? []) as any[]).map((p) => [p.id, p.display_name]));
  const t = (x: unknown) => (typeof x === 'string' && x ? inlineSlot(x, tr) : '');
  const nm = (x: unknown) => (typeof x === 'string' && tech.get(x)) || tr('a technician');
  // (somebody without a name is said by their part in it: "office", not "NovaFides member · office")
  const by = (r: Row): string => (r.actor && !(r.actor === 'NovaFides member' && ROLE[r.actor_role]) ? shownName(r.actor, tr) : '');
  const what = (r: Row): string => {
    const p = r.payload ?? {};
    switch (r.type) {
      case 'created': return tr('Request sent');
      case 'status': if (p.undone) return tr('Closed: the work was not done'); if (p.missed) return tr('Closed: the visit did not take place'); if (p.stopped) return tr('Closed by NovaFides: the page was stopped'); if (p.declined) return tr('Request declined'); if (p.by_client) return tr('The client marked the job done');
        return p.status === 'on_the_way' && p.eta_min ? `${tr('On the way')} · ${tr('arrives in about {n} min', { n: p.eta_min })}` : tr(STEP[p.status] ?? String(p.status ?? ''));
      case 'assigned': return tr('Assigned {name}', { name: nm(p.to) });
      case 'reassigned': return tr('Changed the technician: {a} → {b}', { a: nm(p.from), b: nm(p.to) });
      case 'swap_proposed': return tr('Asked the client to change the technician to {name}', { name: nm(p.to) });
      case 'swap_accepted': return tr('The client agreed to the new technician');
      case 'swap_declined': return tr('The client kept the technician');
      case 'swap_off': return tr('{name} cannot come any more: the question to the client is closed', { name: nm(p.to) });
      case 'tech_left': return tr('{name} left the team: the visit needs another technician', { name: nm(p.from) });
      case 'turned_back': return tr('{name} set off and then could not make it', { name: nm(p.from) });
      case 'tech_kept': return tr('The office kept {name} on the visit', { name: nm(p.to) });
      case 'tech_coming': return tr('{name} does the visit after all', { name: nm(p.to) });
      case 'asked_cant_make': return tr('{name} told the office: “I can’t make it”', { name: nm(p.from) });
      case 'asked_other_tech': return tr('The client asked for another technician');
      case 'office_time': return tr('Set a new arrival time: {time}', { time: t(p.to) });
      case 'rescheduled': return tr('Moved the visit: {a} → {b}', { a: t(p.from), b: t(p.to) });
      case 'visit_hours': return tr('The visit takes {time}', { time: lengthWords(Number(p.to) || null, tr.lang) });
      case 'time_set': return tr('Picked the time: {time}', { time: t(p.starts_at) });
      case 'late': return tr('Running late: about {n} min, new arrival around {time}', { n: p.minutes ?? '', time: t(p.eta) });
      case 'late_start': return tr('Not on the way 10 minutes after the visit time ({time})', { time: t(p.for) });
      case 'expired': return tr(p.nobody ? 'The time passed without a technician: the client can pick a new one' : p.kept ? 'Nobody confirmed the time: the client picks a new one, the agreed price stays' : 'The request closed: nobody confirmed it in time');
      case 'not_closed': return tr(p.client ? 'The client was asked how the visit went' : 'Reminder: the day has passed and the visit is not closed');
      case 'auto_confirmed': return tr('Counts as complete: the client did not answer for 5 days');
      case 'reminded': return tr('Reminder sent');
      case 'quote_accepted': return tr('Quote accepted');
      case 'client_confirmed': return tr('The client confirmed the job');
      case 'warranty': return tr('Warranty: {n} days', { n: p.days ?? 0 });
      default: return r.type.replace(/_/g, ' ');
    }
  };
  return (
    <details className="card formcard visit-hist">
      <summary style={{ cursor: 'pointer' }}><b>🕘 {tr('Visit history')}</b> <span className="mu xs">{tr('Who did what, for the office only')}</span></summary>
      <ol className="hist-list">
        {rows.map((r, i) => <li key={i}>
          <span className="mu xs num">{t(r.created_at)}</span>
          <span className="sm">{what(r)}</span>
          <span className="mu xs">{r.actor_role === 'site' ? tr('NovaFides') : [by(r), ROLE[r.actor_role] ? tr(ROLE[r.actor_role]) : ''].filter(Boolean).join(' · ')}</span>
        </li>)}
      </ol>
    </details>
  );
}
