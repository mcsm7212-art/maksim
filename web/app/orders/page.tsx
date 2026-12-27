import Link from 'next/link';
import { redirect } from 'next/navigation';
import Figure from '@/components/Figure';
import StartHere from '@/components/StartHere';
import { getMe } from '@/lib/auth';
import { getLang, getT } from '@/lib/i18n';
import { jobName } from '@/lib/job-name';
import { stepsOf } from '@/lib/asked-at';
import { ownOrders, ownReports } from '@/lib/order-count';
import { clientBill } from '@/lib/invoices';
import { HIDDEN_AMOUNT, usd, usdShort } from '@/lib/money';
import { moneyHidden } from '@/lib/money-view';
import { namedPrice, noPriceWords, ownPriceWords, ownUnit, priceFrom, priceKind, quoteWaits } from '@/lib/order-price';
import AutoRefresh from '@/components/AutoRefresh';
import MoneyToggle from '@/components/MoneyToggle';
import { ANSWER_HOURS, bookAgainHref, clientGone, orderEnd, orderPhrase, visitUnclosed, type OrderRole } from '@/lib/orders';
import { agreedLength, lengthWords, visitDays } from '@/lib/visit-length';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { inlineSlot, pacificToday, prefLabel, slotLabel } from '@/lib/time';
import { wishedDay } from '@/lib/office';
import { shownName } from '@/lib/shown-name';
import { navKind } from '@/lib/mode';
import { waitFor } from '@/lib/wait';

/** A working pro reaches this page from the "Requests" tab: the page and the browser tab say the same. */
export async function generateMetadata() { return { title: (await getT())((await navKind(await getMe())) === 'pro' ? 'Requests' : 'Orders') }; }
export const dynamic = 'force-dynamic';
/** The history shows this many finished orders a page; "Show older orders" opens the next page (a busy pro's history
 *  can be thousands of jobs: each page is its own small read, below the database's 1,000-row answer limit). */
