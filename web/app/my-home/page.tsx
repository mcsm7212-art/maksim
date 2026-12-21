/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Figure from '@/components/Figure';
import PrintButton from '@/components/PrintButton';
import ShareLink from '@/components/ShareLink';
import { getMe } from '@/lib/auth';
import { serviceById } from '@/lib/catalog';
import { getLang, getT, titled } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel } from '@/lib/time';
import { addReminder, deleteReminder, doneReminder, quickReminder } from './actions';

export const generateMetadata = titled('My home');
export const dynamic = 'force-dynamic';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function MyHome() {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr('My home')}</h2><p className="mu">{tr('Demo mode: nothing was saved. Connect the database to accept real sign-ups.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/my-home');
  const sb = await supabaseServer();
  const { data: jobs } = await sb.from('bookings')
    .select('id, address, service_id, starts_at, created_at, price_estimate, client_confirmed_at, warranty_days, done_at, pro:pros!bookings_pro_id_fkey(id, slug, display_name, photo_url, accent, trade), quote:quotes!bookings_quote_fk(title, total)')
    .eq('client_id', me.id).eq('status', 'done').order('starts_at', { ascending: false, nullsFirst: false }).limit(100);
  const ids = (jobs ?? []).map((j: any) => j.id as string);
  const empty = { data: [] as any[] };
  const [{ data: parts }, { data: photos }, { data: invs }] = ids.length ? await Promise.all([
    sb.from('job_parts').select('booking_id, brand, part_no, name').in('booking_id', ids),
    sb.from('pro_photos').select('booking_id, url, kind').in('booking_id', ids),
    sb.from('invoices').select('id, number, total, status, booking_id').in('booking_id', ids).neq('status', 'void'),
  ]) : [empty, empty, empty];
  const [{ data: rems }, { data: past }] = await Promise.all([
    sb.from('home_reminders').select('id, title, due, booking_id').eq('user_id', me.id).is('done_at', null).order('due').limit(40),
    sb.from('outside_reviews').select('id, job, job_year, rating, pro:pros(slug, display_name, accent, photo_url)').eq('client_id', me.id).order('created_at', { ascending: false }).limit(20),
  ]);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const addresses = [...new Set((jobs ?? []).map((j: any) => String(j.address ?? '').trim()).filter(Boolean))];
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="eyebrow">{tr('Everything that was done in your home')}</div>
      <h2>🏠 {tr('My home')}</h2>
      <p className="mu" style={{ maxWidth: '62ch' }}>{tr('Each finished job is saved here: who did it, when, what was installed (brand and part number), photos, the quote and the invoice. Call the same pro again in one tap, or share them with a neighbor.')}</p>
      <div className="chips noprint" style={{ margin: '0 0 14px' }}><PrintButton label={`⬇ ${tr('Print or save as PDF')}`} />{addresses.length > 0 && <span className="mu xs" style={{ alignSelf: 'center' }}>📍 {addresses.length === 1 ? addresses[0] : tr('{n} addresses', { n: addresses.length })}</span>}</div>

      <h3 id="reminders" style={{ scrollMarginTop: 90 }}>⏰ {tr('Reminders')} <span className="mu sm">{(rems ?? []).length}</span></h3>
      <div className="list" style={{ marginBottom: 18 }}>
        {(rems ?? []).map((r: any) => (
          <div key={r.id} className={`card bk${r.due <= today ? ' rem-due' : ''}`}>
            <span><b>{r.title}</b><br /><span className="mu xs">{r.due <= today ? `${tr('It is time')} · ` : ''}{dateLabel(r.due + 'T12:00:00', lang)}</span></span>
            <span className="chips noprint"><form action={doneReminder}><input type="hidden" name="id" value={r.id} /><button className="btn ghost sm">✓ {tr('Done')}</button></form>
              <form action={deleteReminder}><input type="hidden" name="id" value={r.id} /><button className="btn ghost sm" aria-label={tr('Remove')}>✕</button></form></span>
          </div>))}
        <ActionForm action={addReminder} className="card formcard noprint" okText>
          <span className="mu sm">{tr('Things a home needs once in a while: flush the water heater, change a filter, check the roof before the rain. You get a notification on the day.')}</span>
          <div className="chips">
            <input className="inp" name="title" required minLength={2} maxLength={160} placeholder={tr('e.g. Flush the water heater')} style={{ flex: '1 1 240px' }} />
            <select className="inp" name="months" defaultValue="12" aria-label={tr('When')} style={{ width: 'auto' }}>{[[1, 'In 1 month'], [3, 'In 3 months'], [6, 'In 6 months'], [12, 'In 1 year'], [24, 'In 2 years']].map(([m, l]) => <option key={m} value={m}>{tr(String(l))}</option>)}</select>
            <button className="btn sm">+ {tr('Remind me')}</button>
          </div>
        </ActionForm>
      </div>

      <h3>{tr('Finished jobs')} <span className="mu sm">{(jobs ?? []).length}</span></h3>
      <div className="list">
        {(jobs ?? []).map((j: any) => {
          const p = j.pro; const ps = (parts ?? []).filter((x: any) => x.booking_id === j.id); const ph = (photos ?? []).filter((x: any) => x.booking_id === j.id);
          const inv = (invs ?? []).find((x: any) => x.booking_id === j.id);
          const title = j.quote?.title || svcName(serviceById(j.service_id ?? ''), lang) || tr('Estimate visit');
          return (
            <article key={j.id} className="card homejob" style={{ ['--acc' as string]: p?.accent ?? '#B57A50' }}>
              <div className="homejob-head">
                {p && <Link href={`/${p.slug}`} className="post-ava"><Figure name={p.display_name} accent={p.accent ?? '#B57A50'} photo={p.photo_url} /></Link>}
                <span style={{ minWidth: 0 }}><b>{title}</b><br /><span className="mu xs">{addresses.length > 1 && j.address ? `📍 ${j.address} · ` : ''}{dateLabel(j.starts_at ?? j.created_at, lang)}{p ? ` · ${p.display_name}` : ''}{j.price_estimate != null ? ` · $${Number(j.price_estimate).toLocaleString('en-US')}` : ''}</span>
                  {j.warranty_days > 0 && j.done_at && <><br /><span className="xs" style={{ color: new Date(j.done_at).getTime() + j.warranty_days * 864e5 > Date.now() ? '#3FB27F' : 'var(--mu)' }}>🛡 {tr('Warranty until {date}', { date: dateLabel(new Date(new Date(j.done_at).getTime() + j.warranty_days * 864e5).toISOString(), lang) })}</span></>}</span>
              </div>
              {ps.length > 0 && <div className="sm">🔩 {tr('Installed')}: {ps.map((x: any) => [x.brand, x.part_no, x.name].filter(Boolean).join(' ')).join('; ')}</div>}
              {ph.length > 0 && <div className="jobstrip">{ph.slice(0, 4).map((x: any) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer"><img src={x.url} alt={x.kind} /></a>)}</div>}
              <div className="chips">
                {p && <Link className="btn sm" href={`/book?pro=${p.slug}${j.service_id ? `&svc=${j.service_id}` : ''}`}>{tr('Call again')}</Link>}
                {p && <Link className="btn ghost sm" href={`/projects/new?pro=${p.id}`}>📸 {tr('Share a project')}</Link>}
                <Link className="btn ghost sm" href={`/orders/${j.id}`}>{tr('Order details')}</Link>
                {inv && <Link className="btn ghost sm" href={`/invoice/${inv.id}`}>🧾 {tr('Invoice')} {inv.number}</Link>}
                {p && <ShareLink url={`/${p.slug}`} title={p.display_name} />}
              </div>
              {!(rems ?? []).some((r: any) => r.booking_id === j.id) && <form action={quickReminder} className="chips noprint" style={{ alignItems: 'center' }}>
                <input type="hidden" name="booking" value={j.id} /><input type="hidden" name="title" value={`${tr('Check')}: ${title}`.slice(0, 160)} />
                <span className="mu xs">⏰ {tr('Remind me to check this')}:</span>
                <button className="btn ghost sm" name="months" value="6">{tr('In 6 months')}</button><button className="btn ghost sm" name="months" value="12">{tr('In 1 year')}</button></form>}
            </article>);
        })}
        {!(jobs ?? []).length && <div className="card empty">{tr('Nothing here yet. Finished jobs appear here automatically.')} <Link href="/search">{tr('Find a pro')}</Link></div>}
      </div>

      {(past ?? []).length > 0 && <>
        <h3 style={{ marginTop: 22 }}>{tr('Jobs before NovaFides')} <span className="mu sm">{(past ?? []).length}</span></h3>
        <p className="mu sm">{tr('Jobs you confirmed for a pro you knew before. They are your record too.')}</p>
        <div className="list">{(past ?? []).map((o: any) => (
          <div key={o.id} className="card bk"><span><b>{o.job}</b><br /><span className="mu xs">{o.pro?.display_name}{o.job_year ? ` · ${o.job_year}` : ''} · {'★'.repeat(o.rating)}</span></span>
            {o.pro && <Link className="btn sm noprint" href={`/book?pro=${o.pro.slug}`}>{tr('Call again')}</Link>}</div>))}</div>
      </>}
    </div></section>
  );
}
