import { JOBS_COUNTER_MIN, showStars } from '@/lib/levels';
import Link from 'next/link';
import Figure from '@/components/Figure';
import CompareNav from '@/components/CompareNav';
import { startChat } from '@/app/messages/actions';
import { priceFor } from '@/components/ProCard';
import { serviceById, TRADES, usd, tradeLabel } from '@/lib/catalog';
import { getPro, openSlots } from '@/lib/data';
import { getLang } from '@/lib/i18n';
import { makeT, svcName } from '@/lib/i18n-core';
import { slotLabel, TZ } from '@/lib/time';
import type { Pro } from '@/lib/types';

export const metadata = { title: 'Compare pros' };
type SP = Promise<Record<string, string | undefined>>;

/** Two or three pros side by side: price, rating, checks, next free time, reply time, experience. */
export default async function Compare({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const lang = await getLang(); const tr = makeT(lang);
  const slugs = (sp.p ?? '').split(',').map((s) => s.trim()).filter((s) => /^[a-z0-9-]{2,60}$/.test(s)).slice(0, 3);
  const pros = (await Promise.all(slugs.map((s) => getPro(s)))).filter((p): p is Pro => Boolean(p));
  const svc = sp.svc ? serviceById(sp.svc) : undefined;
  const yes = (v: boolean, date?: string | null) => (v ? <span className="tchip">✓ {date ? new Date(date).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: 'short', year: 'numeric' }) : ''}</span> : <span className="mu">—</span>);
  const from = (p: Pro) => { const v = p.services.map((x) => priceFor(p, x.id) ?? 1e9); const m = v.length ? Math.min(...v) : 1e9; return m < 1e9 ? m : null; };
  // Who leads on what (audit p7). A mark only where the pros differ, so a tie gives nobody a star.
  const priceOf = (p: Pro) => (svc ? priceFor(p, svc.id) ?? null : from(p));
  const slotOf = (p: Pro) => (p.isDemo ? null : openSlots(p, 7)[0] ?? null);
  // alone: the only pro with a value still leads (the only one with free time this week is the soonest).
  const lead = (val: (p: Pro) => number | null, low: boolean, alone = false) => {
    const vs = pros.map((p) => ({ p, v: val(p) })).filter((x): x is { p: Pro; v: number } => x.v != null);
    if (alone && vs.length === 1 && pros.length > 1) return vs[0].p.id;
    if (vs.length < 2) return null;
    const best = low ? Math.min(...vs.map((x) => x.v)) : Math.max(...vs.map((x) => x.v));
    const top = vs.filter((x) => x.v === best);
    return top.length === 1 ? top[0].p.id : null;
  };
  const win = {
    price: lead(priceOf, true),
    soon: lead((p) => { const x = slotOf(p); return x ? new Date(x).getTime() : null; }, true, true),
    rating: lead((p) => (showStars(p) ? p.rating! * 1000 + p.reviewCount : null), false), // "best rated" only among pros whose stars show
    reply: lead((p) => p.responseMin || null, true),
  };
  // Hours and limits (audit p7: "visits until 5 PM", "does not do this job"): said plainly, before the client asks.
  const loc = lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US';
  const dayName = (wd: number) => new Date(Date.UTC(2024, 0, 7 + wd)).toLocaleDateString(loc, { weekday: 'short', timeZone: 'UTC' });
  const clock = (hm: string) => { const [h, m] = hm.split(':').map(Number); return new Date(Date.UTC(2024, 0, 1, h, m)).toLocaleTimeString(loc, { hour: 'numeric', minute: m ? '2-digit' : undefined, timeZone: 'UTC' }); };
  const days = (p: Pro) => [...new Set(p.availability.map((a) => a.weekday))];
  const lastHour = (p: Pro) => p.availability.reduce((z, a) => (a.end > z ? a.end : z), '');
  const daysText = (p: Pro) => {
    const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => days(p).includes(d));
    const runs: number[][] = [];
    for (const d of order) { const r = runs[runs.length - 1]; const prev = r ? [1, 2, 3, 4, 5, 6, 0].indexOf(r[r.length - 1]) : -2; if (r && [1, 2, 3, 4, 5, 6, 0].indexOf(d) === prev + 1) r.push(d); else runs.push([d]); }
    return runs.map((r) => (r.length > 2 ? `${dayName(r[0])}–${dayName(r[r.length - 1])}` : r.map(dayName).join(', '))).join(', ');
  };
  // No data → "Ask" (audit p6), not a silent dash.
  const ask = (p: Pro) => (p.isDemo ? <span className="mu">—</span> : <form action={startChat} data-nav><input type="hidden" name="pro" value={p.slug} /><button className="linkbtn xs">{tr('Ask the pro')} →</button></form>);
  const offers = (p: Pro) => !svc || p.services.some((x) => x.id === svc.id);
  const latest = pros.reduce((z, p) => (lastHour(p) > z ? lastHour(p) : z), '');
  const anyWeekend = pros.some((p) => days(p).some((d) => d === 0 || d === 6));
  const anyUrgent = pros.some((p) => p.urgent);
  const limits = (p: Pro) => {
    if (p.isDemo) return [];
    const out: string[] = [];
    if (!p.accepting) out.push(tr('Not taking new jobs now'));
    if (svc && !offers(p)) out.push(tr('Does not do this job'));
    if (p.availability.length && lastHour(p) < latest) out.push(tr('Visits until {t}', { t: clock(lastHour(p)) }));
    if (p.availability.length && anyWeekend && !days(p).some((d) => d === 0 || d === 6)) out.push(tr('No weekends'));
    if (anyUrgent && !p.urgent) out.push(tr('No urgent visits right now'));
    return out;
  };
  const star = (on: boolean) => (on ? <span className="cmp-win">★ {tr('Best here')}</span> : null);
  const nameOf = (id: string | null) => pros.find((p) => p.id === id);
  // Jobs every compared pro does: comparing one job's price is fairer than "from" prices.
  const common = pros.length > 1 ? pros[0].services.map((x) => x.id).filter((id) => pros.every((p) => p.services.some((x) => x.id === id))).slice(0, 10) : [];
  const rows: [string, (p: Pro) => React.ReactNode][] = [
    [tr('Trade'), (p) => <>{tr(tradeLabel(p))}<br /><span className="mu xs">{p.company ? p.company.name : p.businessName ?? tr('Independent')}{p.area ? ` · ${p.area}` : ''}</span>{p.unchecked && <><br /><span className="badge p">{tr('New · not checked yet')}</span></>}</>],
    [tr('Rating'), (p) => (showStars(p) ? <>★ {p.rating!.toFixed(1)} <span className="mu xs">· {tr(p.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: p.reviewCount })}</span>{star(win.rating === p.id)}</> : <span className="mu">{p.reviewCount > 0 ? tr(p.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: p.reviewCount }) : tr('No reviews yet')}</span>)],
    [svc ? svcName(svc, lang) : tr('Price'), (p) => { const v = priceOf(p); if (!offers(p)) return <span className="cmp-no">{tr('Does not do this job')}</span>; return v != null ? <><b className="num">{svc ? '≈ ' : `${tr('from')} `}{usd(v)}</b>{star(win.price === p.id)}</> : <span className="mu">{tr('In the quote')}</span>; }],
    [tr('Visit fee'), (p) => <>{usd(p.tripFee)}<br /><span className="mu xs">{tr('goes toward the job if you hire')}</span></>],
    [tr('Urgent visit'), (p) => (p.urgent ? (p.urgentFee ? `+${usd(p.urgentFee)}` : tr('No extra fee')) : <span className="mu">—</span>)],
    [tr('CSLB license'), (p) => (TRADES[p.trade].license ? yes(p.verified.license, p.checkedAt.license) : <span className="mu xs">{tr('Not required for small jobs')}</span>)],
    [tr('ID checked'), (p) => yes(p.verified.id, p.checkedAt.id)],
    [tr('Insurance checked'), (p) => yes(p.verified.insured, p.checkedAt.insured)],
    [tr('Next free time'), (p) => { const s = slotOf(p); return s ? <>{slotLabel(s, tr).join(' ')}{star(win.soon === p.id)}</> : <span className="mu">—</span>; }],
    [tr('Working hours'), (p) => (p.availability.length ? <>{daysText(p)}<br /><span className="mu xs">{`${clock(p.availability.reduce((z, a) => (a.start < z ? a.start : z), '99'))}–${clock(lastHour(p))}`}</span></> : ask(p))],
    [tr('Limits'), (p) => { const l = limits(p); return l.length ? <ul className="cmp-limits">{l.map((x) => <li key={x}>{x}</li>)}</ul> : <span className="mu xs">{tr('None compared with the others')}</span>; }],
    [tr('Usually replies'), (p) => (p.responseMin ? <>{tr('~{n} min', { n: p.responseMin })}{star(win.reply === p.id)}</> : <span className="mu">—</span>)],
    // A count that can be opened (audit p7): the jobs behind the number.
    [tr('Jobs on NovaFides'), (p) => { const n = svc ? (p.services.find((x) => x.id === svc.id)?.jobs ?? 0) : p.jobs; if (p.jobs < JOBS_COUNTER_MIN || n < 1) return '—'; return !p.isDemo ? <Link href={`/pro/${p.slug}/jobs`}>{n} →</Link> : n; }],
    [tr('Experience'), (p) => (p.years ? tr('{n} yrs', { n: p.years }) : '—')],
    [tr('Languages'), (p) => p.languages.join(', ') || '—'],
    [tr('Work photos'), (p) => p.photos.length],
  ];
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{tr('Side by side')}</div><h2>{tr('Compare pros')}</h2>
      {pros.length < 2 ? <div className="card empty">{tr('Pick 2 or 3 pros in the search with “Compare”.')} <Link href="/search">{tr('Find a pro')}</Link></div> :
      <>
      {common.length > 0 && <div className="chips cmp-svc" role="group" aria-label={tr('Compare the price for one job')}>
        <span className="mu xs">{tr('Compare the price for one job')}:</span>
        {common.map((id) => <Link key={id} className="chip" aria-pressed={svc?.id === id} href={`/compare?p=${pros.map((p) => p.slug).join(',')}&svc=${id}`}>{svcName(serviceById(id), lang)}</Link>)}
      </div>}
      {(win.price || win.soon || win.rating) && <div className="card cmp-sum">
        {win.price && <span>💵 {tr(svc ? 'Lowest price for this job' : 'Lowest starting price')}: <b>{nameOf(win.price)?.name}</b></span>}
        {win.soon && <span>🕑 {tr('Free soonest')}: <b>{nameOf(win.soon)?.name}</b></span>}
        {win.rating && <span>★ {tr('Best rated')}: <b>{nameOf(win.rating)?.name}</b></span>}
        <span className="mu xs">{tr('No single winner: pick what matters to you. Ask up to three; your request goes only to the ones you choose.')}</span>
      </div>}
      <CompareNav names={pros.map((p) => p.name)} prev={tr('Previous pro')} next={tr('Next pro')} />
      <div className="cmp-scroll" id="cmp-scroll"><table className={`cmp-table n${pros.length}`}>
        <thead><tr><th />{pros.map((p, i) => (
          <th key={p.id} data-col={i} style={{ ['--acc' as string]: p.accent }}>
            <Link href={`/${p.slug}`} className="cmp-head"><span className="cmp-fig"><Figure name={p.name} accent={p.accent} photo={p.photoUrl} /></span><b>{p.name}</b></Link>
            {p.isDemo && <span className="badge p">{tr('Demo profile')}</span>}
          </th>))}</tr></thead>
        <tbody>
          {rows.map(([label, cell]) => <tr key={label}><th scope="row" className="mu sm">{label}</th>{pros.map((p) => <td key={p.id}>{cell(p)}</td>)}</tr>)}
          <tr><th />{pros.map((p) => <td key={p.id}>{p.isDemo ? <span className="mu xs">{tr('Demo profile')}</span> : p.accepting ? <Link className="btn sm" href={`/book?pro=${p.slug}${svc && offers(p) ? `&svc=${svc.id}` : ''}`}>{tr('Request a time')}</Link> : <Link className="btn ghost sm" href={`/${p.slug}`}>{tr('Open profile')}</Link>}</td>)}</tr>
        </tbody>
      </table></div></>}
      <p className="mu xs" style={{ marginTop: 12 }}>{tr('Checks show what NovaFides looked at on the date shown; they are not a guarantee.')}</p>
    </div></section>
  );
}
