import Link from 'next/link';
import { TRADES, type Trade, TRADE_KEYS } from '@/lib/catalog';
import { companyScores, listPros, withBusy } from '@/lib/data';
import { callName } from '@/lib/display-name';
import AskForm from './AskForm';
import { placeSay } from './actions';
import { saveSearch, unsaveSearch } from '../social/actions';
import { getLang, titled } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { CITIES } from '@/lib/areas';
import { askJob, canAsk } from '@/lib/ask-who';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { getLoc } from '@/lib/loc';
import { inOrder, shownStars, step, type Standing } from '@/lib/rank';
import { candidate, lineKey, toLines } from '@/lib/results';
import { mySaves } from '@/lib/social';
import { pacificToday } from '@/lib/time';
import { searchRanked } from '@/lib/catalog';
import type { Pro } from '@/lib/types';

/** The public facts the note about a license reads (components/LicenseNote), for a pro without one; else null. */
const noteOf = (p: Pro) => (p.license && p.trade !== 'handyman' ? null : { name: callName(p.name), trade: p.trade, license: p.license, minJob: p.minJob, prices: Object.fromEntries(p.services.flatMap((x) => (x.price != null ? [[x.id, x.price]] : []))) });

export const generateMetadata = titled('Describe your job');
export default async function Ask({ searchParams }: { searchParams: Promise<{ trade?: string; q?: string; photo?: string; alert?: string }> }) {
  const sp = await searchParams; const lang = await getLang(); const tr = makeT(lang); const q = typeof sp.q === 'string' ? sp.q : '';
  // The trade: from the link, else from what was typed ("ceiling fan" is electrical). With neither the page asks first which
  // trade it is, and what was typed stays: guessing plumbing would offer plumbers for a broken outlet.
  const given = sp.trade && Object.hasOwn(TRADES, sp.trade) ? (sp.trade as Trade) : null;
  const guessed = !given && q ? (searchRanked(q, null, 1)[0]?.s.trade as Trade | undefined) ?? null : null;
  const choose = !given && !guessed;
  const trade = (given ?? guessed ?? 'plumbing') as Trade;
  const keep = (t: Trade) => `/ask?${new URLSearchParams({ trade: t, ...(sp.photo === '1' ? { photo: '1' } : {}), ...(q ? { q: q.slice(0, 300) } : {}) })}`;
  const [loc, meNow, saves] = await Promise.all([getLoc(), isLive() ? getMe() : null, mySaves()]);
  const sb = meNow ? await supabaseServer() : null;
  // Words that clearly name a job for a contractor's license ("change the water heater"): only those who may take it are
  // listed, by the same check as the search list. Other words, and words typed here later, hide nobody (see AskForm).
  // Nor is anybody offered whom the client blocked, or hid from their lists, or the pro who reads the page.
  const job = askJob(q, trade);
  const mine = new Set([meNow?.id, ...(((await sb?.from('user_blocks').select('blocked_id').eq('user_id', meNow!.id))?.data ?? []).map((x) => x.blocked_id as string))]);
  const gets = async (t: Trade) => (choose ? [] : (await listPros({ trade: t })).filter((p) => canAsk(p, job) && !mine.has(p.id)));
  const able = await gets(trade), may = await withBusy(able.filter((p) => saves.get(p.id) !== 'hidden'));
  // The order and the lines of the search list: a good reputation first, then the nearest to the client, and a company is one
  // line for its whole team. The request goes to a person's chat, so in a company's line the client picks the technician.
  const first = (slots: string[]) => slots[0] ?? null;
  const scores = await companyScores([...new Set(may.flatMap((p) => (p.company ? [p.company.id] : [])))]);
  const list = toLines(may.map((p) => candidate(p, { pt: loc.pt, svc: job?.id, fav: false, pick: first })), scores, { place: Boolean(loc.pt) }).sort(inOrder('best', pacificToday()));
  const line = (a: (string | null | undefined | false)[]) => a.filter(Boolean).join(' · ');
  const away = (d: number | null) => d != null && d >= 1 && nForm(d, lang, FORMS.miles);
  const stars = (x: Standing) => { const v = shownStars(x); return v != null ? `★ ${v.toFixed(1)}` : x.reviewCount > 0 ? tr(x.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: x.reviewCount }) : tr('new'); };
  const lines = list.map((l) => ({ key: l.key, co: l.co ? { name: l.co.name, sub: line([nForm(l.team.length, lang, FORMS.techs), l.co.city, stars(l)]) } : null,
    team: [...l.team].sort((a, b) => step(b.p) - step(a.p) || (a.dr ?? 999) - (b.dr ?? 999)).map(({ p, d, cov }) => ({ slug: p.slug, name: p.name, note: noteOf(p),
      sub: line([!l.co && (p.company?.name ?? (p.inCompany ? tr('Technician at a company') : p.businessName ?? tr('Independent'))), p.area, away(d), p.unchecked ? tr('New · not checked yet') : stars(p),
        !p.license && tr(p.licenseState === 'pending' ? 'License not checked yet · jobs under $1,000' : p.licenseState === 'expired' ? 'License expired · jobs under $1,000' : 'No contractor license · jobs under $1,000'),
        cov === false && tr('🚗 Outside their usual area: ask if they travel to you')]) })) }));
  // Nobody to send it to: the page says so before a word is written, offers what helps, and never sends the client back to the
  // same empty list. A handyman and a water heater: those of the job's own trade who may take it, only when there are any.
  const nobody = !choose && !lines.length, aim = job?.trade ?? trade;
  const others = nobody && aim !== trade ? new Set((await gets(aim)).filter((p) => saves.get(p.id) !== 'hidden').map(lineKey)).size : 0;
  // The alert for this trade and place, and the answer to the last press (?alert=, app/social/actions), as in the search list.
  const alerts = nobody && sb ? ((await sb.from('saved_searches').select('trade, city').eq('user_id', meNow!.id).order('created_at').limit(20)).data ?? []) as { trade: Trade | null; city: string | null }[] : [];
  const watching = alerts.some((a) => a.trade === aim && a.city === loc.city); const nameOf = (a: { trade: Trade | null; city: string | null }) => line([a.trade ? tr(TRADES[a.trade].name) : tr('All trades'), a.city]);
  const alertFor = nameOf({ trade: aim, city: loc.city }), full = sp.alert === 'full' && !watching;
  const alertSaid = sp.alert === 'on' && watching ? tr('The alert is on: {what}. You get a message when a new checked pro joins.', { what: alertFor })
    : full ? tr('You already have 10 alerts, the most you can have. Open one of them to turn it off:') : sp.alert === 'fail' ? tr('Could not save. Try again.') : null;
  const lower = (t: Trade) => tr(TRADES[t].name).toLowerCase();
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('Compare offers')}</div><h1 className="pt">{tr('Describe your job')}</h1>
      {!nobody && <p className="mu" style={{ maxWidth: '60ch' }}>{tr('Describe the job once and choose up to 3 pros by name. Only they get it. To write to one pro, use the button on their page.')}</p>}
      {choose && <>{q && <p style={{ overflowWrap: 'anywhere' }}>“{q.slice(0, 300)}”</p>}<b style={{ display: 'block', marginBottom: 8 }}>{tr('What kind of job is it?')}</b></>}
      <div className="chips" style={{ marginBottom: 16 }}>{TRADE_KEYS.map((t) => <Link key={t} className="chip" aria-current={(!choose && t === trade) ? 'true' : undefined} href={keep(t)}>{tr(TRADES[t].name)}</Link>)}</div>
      {choose ? null : nobody ? <div className="card formcard ask-none">
        <b role="status">{able.length ? tr('No pros to show: you hid the ones who fit this search.')
          : job && others ? tr('In California “{job}” needs a contractor license. Nobody listed under “{trade}” may take it.', { job: svcName(job, lang), trade: tr(TRADES[trade].name) })
          : job ? tr('Nobody here may take “{job}” yet: in California it needs a contractor license.', { job: svcName(job, lang) })
          : tr('No {trade} pros take requests on the site yet, so there is nobody to send this to. We never pass a request to anyone you did not choose.', { trade: lower(trade) })}</b>
        {able.length > 0 && <Link className="btn sm" style={{ alignSelf: 'flex-start' }} href="/my-pros">{tr('My pros')} →</Link>}
        {others > 0 && <Link className="btn sm wrapbtn" style={{ alignSelf: 'flex-start' }} href={keep(aim)}>{tr('Who can take it')}: {tr(TRADES[aim].name)}, {nForm(others, lang, FORMS.pros)} →</Link>}
        {isLive() && !able.length && (!others || sp.alert) && <div id="alert" className="alert-box" style={{ marginTop: 0 }}>
          {alertSaid && <p className={`sm ${sp.alert === 'on' ? 'okmsg' : 'err'}`} role="status">{alertSaid}</p>}
          {full && <div className="chips">{alerts.map((a, i) => <Link key={i} className="chip" href={`/search?${new URLSearchParams({ trade: a.trade ?? 'all', loc: a.city ?? '', new: '1' })}#alert`}>{nameOf(a)}</Link>)}</div>}
          <form action={watching ? unsaveSearch : saveSearch} className="savesearch">
            <input type="hidden" name="trade" value={aim} /><input type="hidden" name="city" value={loc.city ?? ''} /><input type="hidden" name="back" value={keep(trade)} />
            {watching && !alertSaid && <span className="sm">🔔 {tr('The alert is on: {what}.', { what: alertFor })}</span>}
            <button data-again="alert" className={`btn ${watching ? 'ghost ' : ''}sm wrapbtn`}>{watching ? `🔕 ${tr('Stop alerts about new pros')}` : `🔔 ${tr('Tell me when a new pro joins here')}`}</button>
            {!watching && <span className="mu xs">{alertFor}</span>}
          </form>
        </div>}
        <p className="mu sm" style={{ margin: 0 }}>{tr('You can also ask in Questions: checked pros answer there in public, for free.')} <Link href={`/questions?${new URLSearchParams({ ask: '1', trade: aim, ...(q ? { q: q.slice(0, 140) } : {}) })}`}>{tr('Ask in Questions')} →</Link></p>
      </div> : <AskForm key={trade} trade={trade} photoFirst={sp.photo === '1'} initial={q} guest={isLive() && !meNow} askName={Boolean(meNow && !meNow.pro && !meNow.name.trim())} next={keep(trade)}
        cities={[...(loc.city && !CITIES.some((c) => c.name === loc.city) ? [loc.city] : []), ...CITIES.map((c) => c.name)]} city={loc.city ?? ''} zip={loc.zip ?? ''} place={await placeSay(loc.city ?? '', loc.zip ?? '')} lines={lines}
        why={[job && tr('In California “{job}” needs a contractor license: only pros who may take it are listed.', { job: svcName(job, lang) }),
          loc.city && loc.pt && !list.some((l) => l.comes) && tr('None of these pros usually works in {city}. You can still ask: they answer if they can come.', { city: loc.city })].filter((x) => typeof x === 'string')} />}
    </div></section>
  );
}
