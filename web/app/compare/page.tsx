import { JOB_DANGER } from '@/lib/job-danger';
import StepHint from '@/components/guide/StepHint';
import { guideKey } from '@/lib/guide-context';
import { GuideReview } from '@/components/guide/GuideReview';
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import { JOBS_COUNTER_MIN, showStars } from '@/lib/levels';
import Link from 'next/link';
import Figure from '@/components/Figure';
import CompareNav from '@/components/CompareNav';
import { CompareGone } from '@/components/CompareToggle';
import LicenseTag from '@/components/LicenseTag';
import Press from '@/components/Press';
import { openChat } from '@/app/messages/actions';
import { atLeast, jobPrice, lowestOffer, proPrice } from '@/components/ProCard';
import { minBars } from '@/lib/pro-price';
import { canAsk } from '@/lib/ask-who';
import { getMe } from '@/lib/auth';
import { canTakeJob, priceUnit, serviceById, usd, tradeLabel } from '@/lib/catalog';
import { getPro, openSlots, resolveHandle } from '@/lib/data';
import { showDemo } from '@/lib/demo-view';
import { getLang } from '@/lib/i18n';
import { placeForLink } from '@/lib/loc';
import { listSaves } from '@/lib/list-saves';
import { replyTime } from '@/lib/reply-time';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { amPm, monthLabel, slotLabel, TZ } from '@/lib/time';
import type { Pro } from '@/lib/types';
import { INSURANCE } from '@/lib/insurance';

