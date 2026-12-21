import TechOnly from '@/app/business/TechOnly';
import { getLang, getT, titled } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { redirect } from 'next/navigation';
import { setStatus } from '@/app/account/actions';
import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { atPacific, pacificParts, prefLabel, slotLabel } from '@/lib/time';
import AutoRefresh from '@/components/AutoRefresh';
import { assign } from '../actions';

export const generateMetadata = titled('Day board');
/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, [string, string]> = {
  assigning: ['Needs tech', '#F0A04B'], needs_time: ['Client picks time', '#F0A04B'], requested: ['Waiting', '#F0A04B'], confirmed: ['Confirmed', '#8FB8FF'],
  on_the_way: ['On the way', '#E2B48C'], in_progress: ['Working', '#3CCB7F'], done: ['Done', '#7A7068'], cancelled: ['Cancelled', '#7A7068'],
};
const NEXT: Record<string, [string, string] | undefined> = { requested: ['confirmed', 'Confirm'], confirmed: ['on_the_way', 'On the way'], on_the_way: ['in_progress', 'Start'], in_progress: ['done', 'Done'] };

function dayRange(day: string | undefined) {
  const today = pacificParts(new Date());
  const m = day?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const [y, mo, d] = m ? [+m[1], +m[2], +m[3]] : [today.y, today.m, today.d];
  const start = atPacific(y, mo, d, 0), end = atPacific(y, mo, d + 1, 0);
  const iso = (t: Date) => { const p = pacificParts(t); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
  return { start, end, key: iso(start), prev: iso(atPacific(y, mo, d - 1, 12)), next: iso(atPacific(y, mo, d + 1, 12)), isToday: y === today.y && mo === today.m && d === today.d };
}

export default async function Board({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  const svc = (id: string | null) => svcName(serviceById(id ?? ''), lang) || tr('Estimate visit');
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr("Day board")}</h2><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe(); const dayQ = (await searchParams).day;
  // A link to one day (from an email or a bookmark) opens that day after sign-in too.
  if (!me) redirect(`/login?next=${encodeURIComponent(`/business/board${dayQ && /^\d{4}-\d{2}-\d{2}$/.test(dayQ) ? `?day=${dayQ}` : ''}`)}`);
  const co = me.companies.find((c) => c.role !== 'technician');
  if (!co) { const tech = me.companies[0]; if (tech) return <TechOnly company={tech.name} />; redirect('/join/company'); }
  const r = dayRange((await searchParams).day);
  const sb = await supabaseServer();
  const [{ data: team }, { data: day }, { data: queue }, { data: waiting }] = await Promise.all([
    sb.from('pros').select('id, display_name, slug, online_until, online_area, status').eq('company_id', co.id).eq('status', 'verified').order('display_name'),
    sb.from('bookings').select('*, client:profiles!bookings_client_id_fkey(full_name, phone)').eq('company_id', co.id)
      .gte('starts_at', r.start.toISOString()).lt('starts_at', r.end.toISOString()).neq('status', 'cancelled').order('starts_at'),
    sb.from('bookings').select('*, client:profiles!bookings_client_id_fkey(full_name)').eq('company_id', co.id).in('status', ['assigning', 'requested']).is('pro_id', null).order('created_at'),
    // A job from an accepted quote waits for the client to pick the time and address: it has no time, so no day shows it.
    sb.from('bookings').select('id, service_id, pro:pros!bookings_pro_id_fkey(display_name), client:profiles!bookings_client_id_fkey(full_name)').eq('company_id', co.id).eq('status', 'needs_time').order('created_at'),
  ]);
  // The client picks the time of a job from an accepted quote that has no address yet; an office time would not be kept.
  const clientPicks = (b: any) => Boolean(b.quote_id) && !String(b.address ?? '').trim();
  // The client's time can be kept (the time field left empty) while it is ahead, and for a request only until an hour
  // before it (then a new time agreed with the client is needed).
  const keepable = (b: any) => { const at = b.starts_at ? new Date(b.starts_at).getTime() : 0;
    return at > Date.now() && !(b.status === 'requested' && at <= Date.now() + 36e5); };
  const unscheduled = (queue ?? []).filter((b: any) => !b.starts_at || (new Date(b.starts_at) >= r.start && new Date(b.starts_at) < r.end));
  // A job that has an invoice shows it (one bill per job): the newest one that is not void.
  const billable = (day ?? []).filter((b: any) => ['in_progress', 'done'].includes(b.status)).map((b: any) => b.id);
  const { data: invs } = billable.length ? await sb.from('invoices').select('id, number, status, booking_id, created_at').in('booking_id', billable).neq('status', 'void').order('created_at', { ascending: false }) : { data: [] as any[] };
  const invOf = (bid: string) => (invs ?? []).find((x: any) => x.booking_id === bid) as any;
  const INV: Record<string, string> = { draft: 'Draft', sent: 'Awaiting payment', paid: 'Paid' };
  const cols = (team ?? []).map((t: any) => ({ t, jobs: (day ?? []).filter((b: any) => b.pro_id === t.id) }));
  const online = (t: any) => t.online_until && new Date(t.online_until) > new Date();

  const Job = ({ b }: { b: any }) => {
    const [label, color] = STATUS[b.status] ?? [b.status, '#7A7068'];
    // A request nobody confirmed an hour before its time is closed (the database closes it within 15 minutes): no
    // confirmation the database would refuse.
    const closed = b.status === 'requested' && Boolean(b.starts_at) && new Date(b.starts_at).getTime() <= Date.now() + 36e5;
    const nx = closed ? undefined : NEXT[b.status];
    return (
      <div className="card" style={{ padding: 12, borderLeft: `4px solid ${color}`, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b className="sm">{b.starts_at ? slotLabel(b.starts_at, tr)[1] : tr('No time yet')}</b><span className="xs" style={{ color }}>{tr(label)}</span></div>
        <span className="sm">{svc(b.service_id)}</span>
        <span className="mu xs">{b.address}{b.client?.full_name ? ` · ${b.client.full_name}` : ''}{b.client?.phone ? ` · ${b.client.phone}` : ''}</span>
        {['in_progress', 'done'].includes(b.status) && (invOf(b.id)
          ? <Link className="xs" href={`/invoice/${invOf(b.id).id}`}>{tr('Invoice')} {invOf(b.id).number} · {tr(INV[invOf(b.id).status] ?? invOf(b.id).status)}</Link>
          : <Link className="xs" href={`/invoice/new?booking=${b.id}`}>{tr('Create invoice')}</Link>)}
        {nx && b.pro_id && <ActionForm action={setStatus}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="status" value={nx[0]} />{nx[0] === 'confirmed' && b.starts_at && <input type="hidden" name="seen" value={b.starts_at} />}<button className="btn ghost sm" style={{ padding: '5px 10px' }}>{tr(nx[1])}</button></ActionForm>}
      </div>
    );
  };

  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 1200 }}>
      <AutoRefresh seconds={30} />
      <div className="eyebrow"><Link href="/business">{tr("Business")}</Link> · {co.name}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: '6px 0' }}>{r.isToday ? tr('Today') : new Date(r.start).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'short', day: 'numeric' })}</h2>
        <div className="chips"><Link className="chip" href={`/business/board?day=${r.prev}`}>{tr("← Prev")}</Link>{!r.isToday && <Link className="chip" href="/business/board">{tr("Today")}</Link>}<Link className="chip" href={`/business/board?day=${r.next}`}>{tr("Next →")}</Link></div>
      </div>
      <p className="mu sm" style={{ marginTop: 0 }}>{tr((day ?? []).length === 1 ? '{n} job' : '{n} jobs', { n: (day ?? []).length })} · {tr('{a} of {b} technicians online', { a: (team ?? []).filter(online).length, b: (team ?? []).length })} · {tr('updates every 30 seconds')}</p>

      {unscheduled.length > 0 && <div className="card formcard" style={{ borderColor: '#F0A04B', marginBottom: 16 }}>
        <b>{tr('Waiting for a technician')} ({unscheduled.length})</b>
        {unscheduled.map((b: any) => (
          <form key={b.id} action={assign} className="row2" style={{ alignItems: 'end', borderTop: '1px solid var(--line)', paddingTop: 10 }}>
            <input type="hidden" name="id" value={b.id} />
            {/* the time the office saw: keeping it (the time left empty, or typed in again) confirms it only if the client has not moved it */}
            {b.starts_at && <input type="hidden" name="seen" value={b.starts_at} />}
            {/* and the technician it showed (none): another office user may assign the visit meanwhile */}
            <input type="hidden" name="shown" value={b.pro_id ?? ''} />
            <span className="sm">{svc(b.service_id)}{b.address ? ` · ${b.address}` : ''}<br /><span className="mu xs">{b.client?.full_name || tr('Client')} · {b.starts_at ? `${tr("Client's time")}: ${slotLabel(b.starts_at, tr).join(' · ')}` : `${tr('Preferred')}: ${prefLabel(b.day_pref, b.created_at, tr)}`}</span></span>
            <span className="chips">
              <select className="inp" name="pro" required defaultValue="" style={{ width: 'auto' }}><option value="" disabled>{tr("Technician…")}</option>{(team ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.display_name}{online(t) ? ` · ${tr('online')}` : ''}</option>)}</select>
              {clientPicks(b) ? <span className="mu xs">{tr('The client picks the time and address')}</span>
                : keepable(b) ? <label className="mu xs">{tr("Another time (empty: the client's time)")} <input className="inp" type="datetime-local" name="time" style={{ width: 'auto' }} /></label>
                : <input className="inp" type="datetime-local" name="time" required style={{ width: 'auto' }} aria-label={tr('Arrival time')} />}
              <button className="btn sm">{tr("Assign")}</button>
            </span>
          </form>
        ))}
      </div>}

      {(waiting ?? []).length > 0 && <div className="card formcard" style={{ marginBottom: 16 }}>
        <b>{tr('Waiting for the client to pick a time')} ({(waiting ?? []).length})</b>
        {(waiting ?? []).map((b: any) => (
          <span key={b.id} className="sm" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>{svc(b.service_id)} · {b.pro?.display_name ?? tr('Unassigned')}<br />
            <span className="mu xs">{b.client?.full_name || tr('Client')}</span></span>
        ))}
      </div>}

      <div className="board">
        {cols.map(({ t, jobs }) => (
          <div key={t.id} className="bcol">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
              <Link href={`/pro/${t.slug}`}><b>{t.display_name}</b></Link>
              <span className="xs" style={{ color: online(t) ? 'var(--ok)' : 'var(--mu2)' }}>{online(t) ? `● ${tr('online')}${t.online_area ? ` · ${t.online_area}` : ''}` : tr('offline')}</span>
            </div>
            <div className="list" style={{ gap: 8 }}>{jobs.map((b: any) => <Job key={b.id} b={b} />)}{!jobs.length && <div className="mu xs" style={{ padding: 10, border: '1px dashed var(--line)', borderRadius: 12 }}>{tr("Free all day")}</div>}</div>
          </div>
        ))}
        {!cols.length && <div className="card empty">{tr("No verified technicians yet. Invite them from the Business page.")}</div>}
      </div>
    </div></section>
  );
}
