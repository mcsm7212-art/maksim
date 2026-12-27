import { Again, openReports, Removed, removedThings, Reports } from '@/components/AdminReports';
import type { CslbAuto } from '@/components/CslbMark';
import CslbUpload from '@/components/CslbUpload';
import MoreLink from '@/components/MoreLink';
import { getLang, getT, titled } from '@/lib/i18n';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import Said from '@/app/friends/Said';
import { getMe } from '@/lib/auth';
import { cut, howMany, moreHref } from '@/lib/more';
import { dropLeftOver } from '@/lib/photo-place';
import { counted, read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel, sentAt } from '@/lib/time';
import { Flagged, Problem, ReviewReport } from './Answers';
import { CO_COLS, CompanyCheck, LicenseCheck, LicenseEnded, LinksCheck, PRO_COLS, ProCheck } from './Checks';
import { adminWaiting, coveredBy, didSay, journalLines, lapsedRows, licenseNeeds, offices, openVisits, people, QUEUE_KEYS, QUEUES, twinsOf, waitRows, type Queue } from './data';

export const generateMetadata = titled('Admin');
export const dynamic = 'force-dynamic';
/* eslint-disable @typescript-eslint/no-explicit-any */
const STARS = 'overall, punctuality, workmanship, cleanliness, communication, pricing';
const REFUSAL = 'refusal:refusals(reason, at, again_at, again_words)';
/** One line of what a queue is about, where the name does not say it. */
const HINT: Partial<Record<Queue, string>> = {
  reports: 'What people wrote where others read it, and chats. Remove only what breaks the rules; the writer sees your reason and may ask once to look again.',
  'review-reports': 'Hide a review only if it breaks the rules (fake, threat, abuse, personal data, competitor). Honest negative reviews stay (FTC rule, California Civil Code §1670.8).',
  patterns: 'Found automatically. The review stays visible; only its weight in the rating changes. Count in full if the pattern is explained (for example, the author really had bad luck). Hide only if a rule is broken.',
  pros: 'Clients can already see and book these pros, with the label “not checked yet”. Check the license on the CSLB site before you approve.',
};

/**
 * The page of the owner of the site. First what waits for a decision: a line of links with numbers, then every queue that has something in
 * it, each card with one question and its buttons. Then the queues where nothing waits (the notes lead to every one of them), and the
 * things to look up: who was refused, what was removed, the license list, the journal.
 */
