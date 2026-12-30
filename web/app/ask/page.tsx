import StepHint from '@/components/guide/StepHint';
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { licenseNeeded, priceUnit, serviceById, tradeLabel, TRADES, type Trade, TRADE_KEYS, usd } from '@/lib/catalog';
import { companyScores, getPro, listPros, withBusy } from '@/lib/data';
import { callName } from '@/lib/display-name';
import AskForm from './AskForm';
import { guideKey } from '@/lib/guide-context';
import DangerNote from '@/components/DangerNote';
import GasAlert from '@/components/GasAlert';
import { placeSay } from '@/lib/place-say';
import NotesOff from '@/components/NotesOff';
import { notesOff } from '@/lib/notes-off';
import Press from '@/components/Press';
import { saveSearch, unsaveSearch } from '../social/actions';
import { getLang, titled } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { CITIES } from '@/lib/areas';
import { askJob, canAsk, doesJob } from '@/lib/ask-who';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { getLoc } from '@/lib/loc';
import { inOrder, shownStars, step, type Standing } from '@/lib/rank';
import { nobodyFor } from '@/lib/who-asked';
import { read } from '@/lib/read';
import { candidate, lineKey, toLines } from '@/lib/results';
import { listSaves } from '@/lib/list-saves';
import { pacificToday } from '@/lib/time';
import { searchRanked } from '@/lib/find-jobs';
import { worstDanger } from '@/lib/danger';
import { JOB_DANGER, worst } from '@/lib/job-danger';
import type { Pro } from '@/lib/types';

/** The public facts the note about a license reads (components/LicenseNote), for a pro without one; else null. */
const noteOf = (p: Pro) => (p.license && p.trade !== 'handyman' ? null : { name: callName(p.name), trade: p.trade, license: p.license, minJob: p.minJob, prices: Object.fromEntries(p.services.flatMap((x) => (x.price != null ? [[x.id, x.price]] : []))) });

/** Jobs that are a visit to look, or small work of any kind: whom to ask when the client does not know what it is. */
const LOOK = ['small-repairs-hourly', 'plumbing-diagnostic-visit', 'electrical-diagnostic-visit'];

export const generateMetadata = titled('Describe your job');
/** `svc`: the job chosen before (those who do it come first), `pros`: ticked already, from the comparison ("ann,ben"), `loc`: the
 *  place of the page that leads here. */