export async function generateMetadata() { return { title: makeT(await getLang())('Compare pros') }; }
type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** Two or three pros side by side: price, rating, checks, next free time, reply time, experience. */
export default async function Compare({ searchParams }: { searchParams: SP }) {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/compare" />;
  const sp = await searchParams; const lang = await getLang(); const tr = makeT(lang);
  // Old addresses of renamed pros still open (as their profile does); the same pro twice counts once.
  const asked = one(sp.p).split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^[a-z0-9-]{2,80}$/.test(s)).slice(0, 6);
  const now = await Promise.all(asked.map((s) => resolveHandle(s))); const slugs = [...new Set(now.filter((s): s is string => Boolean(s)))];
  // Demo profiles are compared only by people who opened the demo (as in search), never in a shared link to a client.
  const [demoOk, me, saves] = await Promise.all([showDemo(), getMe(), listSaves()]);
  // A paused pro who chose to be hidden while paused stays hidden here too (as in search), also in an old shared link.
  // A saved comparison can outlive a profile, or a decision to hide or block somebody. Apply the same exclusions as search.
  const open = (await Promise.all(slugs.map((s) => getPro(s)))).filter((p): p is Pro => Boolean(p) && !p!.closed && saves.get(p!.id) !== 'hidden' && (!p!.isDemo || demoOk) && (p!.accepting || !p!.hidePaused)), pros = open.slice(0, 3);
  // Picked, but not in the lists now (left, hidden, stopped): the page says so and takes them out of the picks of this browser.
  const gone = asked.filter((_, i) => !now[i] || !open.some((p) => p.slug === now[i]));
  const svc = one(sp.svc) ? serviceById(one(sp.svc)) : undefined;
  const houseKey = guideKey(svc?.id, sp.h);
  const context: Record<string, string> = houseKey ? { h: houseKey } : {};
  const suffix = houseKey ? `&h=${encodeURIComponent(houseKey)}` : '';
  const city = sp.loc ? placeForLink(sp.loc) : '';
  const place: Record<string, string> = city ? { loc: city } : {};
  const where = city ? `&loc=${encodeURIComponent(city)}` : '';
  const yes = (v: boolean, date?: string | null) => (v ? <span className="tchip">✓ {date ? monthLabel(date, lang) : ''}</span> : <span className="mu">{tr('No')}</span>);
  // The job is one the pro offers and may take (a permit job or one of $1,000 or more needs a CSLB license, as in search).
  const does = (p: Pro) => !svc || p.services.some((x) => x.id === svc.id);
  // A smallest job of $1,000 or more without a license: every job needs one, so the pro takes none (as on the booking page).
  const profile = (p: Pro) => {
    const params = new URLSearchParams({ ...(svc && offers(p) ? { svc: svc.id, ...context } : {}), ...place });
    return `/pro/${p.slug}${params.size ? `?${params}` : ''}`;
  };
  const big = (p: Pro) => p.trade !== 'handyman' && Boolean(p.license);
  const offers = (p: Pro) => (svc ? does(p) && canTakeJob(p, svc, jobPrice(p, svc.id)) : !minBars(p));
  // Only prices the pros set themselves, by the rule of their card and page: the price of the job, else the lowest one of
  // all their jobs, own ones too, with its name; never under their smallest job (`set`: as they set it), and a price per
  // hour or per piece stays one. A pro without a price: "Price on request".
  type Shown = { price: number; set: number; per: string | null; name: string | null; own: boolean };
  const priceInfo = (p: Pro): Shown | null => {
    if (!svc) { const o = lowestOffer(p, lang); return o && { price: o.price, set: o.set, per: o.per, name: o.name, own: o.own != null }; }
    const set = offers(p) ? proPrice(p, svc.id) : null; return set == null ? null : { price: atLeast(p, set, svc.id)!, set, per: priceUnit(svc), name: null, own: false };
  };
  // Who leads on what (audit p7). A mark only where the pros differ, so a tie gives nobody a star. Only pros who can
  // take the job lead on anything (a pro who does not do it, or may not take it, never wins "Free soonest" or "Best
  // rated" for it), and the price compared is what the client would really pay: a $150 price from a pro whose smallest
  // job is $500 is $500.
  // A paused pro leads on nothing (they take no job now).
  const can = (p: Pro) => !p.isDemo && p.accepting && offers(p);
  const priceOf = (p: Pro) => (svc ? priceInfo(p)?.price ?? null : null); // without a job the lowest prices are of different jobs: nobody leads
  const slotOf = (p: Pro) => (p.isDemo ? null : openSlots(p, 7)[0] ?? null);
  // alone: the only pro with a value still leads (the only one with free time this week is the soonest).
  const lead = (val: (p: Pro) => number | null, low: boolean, alone = false) => {
    const vs = pros.filter(can).map((p) => ({ p, v: val(p) })).filter((x): x is { p: Pro; v: number } => x.v != null);
    if (alone && vs.length === 1 && pros.length > 1) return vs[0].p.id;
    if (vs.length < 2) return null;
    const best = low ? Math.min(...vs.map((x) => x.v)) : Math.max(...vs.map((x) => x.v));
    const top = vs.filter((x) => x.v === best);
    return top.length === 1 ? top[0].p.id : null;
  };
  const win = {
    price: lead(priceOf, true),
    // Not while another pro's booked times could not be read: they might be free sooner.
    soon: pros.some((p) => can(p) && p.busyUnknown) ? null : lead((p) => { const x = slotOf(p); return x ? new Date(x).getTime() : null; }, true, true),
    // "Best rated" only among pros whose stars show: the higher average exactly as shown (one decimal, the same rounding
    // as the label: 4.85 shows 4.8 and counts as 4.8), the count only on a tie.
    rating: lead((p) => (showStars(p) ? Math.round(Number(p.rating!.toFixed(1)) * 10) * 1e6 + p.reviewCount : null), false),
    reply: lead((p) => p.responseMin || null, true),
  };
  // Hours and limits (audit p7: "visits until 5 PM", "does not do this job"): said plainly, before the client asks.
  const loc = lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US';
  const dayName = (wd: number) => new Date(Date.UTC(2024, 0, 7 + wd)).toLocaleDateString(loc, { weekday: 'short', timeZone: 'UTC' });
  const clock = (hm: string) => { const [h, m] = hm.split(':').map(Number); return amPm(new Date(Date.UTC(2024, 0, 1, h, m)).toLocaleTimeString(loc, { hour: 'numeric', minute: m ? '2-digit' : undefined, timeZone: 'UTC' })); };
  const days = (p: Pro) => [...new Set(p.availability.map((a) => a.weekday))];
  const lastHour = (p: Pro) => p.availability.reduce((z, a) => (a.end > z ? a.end : z), '');
  const WEEK = [1, 2, 3, 4, 5, 6, 0];
  const daysText = (list: number[]) => {
    const runs: number[][] = [];
    for (const d of WEEK.filter((x) => list.includes(x))) { const r = runs[runs.length - 1]; if (r && WEEK.indexOf(d) === WEEK.indexOf(r[r.length - 1]) + 1) r.push(d); else runs.push([d]); }
    return runs.map((r) => (r.length > 2 ? `${dayName(r[0])}–${dayName(r[r.length - 1])}` : r.map(dayName).join(', '))).join(', ');
  };
  // Days with the same hours go together: "Mon 8 AM–12 PM, Fri 2–6 PM" never reads as "Mon, Fri 8 AM–6 PM".
  const hoursLines = (p: Pro) => {
    const byDay = new Map<number, string>();
    for (const d of days(p)) byDay.set(d, p.availability.filter((a) => a.weekday === d).sort((a, b) => a.start.localeCompare(b.start)).map((a) => `${clock(a.start)}–${clock(a.end)}`).join(', '));
    const groups = new Map<string, number[]>();
    for (const d of WEEK) { const h = byDay.get(d); if (h) groups.set(h, [...(groups.get(h) ?? []), d]); }
    return [...groups].map(([h, ds]) => `${daysText(ds)} ${h}`);
  };
  // No data → "Ask" (audit p6), not a silent dash.
  const ask = (p: Pro) => (p.isDemo ? <span className="mu xs">{tr('Demo profile')}</span> : <Press action={openChat} nav className="xs"><input type="hidden" name="pro" value={p.slug} /><button className="linkbtn xs">{tr('Ask the pro')} →</button></Press>);
  const cant = (p: Pro) => (does(p) ? tr('Needs a CSLB license') : tr('Does not do this job'));
  const latest = pros.reduce((z, p) => (lastHour(p) > z ? lastHour(p) : z), '');
  const anyWeekend = pros.some((p) => days(p).some((d) => d === 0 || d === 6));
  const anyUrgent = pros.some((p) => p.urgent);
  const limits = (p: Pro) => {
    if (p.isDemo) return [];
    const out: string[] = [];
    if (!p.accepting) out.push(tr('Not taking new jobs now'));
    if (!offers(p)) out.push(cant(p));
    if (!big(p)) out.push(tr('Jobs under $1,000'));
    if (p.availability.length && lastHour(p) < latest) out.push(tr('Visits until {t}', { t: clock(lastHour(p)) }));
    if (p.availability.length && anyWeekend && !days(p).some((d) => d === 0 || d === 6)) out.push(tr('No weekends'));
    if (anyUrgent && !p.urgent) out.push(tr('No urgent visits right now'));
    return out;
  };
  const star = (on: boolean) => (on ? <span className="cmp-win">★ {tr('Best here')}</span> : null);
  const nameOf = (id: string | null) => pros.find((p) => p.id === id);
  // Jobs every compared pro does: comparing one job's price is fairer than "from" prices.
  // Only jobs each of them may take too (a permit job or one of $1,000 or more needs a license).
  const common = pros.length > 1 ? pros[0].services.map((x) => x.id).filter((id) => { const s = serviceById(id); return Boolean(s) && pros.every((p) => p.services.some((x) => x.id === id) && canTakeJob(p, s!, jobPrice(p, id))); }).slice(0, 10) : [];
  // All of them at once (/ask): with those ticked who would get the request there, when there are two or three of them.
  const several = pros.filter((p) => canAsk(p, svc ?? null) && offers(p) && p.id !== me?.id);
  const oneTrade = svc?.trade ?? (several.every((p) => p.trade === several[0].trade && p.trade !== 'other') ? several[0]?.trade : null) ?? 'all';
  const rows: [string, (p: Pro) => React.ReactNode][] = [
    [tr('Trade'), (p) => <>{tr(tradeLabel(p))}<br /><span className="mu xs">{p.company ? p.company.name : p.inCompany ? tr('Technician at a company') : p.businessName ?? tr('Independent')}{p.area ? ` · ${p.area}` : ''}</span>{p.unchecked && <><br /><span className="badge p">{tr('New · not checked yet')}</span></>}</>],
    [tr('Rating'), (p) => (showStars(p) ? <>★ {p.rating!.toFixed(1)} <span className="mu xs">· {tr(p.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: p.reviewCount })}</span>{star(win.rating === p.id)}</> : <span className="mu">{p.reviewCount > 0 ? tr(p.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: p.reviewCount }) : tr('No reviews yet')}</span>)],
    [svc ? svcName(svc, lang) : tr('Price'), (p) => { const v = priceInfo(p); if (!offers(p)) return <span className="cmp-no">{cant(p)}</span>;
      return <>{v ? <><b className="num">{svc ? '' : `${tr('from')} `}{usd(v.price)}</b>{v.per && ` ${tr(v.per)}`}{v.name && <span className="mu xs"> · {v.own ? <span lang="en">{v.name}</span> : v.name}</span>}</> : <span className="mu">{tr('Price on request')}</span>}
        {p.minJob != null && p.minJob > (v?.set ?? 0) && <><br /><span className="mu xs">{tr('Takes jobs from {sum}', { sum: usd(p.minJob) })}</span></>}{star(win.price === p.id)}</>; }],
    [tr('Visit fee'), (p) => (p.tripFee == null ? ask(p) : p.tripFee > 0 ? <>{usd(p.tripFee)}<br /><span className="mu xs">{tr('goes toward the job if you hire')}</span></> : <>{tr('No visit fee.')}</>)],
    [tr('Urgent visit'), (p) => (p.urgent ? (p.urgentFee ? `+${usd(p.urgentFee)}` : tr('No extra fee')) : <span className="mu xs">{tr('No urgent visits right now')}</span>)],
    // The license the pro works under, in the words of the card and with the number: a technician's comes from the checked
    // company. Without one the cell says why, and that only small jobs may be taken.
    [tr('CSLB license'), (p) => p.isDemo ? tr('Demo profile') : <><LicenseTag license={p.license} state={p.licenseState} tr={tr} company={p.licenseFrom === 'company'} className="cmp-lic" />{p.licenseFrom === 'own' && p.verified.license && p.checkedAt.license && <> {yes(true, p.checkedAt.license)}</>}</>],
    [tr('ID checked'), (p) => p.isDemo ? tr('Demo profile') : yes(p.verified.id, p.checkedAt.id)],
    // Insurance is named by its kind (California), with the month it was seen; without a kind recorded, none is claimed.
    [tr('Insurance'), (p) => p.isDemo ? tr('Demo profile') : (p.verified.insured && p.insuranceKind ? <span className="tchip">✓ {tr(INSURANCE[p.insuranceKind].chip)}{p.checkedAt.insured ? ` · ${monthLabel(p.checkedAt.insured, lang)}` : ''}</span> : yes(false))],
    [tr('Next free time'), (p) => { if (!offers(p)) return <span className="mu xs">{cant(p)}</span>; if (p.busyUnknown && p.accepting && !p.isDemo) return <span className="mu xs">{tr('Open times could not be checked: ask the pro')}</span>; const s = slotOf(p); return s ? <>{slotLabel(s, tr).join(' ')}{star(win.soon === p.id)}</> : <span className="mu xs">{tr(p.isDemo ? 'Demo profile' : !p.accepting ? 'Not taking jobs now' : 'No open time this week')}</span>; }],
    [tr('Working hours'), (p) => (p.availability.length ? <>{hoursLines(p).map((l, i) => <span key={l} className={i ? 'mu xs' : undefined} style={{ display: 'block' }}>{l}</span>)}</> : ask(p))],
    [tr('Limits'), (p) => { const l = limits(p); return l.length ? <ul className="cmp-limits">{l.map((x) => <li key={x}>{x}</li>)}</ul> : <span className="mu xs">{tr('None compared with the others')}</span>; }],
    [tr('Usually replies'), (p) => (p.responseMin ? <>~{replyTime(p.responseMin, tr, lang)}{star(win.reply === p.id)}</> : <span className="mu xs">{tr('No reply time yet')}</span>)],
    // A count that can be opened (audit p7): the jobs behind the number.
    [tr('Jobs on NovaFides'), (p) => { const n = svc ? (p.services.find((x) => x.id === svc.id)?.jobs ?? 0) : p.jobs; if (p.jobs < JOBS_COUNTER_MIN) return <span className="mu xs">{tr('Fewer than {n}', { n: JOBS_COUNTER_MIN })}</span>; if (n < 1) return <span className="mu xs">{tr('None yet')}</span>; return !p.isDemo ? <Link href={`/pro/${p.slug}/jobs`}>{n} →</Link> : n; }],
    [tr('Experience'), (p) => (p.years ? nForm(p.years, lang, FORMS.yrs) : <span className="mu xs">{tr('Not given')}</span>)],
    [tr('Languages'), (p) => p.languages.map((l) => tr(l)).join(', ') || <span className="mu xs">{tr('Not given')}</span>],
    [tr('Work photos'), (p) => p.photos.length],
  ];
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{tr('Side by side')}</div><h1 className="pt">{tr('Compare pros')}{svc ? `: ${svcName(svc, lang)}` : ''}</h1>
      {gone.length > 0 && <CompareGone slugs={gone} />}
      {!JOB_DANGER[svc?.id ?? ''] && <StepHint lang={lang} step={pros.length < 2 ? 'shortlist' : svc && pros.every(offers) ? 'compare' : common.length ? 'sameJob' : 'compareJobs'} />}
      {svc && houseKey && <GuideReview lang={lang} svc={svc.id} houseKey={houseKey}/>}
      {pros.length < 2 ? <div className="card empty">{pros[0] ? tr('Pick one more pro to compare with {name}.', { name: pros[0].name }) : tr('Pick 2 or 3 pros in the search with “Compare”.')} <Link href={`/search?${new URLSearchParams({ ...(svc ? { svc: svc.id, ...context } : pros[0] ? { trade: pros[0].trade } : {}), ...place, new: '1' })}`}>{tr('Find a pro')}</Link></div> :
      <>
      {common.length > 0 && <div className="chips cmp-svc" role="group" aria-label={tr('Compare the price for one job')}>
        <span className="mu xs">{tr('Compare the price for one job')}:</span>
        {common.map((id) => <Link key={id} className="chip" aria-current={svc?.id === id ? 'true' : undefined} href={`/compare?p=${pros.map((p) => p.slug).join(',')}&svc=${id}${where}${id === svc?.id ? suffix : ''}`}>{svcName(serviceById(id), lang)}</Link>)}
      </div>}
      {(win.price || win.soon || win.rating) && <div className="card cmp-sum">
        {win.price && <span>💵 {tr('Lowest price for this job')}: <b>{nameOf(win.price)?.name}</b></span>}
        {win.soon && <span>🕑 {tr('Free soonest')}: <b>{nameOf(win.soon)?.name}</b></span>}
        {win.rating && <span>★ {tr('Best rated')}: <b>{nameOf(win.rating)?.name}</b></span>}
        <span className="mu xs">{tr('No single winner: pick what matters to you. Ask up to three; your request goes only to the ones you choose.')}</span>
      </div>}
      <CompareNav names={pros.map((p) => p.name)} prev={tr('Previous pro')} next={tr('Next pro')} />
      <div className="cmp-scroll" id="cmp-scroll"><table className={`cmp-table n${pros.length}`}>
        <thead><tr><th><span className="sr-only">{tr('Pro')}</span></th>{pros.map((p, i) => (
          <th key={p.id} data-col={i} style={{ ['--acc' as string]: p.accent }}>
            <Link href={profile(p)} className="cmp-head"><span className="cmp-fig"><Figure name={p.name} accent={p.accent} photo={p.photoUrl} alt="" /></span><b>{p.name}</b></Link>
            {p.isDemo && <span className="badge p">{tr('Demo profile')}</span>}
          </th>))}</tr></thead>
        <tbody>
          {rows.map(([label, cell]) => <tr key={label}><th scope="row" className="mu sm">{label}</th>{pros.map((p) => <td key={p.id}>{cell(p)}</td>)}</tr>)}
          {/* A pro who cannot take the chosen job gets their profile, not a request without the job. */}
          <tr><th scope="row"><span className="sr-only">{tr('Request a time')}</span></th>{pros.map((p) => <td key={p.id}>{p.isDemo ? <span className="mu xs">{tr('Demo profile')}</span> : p.accepting && offers(p) ? <Link className="btn sm" href={`/book?pro=${p.slug}${svc ? `&svc=${svc.id}${suffix}` : ''}${where}`}>{tr('Request a time')}</Link> : <Link className="btn ghost sm" href={profile(p)}>{tr('Open profile')}</Link>}</td>)}</tr>
        </tbody>
      </table></div>
      {several.length > 1 && <div className="card ask-many"><span className="sm">{several.length < pros.length ? <>{tr('Only these pros get it')}: <b>{several.map((p) => p.name).join(', ')}</b></> : tr('One request to all of them: each answers in a chat of their own.')}</span>
        <Link className="btn sm wrapbtn" href={`/ask?${new URLSearchParams({ trade: oneTrade, ...place, ...(svc ? { svc: svc.id, ...context, q: svcName(svc, lang) } : {}), pros: several.map((p) => p.slug).join(',') })}`}>{tr('Ask up to 3 at once')}</Link></div>}</>}
      <p className="mu xs" style={{ marginTop: 12 }}>{tr('Checks show what NovaFides looked at on the date shown; they are not a guarantee.')}</p>
    </div></section>
  );
}
