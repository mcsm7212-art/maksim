import Link from 'next/link';
import { mayTake } from '@/components/ProCard';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { companyScores, listPros, withBusy } from '@/lib/data';
import { callName } from '@/lib/display-name';
import AskForm from './AskForm';
import { getLang, titled } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { CITIES } from '@/lib/areas';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { getLoc } from '@/lib/loc';
import { askedBeyond } from '@/lib/license-note';
import { inOrder, shownStars, step, type Standing } from '@/lib/rank';
import { candidate, toLines } from '@/lib/results';
import { pacificToday } from '@/lib/time';
import { searchRanked } from '@/lib/catalog';
import type { Pro } from '@/lib/types';

/** The public facts the note about a license reads (components/LicenseNote), for a pro without one; else null. */
const noteOf = (p: Pro) => (p.license && p.trade !== 'handyman' ? null : { name: callName(p.name), trade: p.trade, license: p.license, minJob: p.minJob, prices: Object.fromEntries(p.services.flatMap((x) => (x.price != null ? [[x.id, x.price]] : []))) });

export const generateMetadata = titled('Describe your job');
export default async function Ask({ searchParams }: { searchParams: Promise<{ trade?: string; q?: string; photo?: string }> }) {
  const sp = await searchParams; const lang = await getLang(); const tr = makeT(lang);
  // The trade: from the link, else from what was typed ("ceiling fan" is electrical). A photo with no words and no trade
  // asks first which trade it is: guessing plumbing would offer plumbers for a broken outlet.
  const given = sp.trade && Object.hasOwn(TRADES, sp.trade) ? (sp.trade as Trade) : null;
  const guessed = !given && sp.q ? (searchRanked(sp.q, null, 1)[0]?.s.trade as Trade | undefined) ?? null : null;
  const choose = !given && !guessed && sp.photo === '1';
  const trade = (given ?? guessed ?? 'plumbing') as Trade;
  const keep = (t: Trade) => `/ask?${new URLSearchParams({ trade: t, ...(sp.photo === '1' ? { photo: '1' } : {}), ...(sp.q ? { q: sp.q.slice(0, 300) } : {}) })}`;
  const loc = await getLoc();
  // Words that clearly name a job for a contractor's license ("change the water heater"): only those who may take it are
  // listed, by the same check as the search list. Other words, and words typed here later, hide nobody (see AskForm).
  const job = sp.q ? askedBeyond(sp.q, { trade }) : null;
  const all = (await listPros({ trade })).filter((p) => !p.isDemo && p.accepting);
  const may = await withBusy(job ? all.filter((p) => mayTake(p, job.id)) : all);
  // The order and the lines of the search list: a good reputation first, then the nearest to the client, and a company is one
  // line for its whole team. The request goes to a person's chat, so in a company's line the client picks the technician.
  const first = (slots: string[]) => slots[0] ?? null;
  const scores = await companyScores([...new Set(may.flatMap((p) => (p.company ? [p.company.id] : [])))]);
  const list = toLines(may.map((p) => candidate(p, { pt: loc.pt, svc: job?.id, fav: false, pick: first })), scores, { place: Boolean(loc.pt) }).sort(inOrder('best', pacificToday()));
  const line = (a: (string | null | undefined | false)[]) => a.filter(Boolean).join(' · ');
  const away = (d: number | null) => d != null && d >= 1 && nForm(d, lang, FORMS.miles);
  const stars = (x: Standing) => { const v = shownStars(x); return v != null ? `★ ${v.toFixed(1)}` : x.reviewCount > 0 ? tr(x.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: x.reviewCount }) : tr('new'); };
  const lines = list.map((l) => ({ key: l.key, co: l.co ? { name: l.co.name, sub: line([nForm(l.team.length, lang, FORMS.techs), l.co.city, stars(l)]) } : null,
    team: [...l.team].sort((a, b) => step(b.p) - step(a.p) || (a.dr ?? 999) - (b.dr ?? 999)).map(({ p, d }) => ({ slug: p.slug, name: p.name, note: noteOf(p),
      sub: line([!l.co && (p.company?.name ?? (p.inCompany ? tr('Technician at a company') : p.businessName ?? tr('Independent'))), p.area, away(d), p.unchecked ? tr('New · not checked yet') : stars(p),
        !p.license && tr(p.licenseState === 'pending' ? 'License not checked yet · jobs under $1,000' : p.licenseState === 'expired' ? 'License expired · jobs under $1,000' : 'No contractor license · jobs under $1,000')]) })) }));
  const meNow = isLive() ? await getMe() : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('Compare offers')}</div><h1 className="pt">{tr('Describe your job')}</h1>
      <p className="mu" style={{ maxWidth: '60ch' }}>{tr('Describe the job once and choose up to 3 pros by name. Only they get it. To write to one pro, use the button on their page.')}</p>
      {choose && <b style={{ display: 'block', marginBottom: 8 }}>{tr('What kind of job is it?')}</b>}
      <div className="chips" style={{ marginBottom: 16 }}>{TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-current={(!choose && t === trade) ? 'true' : undefined} href={keep(t)}>{tr(TRADES[t].name)}</Link>)}</div>
      {loc.zip && !loc.city && <p className="note xs" role="status">{tr('ZIP {zip} is not in our city list yet, so the area needs confirming: pick the city by hand.', { zip: loc.zip })}</p>}
      {/* Nobody of this trade may take the job named (a handyman and a water heater): the way to those who may. */}
      {choose ? null : job && all.length && !lines.length ? <div className="card formcard ask-none" role="status">
        <b>{tr('Nobody here may take “{job}” yet: in California it needs a contractor license.', { job: svcName(job, lang) })}</b>
        <div className="chips"><Link className="btn sm" href={`/search?svc=${job.id}`}>{tr('Who can take it')} →</Link></div>
      </div>
      /* Nobody of this trade takes requests yet: say so before the client writes anything, and offer the public questions. */
      : !lines.length ? <div className="card formcard ask-none" role="status">
        <b>{tr('No {trade} pros take requests on the site yet, so there is nobody to send this to. We never pass a request to anyone you did not choose.', { trade: tr(TRADES[trade].name).toLowerCase() })}</b>
        <p className="mu sm" style={{ margin: 0 }}>{tr('You can ask in Questions instead: verified pros answer there in public, for free. Or choose another trade above.')}</p>
        <div className="chips"><Link className="btn sm" href={`/questions?${new URLSearchParams({ ask: '1', trade, ...(sp.q ? { q: sp.q.slice(0, 140) } : {}) })}`}>{tr('Ask in Questions')}</Link><Link className="btn ghost sm" href={`/search?trade=${trade}`}>{tr('Get an alert when one joins')}</Link></div>
      </div> : <AskForm key={trade} photoFirst={sp.photo === '1'} initial={sp.q} guest={isLive() && !meNow} askName={Boolean(meNow && !meNow.pro && !meNow.name.trim())} next={keep(trade)} cities={[...(loc.city && !CITIES.some((c) => c.name === loc.city) ? [loc.city] : []), ...CITIES.map((c) => c.name)]} city={loc.city ?? ''} zip={loc.zip ?? ''} none={tr('No {trade} pros take requests on the site yet, so there is nobody to send this to. We never pass a request to anyone you did not choose.', { trade: tr(TRADES[trade].name).toLowerCase() })} why={job ? tr('In California “{job}” needs a contractor license: only pros who may take it are listed.', { job: svcName(job, lang) }) : undefined} lines={lines} />}
    </div></section>
  );
}