type SP = Promise<Partial<Record<'trade' | 'q' | 'photo' | 'alert' | 'svc' | 'pros' | 'loc' | 'h', string | string[]>>>;
export default async function Ask({ searchParams }: { searchParams: SP }) {
  if (await otherRole('client')) return <RolePrompt kind="client" back="/ask" />;
  const all = await searchParams, sp = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
  const lang = await getLang(); const tr = makeT(lang); const q = sp.q ?? '', svc = serviceById(sp.svc ?? '') ?? null;
  // The trade: from the link, else from what was typed ("ceiling fan" is electrical). With neither: words, a photo or ticked pros
  // open the form as "I don't know" (guessing plumbing would offer plumbers for a broken outlet), and a bare link asks first.
  const given = sp.trade && Object.hasOwn(TRADES, sp.trade) ? (sp.trade as Trade) : sp.trade === 'all' ? null : svc?.trade ?? null;
  // Work that nobody here does ("refrigerator repair") is no work of another trade: nothing is guessed for it, and the page says so.
  const none = !svc && Boolean(q) && nobodyFor(q);
  const guessed = !given && sp.trade !== 'all' && q && !none ? (searchRanked(q, null, 1)[0]?.s.trade as Trade | undefined) ?? null : null;
  const trade: Trade | 'all' = given ?? guessed ?? 'all', unsure = trade === 'all';
  const houseKey = sp.h && svc?.trade === trade ? guideKey(svc.id, sp.h) : undefined;
  const choose = unsure && sp.trade !== 'all' && !q && sp.photo !== '1' && !sp.pros;
  // Another trade: the job and the ticks belonged to this one.
  const keep = (t: Trade | 'all') => `/ask?${new URLSearchParams({ trade: t, ...(sp.photo === '1' ? { photo: '1' } : {}), ...(q ? { q: q.slice(0, 300) } : {}), ...(sp.loc ? { loc: sp.loc.slice(0, 40) } : {}),
    ...(t === trade ? { ...(svc ? { svc: svc.id } : {}), ...(houseKey ? { h: houseKey } : {}), ...(sp.pros ? { pros: sp.pros.slice(0, 260) } : {}) } : {}) })}`;
  const [loc, meNow, saves] = await Promise.all([getLoc(sp.loc || null), isLive() ? getMe() : null, listSaves()]);
  const sb = meNow ? await supabaseServer() : null;
  // A chosen job lists only those who may take it, by the same check as the search list, and whose work it is (a licensed electrician puts in no water heater): whom
  // the client ticked in the comparison stays all the same. A job for a contractor's license that is
  // only read from the words is a guess ("change the water heater" is one, "fix a stuck window" is no new window): the page says so
  // and puts those who may take it first, but it hides nobody and keeps the form, as with words typed here later (see AskForm).
  // Nor is anybody offered whom the client blocked or hid from their lists (listSaves), or the pro who reads the page.
  const guess = svc ? null : askJob(q, unsure ? 'handyman' : trade), job = svc && licenseNeeded(svc) ? svc : guess;
  const ok = (p: Pro) => canAsk(p, svc) && p.id !== meNow?.id, fits = (p: Pro) => !job || (canAsk(p, job) && doesJob(p, job)), shown = (p: Pro) => saves.get(p.id) !== 'hidden', listed = (p: Pro) => ok(p) && (!svc || fits(p));
  const gets = async (t: Trade) => (await listPros({ trade: t })).filter(listed);
  // "I don't know": handymen (small work of every kind) and those who come to look first; with nobody like that, everybody here.
  const lookers = async () => [...new Map((await Promise.all([gets('handyman'), ...LOOK.map(async (id) => (await listPros({ serviceId: id })).filter(listed))])).flat().map((p) => [p.id, p])).values()];
  // First those ticked by the link, then those who do the chosen job (of any trade, as in the search), then the rest of the trade.
  const [picked, does, some] = choose ? [[], [], []] : await Promise.all([
    Promise.all([...new Set((sp.pros ?? '').toLowerCase().split(',').filter((x) => /^[a-z0-9-]{2,80}$/.test(x)))].slice(0, 3).map((x) => getPro(x))).then((a) => a.filter((p): p is Pro => Boolean(p) && ok(p!))),
    svc ? listPros({ serviceId: svc.id }).then((a) => a.filter(ok)) : [], unsure ? lookers() : gets(trade)]);
  const anyone = unsure && !choose && !some.length, rest = anyone ? (await listPros()).filter(listed) : some;
  const able = [...new Map([...picked, ...does, ...rest].map((p) => [p.id, p])).values()], may = await withBusy(able.filter(shown));
  // The order and the lines of the search list: a good reputation first, then the nearest to the client, and a company is one
  // line for its whole team. The request goes to a person's chat, so in a company's line the client picks the technician.
  const first = (slots: string[]) => slots[0] ?? null;
  const scores = await companyScores([...new Set(may.flatMap((p) => (p.company ? [p.company.id] : [])))]);
  // (A company stands in the first of these parts that names one of its people.)
  const part = (a: Pro[]) => { const ids = new Set(a.map((p) => p.id)); return may.filter((p) => ids.has(p.id)); }, seen = new Set<string>(), takers = new Set(may.filter(fits).map(lineKey));
  // (among all trades those of the job's own trade first: a licensed electrician puts in no window)
  const list = [part(picked), part(does), guess ? may.filter((p) => takers.has(lineKey(p)) && p.trade === guess.trade) : [], guess ? may.filter((p) => takers.has(lineKey(p))) : [], may].flatMap((a) => { const now = a.filter((p) => !seen.has(lineKey(p))); for (const p of now) seen.add(lineKey(p));
    return toLines(now.map((p) => candidate(p, { pt: loc.pt, svc: (svc ?? job)?.id, fav: false, pick: first })), scores, { place: Boolean(loc.pt) }).sort(inOrder('best', pacificToday())); });
  const doing = new Set(does.map((p) => p.id)), unit = priceUnit(svc ?? undefined);
  const line = (a: (string | null | undefined | false)[]) => a.filter(Boolean).join(' · ');
  const away = (d: number | null) => d != null && d >= 1 && nForm(d, lang, FORMS.miles);
  const stars = (x: Standing) => { const v = shownStars(x); return v != null ? `★ ${v.toFixed(1)}` : x.reviewCount > 0 ? tr(x.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: x.reviewCount }) : tr('new'); };
  const lines = list.map((l) => ({ key: l.key, co: l.co ? { name: l.co.name, sub: line([l.co.trade !== trade && tr(TRADES[l.co.trade].name), nForm(l.team.length, lang, FORMS.techs), l.co.city, stars(l)]) } : null,
    team: [...l.team].sort((a, b) => step(b.p) - step(a.p) || (a.dr ?? 999) - (b.dr ?? 999)).map(({ p, d, cov, price }) => ({ slug: p.slug, name: p.name, note: noteOf(p),
      sub: line([p.trade !== (l.co?.trade ?? trade) && tr(tradeLabel(p)), doing.has(p.id) && [tr('does this job'), price != null && [usd(price), unit && tr(unit)].filter(Boolean).join(' ')].filter(Boolean).join(': '), !l.co && (p.company?.name ?? (p.inCompany ? tr('Technician at a company') : p.businessName ?? tr('Independent'))), p.area, away(d), p.unchecked ? tr('New · not checked yet') : stars(p),
        !p.license && tr(p.licenseState === 'pending' ? 'License not checked yet · jobs under $1,000' : p.licenseState === 'expired' ? 'License expired · jobs under $1,000' : 'No contractor license · jobs under $1,000'),
        cov === false && tr('🚗 Outside their usual area: ask if they travel to you')]) })) }));
  // Nobody to send it to: the page says so before a word is written, offers what helps, and never sends the client back to the
  // same empty list. A handyman and a water heater: those of the job's own trade who may take it, only when there are any.
  const nobody = !choose && !lines.length, aim = job?.trade ?? (trade === 'all' ? null : trade);
  const barred = lines.length > 0 && !takers.size, stop = nobody || barred; // (nobody of this list may take the job the words seem to name)
  // (the pro who reads this is the only one here: their own page works, there is only nobody else)
  const alone = (barred || (nobody && !able.length)) && Boolean(meNow?.pro) && (await Promise.all([svc ? listPros({ serviceId: svc.id }) : [], listPros(barred ? { trade: aim } : unsure ? {} : { trade: trade as Trade })])).flat().some((p) => p.id === meNow!.id && canAsk(p, svc) && fits(p));
  const could = stop && job && aim ? [...able, ...(aim === trade ? [] : await gets(aim))].filter(fits) : [], others = new Set(could.filter(shown).map(lineKey)).size, hid = !others && could.length > 0; // (`hid`: the reader hid or blocked all who may take it)
  // The alert for this trade and place, and the answer to the last press (?alert=, app/social/actions), as in the search list.
  const alerts = stop && sb ? (read(await sb.from('saved_searches').select('trade, city').eq('user_id', meNow!.id).order('created_at').limit(20)) ?? []) as { trade: Trade | null; city: string | null }[] : [];
  const watching = alerts.some((a) => a.trade === aim && a.city === loc.city); const nameOf = (a: { trade: Trade | null; city: string | null }) => line([a.trade ? tr(TRADES[a.trade].name) : tr('All trades'), a.city]);
  const alertFor = nameOf({ trade: aim, city: loc.city }), full = sp.alert === 'full' && !watching;
  const mute = watching && await notesOff(meNow!.id, 'newpros');
  const alertSaid = sp.alert === 'on' && watching ? tr(mute ? 'The alert is on: {what}.' : 'The alert is on: {what}. You get a message when a new checked pro joins.', { what: alertFor })
    : full ? tr('You already have 10 alerts, the most you can have. Open one of them to turn it off:') : null;
  // (Pros of several trades ticked by the link are no "I don't know".)
  const danger = worst(JOB_DANGER[svc?.id ?? ''], worstDanger(q)); // said on this page whatever it shows: also where there is nobody to ask, or the kind of job is chosen first
  const said = unsure && !picked.length, nameT = (t: Trade | 'all') => tr(t === 'all' ? 'I don’t know' : TRADES[t].name);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{tr('Compare offers')}</div><h1 className="pt">{tr('Describe your job')}</h1>
      {!nobody && <p className="mu" style={{ maxWidth: '60ch' }}>{tr(said && !choose ? 'Write what you see or hear, or what it smells of, and add a photo. Then choose up to 3 pros: they tell you what it is. Only they get it.' : 'Describe the job once and choose up to 3 pros by name. Only they get it. To write to one pro, use the button on their page.')}</p>}
      {(choose || nobody) && danger && <div style={{ marginBottom: 16 }}>{danger === 'gas' ? <GasAlert t={tr} /> : <DangerNote t={tr} kind={danger} />}</div>}
      {none && <p className="note" role="note" style={{ marginBottom: 16 }}><b>{tr('No pros for this here yet.')}</b> {tr('NovaFides is for plumbing, electrical, handyman and building jobs.')}</p>}
      {!danger && !none && !stop && <StepHint lang={lang} step={choose ? 'trade' : 'ask'} />}
      {said && <b id="ask-kind" style={{ display: 'block', marginBottom: 8 }}>{tr('What kind of job is it?')}</b>}
      <div className="chips" style={{ marginBottom: 16 }} role="group" aria-labelledby={said ? 'ask-kind' : undefined}>{[...TRADE_KEYS, 'all' as const].map((t) => <Link key={t} className="chip" aria-current={(!choose && t === trade && (t !== 'all' || said)) ? 'true' : undefined} href={keep(t)}>{nameT(t)}</Link>)}</div>
      {stop && <div className="card formcard ask-none" style={barred ? { marginBottom: 20 } : undefined}>
        <b role="status">{barred ? tr(others || hid || alone ? 'Looks like “{job}”. In California it needs a contractor license, and nobody in this list may take it.' : 'Looks like “{job}”. In California it needs a contractor license, and nobody here may take it yet.', { job: svcName(job!, lang) })
          : able.length || hid ? tr('No pros to show: you hid or blocked the ones who fit this search.')
          : alone ? tr('Besides you, nobody here takes such requests yet, so there is nobody to send this to.')
          : job && others ? tr('In California “{job}” needs a contractor license. Nobody listed under “{trade}” may take it.', { job: svcName(job, lang), trade: nameT(trade) })
          : job ? tr('Nobody here may take “{job}” yet: in California it needs a contractor license.', { job: svcName(job, lang) })
          : unsure ? tr('No pros take requests on the site yet, so there is nobody to send this to. We never pass a request to anyone you did not choose.')
          : tr('No {trade} pros take requests on the site yet, so there is nobody to send this to. We never pass a request to anyone you did not choose.', { trade: nameT(trade).toLowerCase() })}</b>
        {barred && hid && <p style={{ margin: 0 }}>{tr('You hid or blocked the pros who may take it.')}</p>}
        {(hid || (nobody && able.length > 0)) && <Link className="btn sm" style={{ alignSelf: 'flex-start' }} href="/my-pros">{tr('My pros')} →</Link>}
        {others > 0 && <Link className="btn sm wrapbtn" style={{ alignSelf: 'flex-start' }} href={keep(aim!)}>{tr('Who can take it')}: {nameT(aim!)}, {nForm(others, lang, FORMS.pros)} →</Link>}
        {isLive() && (barred || !able.length) && (!others || sp.alert) && <div id="alert" className="alert-box" style={{ marginTop: 0 }}>
          {alertSaid && <p className={`sm ${sp.alert === 'on' ? 'okmsg' : 'err'}`} role="status">{alertSaid}</p>}
          {mute && <p className="sm mu"><NotesOff tr={tr} /></p>}
          {full && <div className="chips">{alerts.map((a, i) => <Link key={i} className="chip" href={`/search?${new URLSearchParams({ trade: a.trade ?? 'all', loc: a.city ?? '', new: '1' })}#alert`}>{nameOf(a)}</Link>)}</div>}
          <Press key={watching ? 'off' : 'on'} action={watching ? unsaveSearch : saveSearch} nav className="savesearch">
            <input type="hidden" name="trade" value={aim ?? ''} /><input type="hidden" name="city" value={loc.city ?? ''} /><input type="hidden" name="back" value={keep(trade)} />
            {watching && !alertSaid && <span className="sm">🔔 {tr('The alert is on: {what}.', { what: alertFor })}</span>}
            <button data-again="alert" className={`btn ${watching ? 'ghost ' : ''}sm wrapbtn`}>{watching ? `🔕 ${tr('Stop alerts about new pros')}` : `🔔 ${tr('Tell me when a new pro joins here')}`}</button>
            {!watching && <span className="mu xs">{alertFor}</span>}
          </Press>
        </div>}
        {!(barred && said) && <p className="mu sm" style={{ margin: 0 }}>{tr('You can also ask in Questions: it is public and free, and pros answer when they see it.')} <Link href={`/questions?${new URLSearchParams({ ask: '1', ...(aim ? { trade: aim } : {}), ...(q ? { q: q.slice(0, 140) } : {}) })}`}>{tr('Ask in Questions')} →</Link></p>}
        {barred && <p style={{ margin: 0 }}>{tr('Is it a smaller job, under $1,000 and without a permit? Describe it below and choose who gets it.')}</p>}
      </div>}
      {!choose && !nobody && <AskForm key={trade} houseKey={houseKey} serviceId={svc?.id} uid={meNow?.id} trade={trade} photoFirst={sp.photo === '1'} initial={q} danger={danger} jobDanger={JOB_DANGER[svc?.id ?? '']} chosen={picked.filter(shown).map((p) => p.slug)} guest={isLive() && !meNow} askName={Boolean(meNow && !meNow.pro && !meNow.name.trim())} next={keep(trade)}
        cities={[...(loc.city && !CITIES.some((c) => c.name === loc.city) ? [loc.city] : []), ...CITIES.map((c) => c.name)]} city={loc.city ?? ''} zip={loc.zip ?? ''} place={await placeSay(loc.city ?? '', loc.zip ?? '')} lines={lines}
        why={[unsure && tr(anyone ? 'All pros here: any of them can tell you what it is and who can do it.' : 'Handymen and pros who come to look first: they can tell you what it is and who can do it.'), job && !barred && tr(guess ? 'Looks like “{job}”. In California it needs a contractor license: the pros who may take it come first.' : 'In California “{job}” needs a contractor license: only pros who may take it are listed.', { job: svcName(job, lang) }),
          loc.city && loc.pt && !list.some((l) => l.comes) && tr('None of these pros usually works in {city}. You can still ask: they answer if they can come.', { city: loc.city })].filter((x) => typeof x === 'string')} />}
    </div></section>
  );
}
