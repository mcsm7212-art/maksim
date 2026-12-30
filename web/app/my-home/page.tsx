/* eslint-disable @next/next/no-img-element */
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import Figure from '@/components/Figure';
import NotesOff from '@/components/NotesOff';
import Press from '@/components/Press';
import PrintButton from '@/components/PrintButton';
import ShareLink from '@/components/ShareLink';
import StartHere from '@/components/StartHere';
import { getMe } from '@/lib/auth';
import { getLang, getT, titled } from '@/lib/i18n';
import { serviceById } from '@/lib/catalog';
import { groupName } from '@/lib/i18n-base';
import HistoryFilter from './HistoryFilter';
import { jobName, JOB_NAME_COLS } from '@/lib/job-name';
import { clientBill } from '@/lib/invoices';
import { usd, usdShort } from '@/lib/money';
import { namedPrice, ownPriceWords, ownUnit, priceFrom, priceKind } from '@/lib/order-price';
import { bookAgainHref } from '@/lib/orders';
import { notesOff } from '@/lib/notes-off';
import { read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { addMonths, dateLabel, dayWords, pacificDayPlus, pacificParts, pacificToday } from '@/lib/time';
import { addReminder, deleteReminder, doneReminder } from './actions';
import { ourShots } from '@/lib/photos';
import { textLang } from '@/lib/text-lang';

export const generateMetadata = titled('My home');
export const dynamic = 'force-dynamic';
/** The most open reminders a person keeps (the database refuses more). */
const REM_MAX = 30;

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function MyHome() {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/my-home" />;
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('My home')}</h1><p className="mu">{tr('Demo mode: nothing was saved. Connect the database to accept real sign-ups.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/my-home'); const mute = await notesOff(me.id, 'home');
  const sb = await supabaseServer();
  const jobs = read(await sb.from('bookings')
    .select('id, address, ref_photo_id, ' + JOB_NAME_COLS + ', company_id, pro_id, starts_at, created_at, price_estimate, price_usual, price_whole, price_by, quote_id, client_confirmed_at, warranty_days, done_at, pro:pros!bookings_pro_id_fkey(id, slug, display_name, photo_url, accent, trade), company:companies(name, slug)')
    .eq('client_id', me.id).eq('status', 'done').order('done_at', { ascending: false, nullsFirst: false }).limit(100));
  const ids = (jobs ?? []).map((j: any) => j.id as string);
  const empty = { data: [] as any[], error: null };
  const [parts, photos, invs] = (ids.length ? await Promise.all([
    sb.from('job_parts').select('booking_id, brand, part_no, name').in('booking_id', ids),
    sb.from('pro_photos').select('booking_id, url, kind').in('booking_id', ids),
    // every bill of each job (a job can have more than one), the client's own
    sb.from('invoices').select('id, number, total, status, booking_id, issued_at, due_days, client_paid_at').in('booking_id', ids).eq('client_id', me.id).in('status', ['sent', 'paid']).order('issued_at'),
  ]) : [empty, empty, empty]).map((x) => read<any[] | null>(x));
  const [rems, past] = (await Promise.all([
    sb.from('home_reminders').select('id, title, due, booking_id').eq('user_id', me.id).is('done_at', null).order('due').limit(REM_MAX + 10),
    sb.from('outside_reviews').select('id, job, job_year, rating, pro:pros(slug, display_name, accent, photo_url)').eq('client_id', me.id).order('created_at', { ascending: false }).limit(20),
  ])).map((x) => read<any[] | null>(x));
  const today = pacificToday(); const inMonth = pacificDayPlus(30);
  const full = (rems ?? []).length >= REM_MAX;
  const addresses = [...new Set((jobs ?? []).map((j: any) => String(j.address ?? '').trim()).filter(Boolean))];
  const jobById = new Map<string, any>((jobs ?? []).map((j: any) => [j.id, j]));
  const titleOf = (j: any) => jobName(j, lang, tr('Estimate visit'));
  // The warranty's last day (Bay Area), from the day the work was done.
  const warEnd = (j: any): string | null => (j.warranty_days > 0 && j.done_at ? pacificDayPlus(Number(j.warranty_days), new Date(j.done_at)) : null);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      <div className="eyebrow">{tr('Everything that was done in your home')}</div>
      <h1 className="pt">🏠 {tr('My home')}</h1>
      <p className="mu" style={{ maxWidth: '62ch' }}>{tr('Each finished job is saved here: who did it, when, what was installed (brand and part number), photos, the quote and the bills. Book the same pro again in one tap, or share them with a neighbor.')}</p>
      <div className="chips noprint" style={{ margin: '0 0 14px' }}><PrintButton label={`⬇ ${tr('Print or save as PDF')}`} />{addresses.length > 0 && <span className="mu xs" style={{ alignSelf: 'center' }}>📍 {addresses.length === 1 ? addresses[0] : tr('{n} addresses', { n: addresses.length })}</span>}</div>

      <h2 className="h3" id="reminders" style={{ scrollMarginTop: 90 }}>⏰ {tr('Reminders')} <span className="mu sm">{(rems ?? []).length}</span></h2>
      <div className="list" style={{ marginBottom: 18 }}>
        {(rems ?? []).map((r: any) => {
          const due = r.due <= today; const j = r.booking_id ? jobById.get(r.booking_id) : null; const again = due && j ? bookAgainHref(j) : null;
          return (
            <div key={r.id} className={`card bk${due ? ' rem-due' : ''}`}>
              <span><b lang={textLang(r.title)}>{r.title}</b><br /><span className="mu xs">{due ? `${tr('It is time')} · ` : ''}{dayWords(r.due, lang)}</span></span>
              <span className="chips noprint">
                {/* a reminder that is due: book the job's pro right from here, or find a pro for it */}
                {again ? <Link className="btn sm" href={again}>{tr('Book the pro')}</Link>
                  : due && <Link className="btn sm" href={`/search?${new URLSearchParams({ q: r.title })}`}>{tr('Find a pro')}</Link>}
                <Press action={doneReminder}><input type="hidden" name="id" value={r.id} /><button className="btn ghost sm" aria-label={`${tr('Done')}: ${r.title}`}>✓ {tr('Done')}</button></Press>
                <Press action={deleteReminder}><input type="hidden" name="id" value={r.id} /><button className="btn ghost sm" aria-label={`${tr('Remove')}: ${r.title}`}>✕</button></Press></span>
            </div>);
        })}
        {full ? <p className="note sm noprint">{tr('You have {n} open reminders, the most there can be. Mark one done or remove one to add another.', { n: REM_MAX })}</p>
          : <ActionForm action={addReminder} draft="reminder" className="card formcard noprint" okText>
              <span className="mu sm">{tr('Things a home needs once in a while: flush the water heater, change a filter, check the roof before the rain.')} {mute ? <NotesOff tr={tr} /> : tr('You get a notification on the day.')}</span>
              <div className="chips">
                <input className="inp" name="title" required minLength={2} maxLength={160} aria-label={tr('What to remind you about')} placeholder={tr('e.g. Flush the water heater')} style={{ flex: '1 1 240px' }} />
                <select className="inp" name="months" defaultValue="12" aria-label={tr('When')} style={{ width: 'auto' }}>{[[1, 'In 1 month'], [3, 'In 3 months'], [6, 'In 6 months'], [12, 'In 1 year'], [24, 'In 2 years']].map(([m, l]) => <option key={m} value={m}>{tr(String(l))}</option>)}</select>
                <button className="btn sm">+ {tr('Remind me')}</button>
              </div>
            </ActionForm>}
      </div>

      <h2 className="h3">{tr('Finished jobs')} <span className="mu sm">{(jobs ?? []).length}</span></h2>
      <HistoryFilter lang={lang} items={(jobs ?? []).map((j: any) => {
          const p = j.pro; const ps = (parts ?? []).filter((x: any) => x.booking_id === j.id); const ph = ourShots((photos ?? []) as any[]).filter((x: any) => x.booking_id === j.id);
          const bills = (invs ?? []).filter((x: any) => x.booking_id === j.id);
          const title = titleOf(j); const again = bookAgainHref(j);
          const until = warEnd(j); const warOn = Boolean(until && until >= today); const warSoon = warOn && until! <= inMonth;
          // a reminder a month before the warranty ends (when that day is still ahead and no reminder of this job is set for it)
          const warRemDay = until ? addMonths(until, -1) : null;
          // the job's other reminders (the warranty one, on its own day, does not count)
          const mine = (rems ?? []).filter((r: any) => r.booking_id === j.id);
          const remFor = (rems ?? []).some((r: any) => r.booking_id === j.id && r.due !== warRemDay);
          const warRemOn = Boolean(warOn && warRemDay && warRemDay > today && !(rems ?? []).some((r: any) => r.booking_id === j.id && r.due === warRemDay));
          const who = p?.display_name ?? j.company?.name ?? '';
          // the agreed price, or the pro's own price (said so); a price nobody named is not shown: what was paid is in the bills
          const price = namedPrice(j), unit = ownUnit(j), kind = priceKind(j); const priceLine = price == null ? '' : ` · ${priceFrom(j) && !unit ? `${tr('from')} ` : ''}${usdShort(price)}${unit ? ` ${tr(unit)}` : ''}${kind === 'own' || kind === 'shown' ? ` (${tr(ownPriceWords('client', Boolean(j.company_id), kind))})` : ''}`;
          const svc = serviceById(j.service_id ?? '');
          return { id: j.id, category: svc ? groupName(svc, lang) : null,
            year: j.done_at ? pacificParts(new Date(j.done_at)).y : null, card: (
            <article key={j.id} className="card homejob" style={{ ['--acc' as string]: p?.accent ?? '#B57A50' }}>
              <div className="homejob-head">
                {p ? <Link href={`/${p.slug}`} className="post-ava" aria-hidden tabIndex={-1}><Figure name={p.display_name} accent={p.accent ?? '#B57A50'} photo={p.photo_url} /></Link> : <span />}
                <span style={{ minWidth: 0 }}><b>{title}</b>{!j.client_confirmed_at && <> <span className="badge p">{tr('Not confirmed yet')}</span></>}<br />
                  <span className="mu xs">{addresses.length > 1 && j.address ? `📍 ${j.address} · ` : ''}{tr('Finished {date}', { date: dateLabel(j.done_at ?? j.starts_at ?? j.created_at, lang) })}{who ? ` · ${who}` : ''}{priceLine}</span>
                  {until && <><br /><span className={`xs ${warOn ? (warSoon ? 'war-soon' : 'war-on') : 'mu'}`}>🛡 {warOn ? tr('Warranty until {date}', { date: dayWords(until, lang) }) : tr('Warranty ended {date}', { date: dayWords(until, lang) })}{warSoon ? ` · ${tr('ends within a month')}` : ''}</span></>}</span>
              </div>
              {ps.length > 0 && <div className="sm">🔩 {tr('Installed')}: <span lang="en">{ps.map((x: any) => [x.brand, x.part_no, x.name].filter(Boolean).join(' ')).join('; ')}</span></div>}
              {ph.length > 0 && <div className="jobstrip">{ph.slice(0, 4).map((x: any) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer"><img src={x.url} alt="" /><small>{tr(x.kind === 'after' ? 'After' : 'Before')}</small></a>)}</div>}
              {bills.length > 0 && <div className="chips homejob-bills">{bills.map((v: any) => { const st = clientBill(v, today, lang, tr); return (
                <Link key={v.id} className="chip" href={`/invoice/${v.id}`}>🧾 {v.number} · <span className="num">{usd(Number(v.total))}</span> · <span className={`badge ${st.tone}`}>{st.text}</span></Link>); })}</div>}
              <div className="chips noprint">
                {!j.client_confirmed_at ? <Link className="btn sm" href={`/orders/${j.id}#rate`}>✓ {tr('Confirm the job')}</Link>
                  : again && <Link className="btn sm" href={again}>{tr('Book again')}</Link>}
                <Link className="btn ghost sm" href={`/orders/${j.id}`}>{tr('Order details')}</Link>
                {/* two buttons on the card; the rest (sharing, reminders) is one tap away under More */}
                {(p || mine.length > 0 || (!remFor && !full) || (warRemOn && !full) || (!j.client_confirmed_at && again)) && <details className="more-acts"><summary className="btn ghost sm">{tr('More')}</summary>
                  <div className="chips">
                    {!j.client_confirmed_at && again && <Link className="btn ghost sm" href={again}>{tr('Book again')}</Link>}
                    {/* (projects are for clients: a pro shows work in posts) */}
                    {p && !me.pro && <Link className="btn ghost sm" href={`/projects/new?pro=${p.id}`}>📸 {tr('Share a project')}</Link>}
                    {p && <ShareLink url={`/${p.slug}`} title={p.display_name} />}
                  </div>
                  {warRemOn && !full && <ActionForm action={addReminder} className="chips" style={{ alignItems: 'center' }}>
                    <input type="hidden" name="booking" value={j.id} /><input type="hidden" name="due" value={warRemDay!} />
                    <input type="hidden" name="title" value={`${tr('Warranty ends {date}', { date: dayWords(until!, lang) })}: ${title}`.slice(0, 160)} />
                    <button className="btn ghost sm wrapbtn">🛡 {tr('Remind me a month before the warranty ends')}</button></ActionForm>}
                  {!remFor && !full && <ActionForm action={addReminder} className="chips" style={{ alignItems: 'center' }}>
                    <input type="hidden" name="booking" value={j.id} /><input type="hidden" name="title" value={`${tr('Check')}: ${title}`.slice(0, 160)} />
                    <span className="mu xs">⏰ {tr('Remind me to check this')}:</span>
                    <button className="btn ghost sm" name="months" value="6">{tr('In 6 months')}</button><button className="btn ghost sm" name="months" value="12">{tr('In 1 year')}</button></ActionForm>}
                  {mine.length > 0 && <p className="okmsg xs" role="status" style={{ margin: 0 }}><a href="#reminders">⏰ {tr('Reminders')}: {mine.map((r: any) => dayWords(r.due, lang)).join(' · ')} ↑</a></p>}
                </details>}
              </div>
            </article>) };
        })} />
      {!(jobs ?? []).length && <StartHere tr={tr} what="Your finished jobs will appear here by themselves: who did the work, what was installed, the warranty and the bills." />}

      {(past ?? []).length > 0 && <>
        <h2 className="h3" style={{ marginTop: 22 }}>{tr('Jobs before NovaFides')} <span className="mu sm">{(past ?? []).length}</span></h2>
        <p className="mu sm">{tr('Jobs you confirmed for a pro you knew before. They are your record too.')}</p>
        <div className="list">{(past ?? []).map((o: any) => (
          <div key={o.id} className="card bk"><span><b>{o.job}</b><br /><span className="mu xs">{o.pro?.display_name}{o.job_year ? ` · ${o.job_year}` : ''} · <span aria-label={tr('{n} of 5 stars', { n: o.rating })}>{'★'.repeat(o.rating)}</span></span></span>
            {o.pro && <Link className="btn sm noprint" href={`/book?pro=${o.pro.slug}`}>{tr('Book again')}</Link>}</div>))}</div>
      </>}
    </div></section>
  );
}