export default async function Admin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const tr = await getT(); const lang = await getLang(); const sp = await searchParams;
  if (!isLive()) return <section className="sec pad"><div className="in"><h1 className="pt">{tr("Admin")}</h1><p className="mu">{tr("Demo mode.")}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/admin');
  if (me.role !== 'admin') redirect('/');
  await dropLeftOver(); // behind the page
  const sb = await supabaseServer();
  const [w, did, problems, said, again, reports, flagged, pros, cos, licenses, ended, links, removed, journal, live, imports, ideas, trades, refusedAll] = await Promise.all([
    adminWaiting(), didSay(sp, tr),
    waitRows('problems', '*, booking:bookings(client_id, pro_id, company_id, client_name, pro_name, company_name)', sp.problems),
    openReports(sp.reports), removedThings('again', sp.again),
    waitRows('review-reports', `id, reason, details, created_at, reporter:profiles(full_name), review:reviews(id, body, ${STARS}, author_name, client_id, created_at, updated_once, pro:pros(display_name, slug))`, sp['review-reports']),
    waitRows('patterns', `id, client_id, author_name, body, ${STARS}, weight, weight_reason, created_at, updated_once, pro:pros(display_name, slug)`, sp.patterns),
    waitRows('pros', `${PRO_COLS}, ${REFUSAL}`, sp.pros), waitRows('companies', `${CO_COLS}, ${REFUSAL}`, sp.companies),
    waitRows('licenses', 'id, slug, display_name, trade, custom_trade, license_no, company_id', sp.licenses), lapsedRows(),
    waitRows('links', 'id, slug, display_name, trade, custom_trade, area, ext_links', sp.links),
    removedThings('all', sp.removed), journalLines(tr, sp.journal),
    sb.from('pros').select('id', { count: 'exact', head: true }).eq('status', 'verified').eq('is_demo', false).then(counted),
    sb.from('cslb_imports').select('rows, data_date').not('done_at', 'is', null).order('id', { ascending: false }).limit(1).maybeSingle(), // (an upload that broke off is not the list of the site)
    sb.from('lounge_posts').select('id', { count: 'exact', head: true }).eq('kind', 'idea').is('idea_status', null).then(counted),
    sb.from('trade_requests').select('name').order('created_at', { ascending: false }).limit(500),
    // who was refused or stopped: the ones who ask again first (a company that asks is among the companies waiting)
    sb.from('refusals').select(`id, reason, at, again_at, again_words, pro:pros(${PRO_COLS}), company:companies(${CO_COLS})`, { count: 'exact' }).or('again_at.is.null,pro_id.not.is.null')
      .order('again_at', { nullsFirst: false }).order('at', { ascending: false }).limit(howMany(sp.refused) + 1),
  ]);
  const refused = { ...cut((read(refusedAll) ?? []) as any[], howMany(sp.refused)), n: howMany(sp.refused), all: refusedAll.count ?? 0 };
  const lapsed = { ...cut(ended, howMany(sp.lapsed)), n: howMany(sp.lapsed) };
  // What the cards need beside their own rows: the chats of the problems, the people they are about, the visits a stop would close.
  const authors = [...new Set(flagged.list.map((r) => r.client_id as string))]; const other = (p: any) => (p.reporter_id === p.booking?.client_id ? p.booking?.pro_id : p.booking?.client_id) as string | null;
  const own = [...licenses.list, ...lapsed.list.filter((x) => x.kind === 'pro')].map((x) => x.id as string); // (the cards about a pro's own number)
  // What the official list says of a number is asked anew for every card: the answer kept with a pro is one of the day the number was sent, and since then the
  // list may have taken the license out, or put it in.
  const numbers = [...cos.list, ...pros.list, ...licenses.list, ...refused.list.map((r) => r.pro ?? r.company)].filter((x) => x?.license_no) as { id: string; license_no: string; trade: string }[];
  const [chats, folk, office, visits, autos, history, covered, needs, twins] = await Promise.all([
    Promise.all(problems.list.map(async (p) => { const { data, error } = await sb.rpc('admin_problem_chat', { p_id: p.id }); return error ? null : ((data ?? []) as any[]).reverse(); })),
    people([...problems.list.map(other), ...reports.list.map((r) => r.review?.client_id)]),
    offices([...problems.list.map((p) => (p.reporter_id === p.booking?.client_id ? p.booking?.company_id : null)), ...lapsed.list.filter((x) => x.kind === 'company').map((x) => x.id)]),
    openVisits([...pros.list.map((p) => p.id), ...refused.list.map((r) => r.pro?.id).filter(Boolean)], [...cos.list.map((c) => c.id), ...lapsed.list.filter((x) => x.kind === 'company').map((x) => x.id)]),
    Promise.all(numbers.map(async (x) => [x.id, read<CslbAuto>(await sb.rpc('cslb_check', { num: x.license_no, trd: x.trade }))] as const)).then((x) => new Map(x)),
    authors.length ? sb.from('reviews').select(`client_id, ${STARS}, pro:pros(display_name)`).in('client_id', authors).then((r) => (read(r) ?? []) as any[]) : ([] as any[]),
    coveredBy(own), licenseNeeds(own),
    twinsOf([...[...pros.list, ...refused.list.map((r) => r.pro), ...licenses.list].filter(Boolean).map((p) => ({ kind: 'pro' as const, id: p.id, no: p.license_no, company: p.company_id })),
      ...[...cos.list, ...refused.list.map((r) => r.company)].filter(Boolean).map((c) => ({ kind: 'company' as const, id: c.id, no: c.license_no }))]),
  ]);
  const cards: Record<Queue, { rows: React.ReactNode[] | React.ReactNode; more: boolean; n: number }> = {
    problems: { ...problems, rows: problems.list.map((p, i) => <Problem key={p.id} p={p} chat={chats[i]} about={[folk.get(other(p) ?? ''), office.get(p.reporter_id === p.booking?.client_id ? p.booking?.company_id ?? '' : '')].filter((x) => x !== undefined)} tr={tr} lang={lang} />) },
    reports: { ...said.groups, rows: <Reports d={said} tr={tr} lang={lang} /> },
    again: { ...again, rows: <Again list={again.list} tr={tr} lang={lang} /> },
    'review-reports': { ...reports, rows: reports.list.map((r) => <ReviewReport key={r.id} r={r} author={folk.get(r.review?.client_id)} tr={tr} lang={lang} />) },
    patterns: { ...flagged, rows: flagged.list.map((r) => <Flagged key={r.id} r={r} history={history.filter((h) => h.client_id === r.client_id)} tr={tr} lang={lang} />) },
    pros: { ...pros, rows: pros.list.map((p) => <ProCheck key={p.id} p={p} r={p.refusal} at="pros" auto={autos.get(p.id)} visits={visits.get(p.id)} twins={twins.get(p.id)} tr={tr} lang={lang} />) },
    companies: { ...cos, rows: cos.list.map((c) => <CompanyCheck key={c.id} c={c} r={c.refusal} at="companies" auto={autos.get(c.id)} visits={visits.get(c.id)} twins={twins.get(c.id)} tr={tr} lang={lang} />) },
    refused: { ...refused, rows: refused.list.map((r) => (r.pro ? <ProCheck key={r.id} p={r.pro} r={r} at="refused" auto={autos.get(r.pro.id)} visits={visits.get(r.pro.id)} twins={twins.get(r.pro.id)} tr={tr} lang={lang} /> : <CompanyCheck key={r.id} c={r.company} r={r} at="refused" auto={autos.get(r.company.id)} twins={twins.get(r.company.id)} tr={tr} lang={lang} />)) },
    licenses: { ...licenses, rows: licenses.list.map((p) => <LicenseCheck key={p.id} p={p} auto={autos.get(p.id)} covered={covered.get(p.id)} needs={needs.get(p.id)} twins={twins.get(p.id)} tr={tr} />) },
    lapsed: { ...lapsed, rows: lapsed.list.map((x) => <LicenseEnded key={x.id} x={x} who={x.kind === 'company' ? office.get(x.id)?.id : x.id} visits={visits.get(x.id)} covered={covered.get(x.id)} needs={needs.get(x.id)} tr={tr} />) },
    links: { ...links, rows: links.list.map((p) => <LinksCheck key={p.id} p={p} tr={tr} />) },
  };
  const all = QUEUE_KEYS.reduce((a, k) => a + w[k], 0);
  /** "Show more" of one list keeps the length of the others. */
  const lengths = Object.fromEntries([...QUEUE_KEYS, 'removed', 'journal'].map((k) => [k, sp[k]]));
  const More = ({ k, more, n, shown }: { k: string; more: boolean; n: number; shown: number }) => <MoreLink href={`${moreHref('/admin', { ...lengths, [k]: undefined }, n, k)}`} more={more} n={shown} list={`${k}-list`} />;
  /** What was just decided, under the heading of its queue: the line comes into view by itself (the redirect of a form loses its "#"). */
  const DidLine = ({ at }: { at: Queue }) => did?.at === at ? <p className="adm-did"><Said key={sp.t} ok={!did.alarm} text={did.text} drop="did at t who kind n b q c on h" /></p> : null;
  const Section = ({ k, title = QUEUES[k], count = w[k] }: { k: Queue; title?: string; count?: number }) => (
    <section id={k} className="adm-q" aria-labelledby={`${k}-h`}>
      <h2 className="h3" id={`${k}-h`}>{tr(title)} ({count})</h2>
      <DidLine at={k} />
      {count > 0 && HINT[k] && <p className="mu xs">{tr(HINT[k])}{k === 'reports' && <> <Link href="/rules#community" target="_blank">{tr('Rules for posts and comments')} ↗</Link></>}</p>}
      {count > 0 ? <><div className="list" id={`${k}-list`}>{cards[k].rows}</div><More k={k} more={cards[k].more} n={cards[k].n} shown={Math.min(count, cards[k].n)} /></> : <p className="mu sm">{tr('Nothing waits here.')}</p>}
    </section>);
  // (the queue where something was just decided keeps its place, so that the line about it stands where the person was)
  const here = (k: Queue) => w[k] > 0 || did?.at === k; const list = refused.list.length > 0 && w.refused === 0;
  const last = read(imports); const names = new Map<string, number>(); for (const r of (read(trades) ?? []) as any[]) { const k = String(r.name).trim().toLowerCase(); names.set(k, (names.get(k) ?? 0) + 1); }
  return (
    <section className="sec pad"><div className="in adm" style={{ maxWidth: 780 }}>
      <div className="eyebrow">{tr("Moderation")}</div><h1 className="pt">{tr("Admin")}</h1>
      <nav className="adm-wait" aria-labelledby="waiting-h">
        <h2 className="h3" id="waiting-h">{all ? `${tr('Waiting for you')}: ${all}` : tr('Nothing waits for you now.')}</h2>
        {all > 0 && <div className="chips">{QUEUE_KEYS.filter((k) => w[k] > 0).map((k) => <a key={k} href={`#${k}`} className="chip hot">{tr(QUEUES[k])}{'\u00a0'}· <b>{w[k]}</b></a>)}</div>}
      </nav>

      {QUEUE_KEYS.filter((k) => here(k) && !(k === 'refused' && list)).map((k) => <Section key={k} k={k} title={k === 'refused' ? 'Refused or stopped' : undefined} count={k === 'refused' ? refused.all : undefined} />)}

      {QUEUE_KEYS.some((k) => !here(k) && !(k === 'refused' && list)) && <section className="adm-q" aria-labelledby="empty-h">
        <h2 className="h3" id="empty-h">{tr('Lists with nothing to decide')}</h2>
        <ul className="adm-none card">{QUEUE_KEYS.filter((k) => !here(k) && !(k === 'refused' && list)).map((k) => <li key={k} id={k}><b>{tr(k === 'refused' ? 'Refused or stopped' : QUEUES[k])}</b> <span className="mu sm">{tr('Nothing waits here.')}</span></li>)}</ul>
      </section>}

      {list && <Section k="refused" title="Refused or stopped" count={refused.all} />}

      <section className="adm-q"><details id="removed" className="rep-removed">
        <summary><h2 className="h3" style={{ display: 'inline', margin: 0 }}>{tr('Removed posts and comments')} ({removed.more ? `${removed.n}+` : removed.list.length})</h2> <span className="mu2" aria-hidden>▾</span></summary>
        <div className="list" id="removed-list" style={{ marginTop: 10 }}>{removed.list.length ? <Removed list={removed.list} tr={tr} lang={lang} /> : <p className="mu sm">{tr('Nothing was removed.')}</p>}</div>
        <More k="removed" more={removed.more} n={removed.n} shown={removed.list.length} />
      </details></section>

      <section className="adm-q"><h2 className="h3">{tr('The site in numbers')}</h2>
        <p className="sm">{tr('Checked pros on the site: {n}', { n: live })}</p>
        <p className="sm"><Link className="tap" href="/lounge?kind=idea">{tr('Ideas for the site from pros')}</Link>: {tr('{n} waiting for your answer', { n: ideas })}</p>
        <p className="sm">{tr('Trades pros asked for')}: {names.size ? [...names].sort((a, b) => b[1] - a[1]).map(([n, k]) => (k > 1 ? `${n} (${k})` : n)).join(', ') : tr('No requests yet.')}</p>
      </section>

      <section className="adm-q" id="cslb"><h2 className="h3">{tr('CSLB license list')}</h2>
        <p className="mu sm">{last ? tr('Last upload: {n} licenses, list of {d}.', { n: Number(last.rows).toLocaleString('en-US'), d: last.data_date ? dateLabel(`${last.data_date}T12:00:00Z`, lang) : '—' }) : tr('Not uploaded yet.')}</p>
        <CslbUpload />
      </section>

      <section className="adm-q"><h2 className="h3">{tr('Journal')}</h2>
        <p className="mu xs">{tr('What was decided on this page, the newest first. Nobody can change or erase these lines.')}</p>
        <div className="list admin-log" id="journal-list">
          {journal.list.map((j) => <div key={j.id} className="sm"><b>{j.action}</b>{j.target && <> · {j.target}</>}{j.note && <span className="mu rep-text"> — {j.note}</span>}<br /><span className="mu xs">{sentAt(j.at, lang)}</span></div>)}
          {!journal.list.length && <div className="mu sm">{tr('Nothing yet.')}</div>}
        </div>
        <More k="journal" more={journal.more} n={journal.n} shown={journal.list.length} />
      </section>
    </div></section>
  );
}