const PAST_STEP = 60;

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Orders({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const tr = await getT(); const lang = await getLang();
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr('Orders')}</h1><p className="mu">{tr('Demo mode: nothing was saved. Connect the database to accept real sign-ups.')}</p></div></section>;
  const me = await getMe(); if (!me) redirect('/login?next=/orders');
  const sb = await supabaseServer();
  await sb.rpc('auto_confirm_done');
  const page = Math.min(1000, Math.max(0, Math.floor(Number((await searchParams).page) || 0)));
  const from = page * PAST_STEP;
  const own = ownOrders(me);
  const COLS = 'id, client_id, client_name, pro_name, company_name, pro_id, company_id, service_id, own_job, ref_photo_id, status, starts_at, day_pref, hours, price_estimate, price_usual, price_whole, price_by, quote_id, client_confirmed_at, created_at, photo:pro_photos!bookings_ref_photo_id_fkey(title, price), pro:pros!bookings_pro_id_fkey(display_name, slug, photo_url, accent), company:companies(name, slug), quote:quotes!bookings_quote_fk(title, hours), quotes!quotes_booking_id_fkey(status, valid_until)';
  // Open orders always load in full (an old open job never drops off behind a long history); the history shows the latest,
  // and older ones a tap away (one more row tells whether there are more).
  const openAll = async () => {
    const out: any[] = [];
    for (let a = 0; a < 20000; a += 1000) {
      const { data, error } = await sb.from('bookings').select(COLS).or(own).or('status.not.in.(cancelled,done),and(status.eq.done,client_confirmed_at.is.null)').order('created_at', { ascending: false }).order('id').range(a, a + 999);
      if (error) return { list: out, failed: true };
      out.push(...(data ?? [])); if ((data ?? []).length < 1000) break;
    }
    return { list: out, failed: false };
  };
  const all = () => sb.from('bookings').select('id', { count: 'exact', head: true }).or(own);
  const [openRes, { data: past, error: pastErr }, done, off, reports] = await Promise.all([
    page === 0 ? openAll() : Promise.resolve({ list: [] as any[], failed: false }),
    sb.from('bookings').select(COLS).or(own).or('status.eq.cancelled,and(status.eq.done,client_confirmed_at.not.is.null)').order('created_at', { ascending: false }).order('id').range(from, from + PAST_STEP),
    // the numbers beside "Finished" and "Cancelled" count the whole history, not the page of it below
    all().eq('status', 'done').not('client_confirmed_at', 'is', null), all().eq('status', 'cancelled'),
    page === 0 ? ownReports(me) : [],
  ]);
  const morePast = (past ?? []).length > PAST_STEP;
  const rows = [...openRes.list, ...(past ?? []).slice(0, PAST_STEP)] as any[];
  // The bills the client got for the orders on this page (sent or paid; a draft is the pro's own) and the ones they rated:
  // the next step of each card. Read for these orders only, a hundred at a time, so no long history crowds them out.
  const mine = rows.filter((b) => b.client_id === me.id).map((b) => b.id as string);
  const parts: string[][] = []; for (let i = 0; i < mine.length; i += 100) parts.push(mine.slice(i, i + 100));
  const got = await Promise.all(parts.map((ids) => Promise.all([
    sb.from('invoices').select('id, booking_id, number, status, total, issued_at, due_days, client_paid_at, created_at').eq('client_id', me.id).in('status', ['sent', 'paid']).in('booking_id', ids).order('created_at'),
    sb.from('reviews').select('booking_id').eq('client_id', me.id).in('booking_id', ids),
  ])));
  const invs = got.flatMap(([v]) => v.data ?? []); const revs = got.flatMap(([, r]) => r.data ?? []), revsKnown = got.every(([, r]) => !r.error);
  // How each cancelled order ended (declined, not confirmed in time, did not take place), and since when a request waits:
  // from the orders' records, so the list says what the order's own page says.
  const steps = await stepsOf(sb, rows.filter((b) => ['cancelled', 'requested'].includes(b.status)).map((b) => b.id as string), ['status', 'expired', 'created', 'rescheduled', 'time_set']);
  const stepsBy = new Map<string, typeof steps>(); for (const e of [...steps].reverse()) stepsBy.set(e.booking_id, [...(stepsBy.get(e.booking_id) ?? []), e]);
  for (const b of rows) { const ev = stepsBy.get(b.id) ?? []; b.end = orderEnd(b.status, ev); b.asked_at = ev.filter((e) => ['created', 'rescheduled', 'time_set'].includes(e.type)).pop()?.created_at ?? b.created_at; }
  // How long a job takes for its client, as on the order's own page: only where the accepted quote says more than the calendar keeps.
  const longer = rows.filter((b) => b.client_id === me.id && b.starts_at && b.status !== 'cancelled' && agreedLength(b.hours, b.quote?.hours) !== (b.hours ?? null));
  const lengths = await stepsOf(sb, longer.map((b) => b.id as string), ['visit_hours', 'quote_accepted']); for (const b of longer) b.takes = agreedLength(b.hours, b.quote?.hours, lengths.filter((e) => e.booking_id === b.id));
  const failed = openRes.failed || Boolean(pastErr) || got.some(([v, r]) => Boolean(v.error || r.error));
  const today = pacificToday();
  const billsOf = (id: string) => (invs ?? []).filter((v: any) => v.booking_id === id);
  const rated = new Set((revs ?? []).map((r: any) => r.booking_id as string));
  const roleOf = (b: any): OrderRole => (b.client_id === me.id ? 'client' : b.pro_id === me.id ? 'pro' : 'office');
  // a quote without an answer waits for the client too (clientActCount counts the same)
  const quoted = (b: any) => roleOf(b) === 'client' && !['done', 'cancelled'].includes(b.status) && quoteWaits(b.quotes, today);
  const acts = (b: any) => orderPhrase(b, roleOf(b)).tone === 'act' || quoted(b);
  // How many there are in all; null, and no number stands there, when the database did not say it: this page of them is not all of them.
  const inAll = (c: { count: number | null; error: unknown }, here: number) => (c.error || c.count == null ? null : Math.max(c.count, here));
  // (a client who has closed the account confirms nothing any more: the job is over)
  const over = (b: any) => b.status === 'done' && Boolean(b.client_confirmed_at || (roleOf(b) !== 'client' && clientGone(b)));
  const finished = rows.filter(over);
  const groups = [
    // what waits for me, the longest wait first
    { key: 'act', title: 'Needs your action', list: rows.filter(acts).sort((a, b) => a.created_at.localeCompare(b.created_at)) },
    { key: 'now', title: 'In progress', list: rows.filter((b) => !acts(b) && ['wait', 'ok'].includes(orderPhrase(b, roleOf(b)).tone) && !over(b)) },
    { key: 'done', title: 'Finished', list: finished, n: inAll(done, finished.length) },
  ].map((g) => ({ n: openRes.failed ? null : g.list.length, ...g })) as { key: string; title: string; list: any[]; n: number | null }[];
  const cancelled = rows.filter((b) => b.status === 'cancelled'), offN = inAll(off, cancelled.length);
  // The client's one next step on a card, as a button: confirm the job, pay the bill, rate the work, or book again.
  const nextStep = (b: any): { href: string; label: string } | null => {
    if (b.status === 'needs_time') return { href: `/orders/${b.id}`, label: 'Pick a time' };
    if (visitUnclosed(b)) return orderPhrase(b, 'client').tone === 'act' ? { href: `/orders/${b.id}#how`, label: 'Say how it went' } : null;
    if (quoted(b)) return { href: `/orders/${b.id}#quote`, label: 'See the quote' };
    if (b.status === 'done' && !b.client_confirmed_at) return { href: `/orders/${b.id}#rate`, label: '✓ Confirm the job' };
    const unpaid = billsOf(b.id).find((v: any) => v.status === 'sent' && !v.client_paid_at && Number(v.total) > 0); // (a bill of $0 asks for nothing)
    if (unpaid) return { href: `/invoice/${unpaid.id}`, label: 'Pay the bill' };
    if (b.status !== 'done') return null;
    if (b.pro && revsKnown && !rated.has(b.id)) return { href: `/orders/${b.id}#rate`, label: '★ Rate the work' };
    const again = bookAgainHref(b);
    return again ? { href: again, label: 'Book again' } : null;
  };
  // "Hide amounts" (kept on this device): the prices of my own work, not those of what I ordered myself
  const hides = await moneyHidden(), dots = hides && rows.some((b) => roleOf(b) !== 'client' && b.status !== 'cancelled' && namedPrice(b) != null);
  const card = (b: any, off = false) => {
    const role = roleOf(b); const ph = orderPhrase(b, role);
    const pro = b.pro?.display_name ?? b.pro_name ?? '', who = pro || (b.company?.name ?? b.company_name ?? ''); // (the name of a page that was stopped stays on its orders)
    const bills = role === 'client' ? billsOf(b.id) : [];
    const step = role === 'client' ? (off ? null : nextStep(b)) : visitUnclosed(b) ? { href: `/orders/${b.id}#how`, label: 'Say how it went' } : null;
    // every finished job of the client can be booked again from its card, also while it still waits for a rating or a
    // payment; and one that came to nothing, with another time
    const again = role === 'client' && ['done', 'cancelled'].includes(b.status) && step?.label !== 'Book again' ? bookAgainHref(b) : null;
    // The number only when somebody named it (a quote, or the pro's own price, said so); else one line on where the price
    // comes from, while the job is open.
    const long = b.takes ?? b.hours;
    const price = off ? null : namedPrice(b); const noPrice = off ? '' : noPriceWords(b, role, quoteWaits(b.quotes, today), visitUnclosed(b)); const unit = off ? null : ownUnit(b), kind = priceKind(b);
    return (
      <div key={b.id} className={`card bk ocard${role === 'client' ? ' has-ava' : ''}`}>
        {role === 'client' && <span className="ocard-ava" aria-hidden><Figure name={who || '?'} accent={b.pro?.accent ?? '#B57A50'} photo={b.pro?.photo_url ?? null} /></span>}
        <span style={{ minWidth: 0 }}><span className={`ostatus ${ph.tone}`} style={{ fontSize: 14 }}>{tr(ph.text)}</span><br />
          <Link href={`/orders/${b.id}`} className="ocard-link"><b>{jobName(b, lang, tr('Estimate visit'))}</b></Link>
          <span className="mu sm"> · {role === 'client' ? who || tr('Your pro') : shownName(b.client_name, tr, 'Client')}{role === 'office' && pro ? ` · ${tr('Tech:')} ${pro}` : ''}{b.starts_at ? ` · ${slotLabel(b.starts_at, tr).join(' ')}` : b.status === 'assigning' && b.day_pref ? ` · ${tr('Preferred')}: ${role === 'client' ? prefLabel(b.day_pref, b.created_at, tr) : wishedDay(b, tr, lang)}` : ''}{b.starts_at && !off && visitDays(long) > 1 ? ` · ${tr('about {time}', { time: lengthWords(long, lang) })}` : ''}</span>
          {noPrice && <><br /><span className="mu xs">{tr(noPrice)}</span></>}
          {bills.map((v: any) => { const st = clientBill(v, today, lang, tr); return <span key={v.id} className="obill sm">🧾 {tr('Bill')} <span className="num">{usd(Number(v.total))}</span> <span className={`badge ${st.tone}`}>{st.tone === 'e' ? '⚠ ' : ''}{st.text}</span></span>; })}
          {role !== 'client' && b.status === 'requested' && ph.tone === 'act' && <><br /><span className="wait-badge xs">⏰ {tr('waiting {t}', { t: waitFor(b.asked_at, tr) })}</span>{role === 'pro' && !b.company_id && !b.quote_id && <span className="mu xs"> · {tr('sent only to you · free')}</span>}</>}</span>
        {(price != null || step || again) && <span className="ocard-end">
          {price != null && <span className="ocard-sum"><b className="num" style={{ fontSize: 22 }}>{priceFrom(b) && !unit && <small className="mu sm">{tr('from')} </small>}{hides && role !== 'client' ? HIDDEN_AMOUNT : usdShort(price)}{unit && <small className="mu sm"> {tr(unit)}</small>}</b>{(kind === 'own' || kind === 'shown') && <small className="mu xs">{tr(ownPriceWords(role, Boolean(b.company_id), kind))}</small>}</span>}
          {(step || again) && <span className="ocard-btns">
            {step && <Link className={`btn sm${step.label === 'Book again' ? ' ghost' : ''}`} href={step.href}>{tr(step.label)}</Link>}
            {again && <Link className="btn ghost sm" href={again}>{tr('Book again')}</Link>}</span>}
        </span>}
      </div>);
  };
  const kind = await navKind(me); const client = kind !== 'pro';
  const firm = kind === 'pro' && me.pro?.company_id ? me.companies.find((c) => c.id === me.pro!.company_id) ?? null : null; // (a technician: the office gives the visits)
  const hasBills = (invs ?? []).length > 0;
  const none = !reports.length && groups.every((g) => !g.list.length); // nothing at all, or only what was cancelled
  const homeJobs = rows.some((b) => b.client_id === me.id && b.status === 'done');
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{tr('What was agreed, when, and what is next')}</div>
      {/* a working pro reaches this page from the "Requests" tab: the page says the same */}
      <h1 className="pt">{tr(client ? 'Orders' : 'Requests')}</h1>
      {dots && <div className="chips" style={{ marginBottom: 14 }}><MoneyToggle hidden tr={tr} /></div>}
      {(homeJobs || hasBills) && <p className="sm orders-links">
        {homeJobs && <span><Link href="/my-home">🏠 {tr('My home')}</Link> <span className="mu xs">· {tr('finished jobs, installed parts and warranties')}</span></span>}
        {hasBills && <span><Link href="/account/bills">🧾 {tr('My bills')}</Link> <span className="mu xs">· {tr('what is due and what is paid')}</span></span>}</p>}
      {failed && <p className="err sm" role="alert">{tr('Some orders could not be loaded. Reload the page.')}</p>}
      {!rows.length && page > 0 && !failed && <div className="card empty">{tr('No older orders.')} <Link href="/orders">{tr('Orders')}</Link></div>}
      {/* an empty list says what comes here for this person: a client's orders, a pro's requests, a company's jobs */}
      {none && page === 0 && !failed && (kind === 'company'
        ? <div className="card empty">{tr(rows.length ? 'No open jobs now. A client’s request to your company comes here and to the office.' : 'No jobs yet. A client’s request to your company comes here and to the office.')} <Link href="/business">{tr('Open the office')} →</Link></div>
        : firm ? <div className="card empty">{tr(rows.length ? 'No open visits now.' : 'No visits yet.')} {tr('The office of {company} gives them to you, or a client asks for one on your page. You get a notification each time.', { company: firm.name })} <Link href={`/pro/${me.pro!.slug}`}>{tr('See your page')} →</Link></div>
        : kind === 'pro' ? <div className="card empty">{tr(rows.length ? 'No open requests now. A client sends one from your page: you confirm the time here.' : 'No requests yet. A client sends one from your page: you confirm the time here.')} <Link href={me.pro ? `/pro/${me.pro.slug}` : '/account'}>{tr('See your page')} →</Link></div>
        : <StartHere tr={tr} what={rows.length ? 'You have no open orders now. Start by finding a pro for your job.' : 'Your orders will appear here: each visit with its time, price, steps and bill. Start by finding a pro for your job.'} />)}
      {/* the other side wrote about a problem: my answer has a time (/rules), whatever became of the order */}
      {reports.length > 0 && <div id="reports" style={{ marginBottom: 20, scrollMarginTop: 80 }}>
        <h2 className="h3">{tr('Problem reports to answer')} <span className="mu sm">({reports.length})</span></h2>
        <div className="list">{reports.map((r) => { const b = r.booking as any, until = new Date(r.created_at).getTime() + ANSWER_HOURS * 36e5, href = `/orders/${r.booking_id}#problem-${r.id}`; return (
          <div key={r.id} className="card bk ocard">
            <span style={{ minWidth: 0 }}><span className="ostatus act" style={{ fontSize: 14 }}>{until > Date.now() ? tr('Answer by {time}', { time: inlineSlot(new Date(until).toISOString(), tr, lang) }) : tr('The 48 hours have passed. You can still answer.')}</span><br />
              <Link href={href} className="ocard-link"><b>{jobName(b, lang, tr('Estimate visit'))}</b></Link>
              <span className="mu sm"> · {b.client_id === me.id ? b.pro_name ?? b.company_name ?? tr('Your pro') : shownName(b.client_name, tr, 'Client')}</span></span>
            <span className="ocard-end"><span className="ocard-btns"><Link className="btn sm" href={href}>{tr('Answer')}</Link></span></span>
          </div>); })}</div>
      </div>}
      {groups.map((g) => g.list.length > 0 && (
        <div key={g.key} style={{ marginBottom: 20 }}>
          <h2 className="h3">{tr(g.title)}{g.n != null && <> <span className="mu sm">({g.n})</span></>}</h2>
          <div className="list">{g.list.map((b) => card(b))}</div>
        </div>))}
      {/* cancelled orders stay apart from the finished work, folded, without a big price */}
      {cancelled.length > 0 && <details className="ogroup-off" style={{ marginBottom: 20 }}>
        <summary><h2 className="h3">{tr('Cancelled orders')}{offN != null && <> <span className="mu sm">({offN})</span></>}</h2></summary>
        <div className="list">{cancelled.map((b) => card(b, true))}</div>
      </details>}
      {(morePast || page > 0) && <p className="chips">{page > 0 && <Link className="btn ghost sm" href={page === 1 ? '/orders' : `/orders?page=${page - 1}`}>← {tr('Newer orders')}</Link>}
        {morePast && <Link className="btn ghost sm" href={`/orders?page=${page + 1}`}>{tr('Show older orders')} →</Link>}</p>}
      <AutoRefresh seconds={0} calm />
    </div></section>
  );
}
