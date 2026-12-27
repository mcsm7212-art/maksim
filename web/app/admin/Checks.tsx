import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import ConfirmStep from '@/components/ConfirmStep';
import CslbMark, { type CslbAuto } from '@/components/CslbMark';
import Press, { PressStep } from '@/components/Press';
import { TRADES, tradeLabel, type Trade } from '@/lib/catalog';
import { cslbNo } from '@/lib/claims';
import { extList } from '@/lib/ext-sites';
import { yearsWord, type Lang, type T } from '@/lib/i18n-base';
import { namesMatch } from '@/lib/names';
import { usdShort } from '@/lib/money';
import { ourFile } from '@/lib/photos';
import { shownName } from '@/lib/shown-name';
import { dateLabel } from '@/lib/time';
import { approveCompany, approvePro, extOk, extRemove, licenseEnded, licenseFound, licenseNotFound, refusePage, warnPerson } from './actions';
import { whySay } from '@/lib/refusal';
import { NO_VISITS, stoodOf, type Needs, type Person, type Queue, type Stood, type Twin, type Visits } from './data';
import Reach from './Reach';
import { textLang } from '@/lib/text-lang';

/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
type Say = { tr: T; lang: Lang };
export const cslbUrl = (n: string) => `https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/LicenseDetail.aspx?LicNum=${encodeURIComponent(n)}`;
/** What the cards of the pros and the companies ask the database for. `card`: a mark of everything the card says (pro_card, company_card,
 *  0112), and of the page behind it: a decision is about the page as it was read. */
export const PRO_COLS = 'id, slug, display_name, business_name, trade, custom_trade, status, license_no, license_status, photo_url, figure_url, area, bio, years_exp, trip_fee, min_job, urgent_ok, urgent_fee, public_phone, insured, insurance_claimed, insurance_kind, id_verified, service_polygon, base_lat, created_at, company_id, card:pro_card, company:companies(name, license_no, status), services:pro_services(count), own:pro_custom_services(count), work:pro_photos(count)';
export const CO_COLS = 'id, slug, name, trade, status, license_no, city, about, logo_url, created_at, owner_id, card:company_card';
// a technician whose own number goes: nothing is closed
const STAY = 'The license of {company} covers the jobs, so they stay open. The pro gets a note.';
const many = (x: any) => Number(x?.[0]?.count ?? 0);
export const Num = ({ n, tr }: { n: string; tr: T }) => <a href={cslbUrl(n)} target="_blank" rel="noreferrer">#{n} ({tr('check on CSLB')})</a>;

/** The same license number on another checked page: whose page it is (twinsOf). A second page gets it only after this was read. */
const twinSay = (x: Twin, tr: T) => tr('This number already stands on the checked page of {name}.', { name: x.name });
export const Twins = ({ list, tr }: { list?: Twin[]; tr: T }) => (list?.length ? <span className="note sm">{list.map((x) => <span key={x.id} style={{ display: 'block' }}>⚠ {twinSay(x, tr)} <Link className="tap" href={`/${x.kind}/${x.slug}`} target="_blank" aria-label={`${tr(x.kind === 'pro' ? 'Open profile' : 'Open the company page')}: ${x.name}`}>{tr(x.kind === 'pro' ? 'Open profile' : 'Open the company page')} ↗</Link></span>)}</span> : null);
/** The pages that were named, for the action to compare with the ones of now (unseenTwin). */
const twinIds = (list?: Twin[]) => (list ?? []).map((x) => x.id).join(' ');

const invitesSay = (tr: T, n = 0) => (n > 0 ? tr('Job invites that will be closed: {n}. The colleagues who count on them get a note.', { n }) : '');
/** What goes with a pro's own license number, in words. */
const needSay = (tr: T, v?: Needs) => [v?.visits ? tr('Open visits that need this license: {n}. They cannot start then, and the clients get a note.', { n: v.visits }) : '', invitesSay(tr, v?.invites)].filter(Boolean).map((x) => ` ${x}`).join('');
/** What stopping a page does to its visits, in words. `office`: the checked company that gives them to another technician. */
const visitsSay = (tr: T, v: Visits | undefined, office: string | null) => {
  if (!v) return ''; const back = office ? v.back : 0, closes = v.closes + v.back - back;
  return [closes ? tr('Open visits that will be closed: {n}. The clients get a note.', { n: closes }) : '', back ? tr('Open visits that go back to the office of {company}: {n}. The clients get a note.', { company: office!, n: back }) : '',
    v.quotes ? tr('Open quotes that will be closed: {n}. The clients get a note.', { n: v.quotes }) : '', invitesSay(tr, v.invites), v.on ? tr('Under way right now: {n}. These visits go on.', { n: v.on }) : ''].filter(Boolean).join(' ') || tr('There are no open visits.');
};

/** "Do not approve", "Refuse again" or "Stop this page": says first what happens, and does not go without the reason the person will read. */
export function RefuseStep({ page, at, tr, className = 'btn ghost' }: { page: NonNullable<Person['page']>; at: Queue; tr: T; className?: string }) {
  const { kind, id, name, status, office, visits, refused, asked, card } = page; const open = status === 'verified', again = status === 'suspended';
  return <ConfirmStep act={refusePage} must fields={{ kind, id, at, was: status, refused, asked, ...(card ? { card } : {}) }} label={tr(open ? 'Stop this page' : again ? 'Refuse again' : 'Do not approve')} who={name} className={className}
    ask={tr(open ? 'Stop the page of {name}?' : 'Do not approve {name}?', { name })}
    note={again ? tr('The page stays closed. A new request to look again is possible once a day.') : `${tr('Clients will not see the page.')} ${visitsSay(tr, visits, office)}`}
    words={tr(kind === 'company' ? 'Why (the company reads these words)' : 'Why (the pro reads these words)')} yes={tr(open ? 'Yes, stop the page' : 'Yes, do not approve')} />;
}
/** Under a report: what the rules allow with the person it is about (/rules#limits). A client has no page to stop. */
export function PersonTools({ p, at, tr }: { p: Person | undefined; at: Queue; tr: T }) {
  if (!p) return null;
  const name = shownName(p.name, tr);
  if (p.gone && !p.page) return <p className="mu sm" style={{ margin: 0 }}>{tr('This person closed the account, so there is nobody to write to or to warn.')}</p>;
  return (
    <div className="adm-person">
      <span className="mu sm">{tr('About {name}:', { name: p.page?.name ?? name })}</span>
      <ConfirmStep act={warnPerson} must fields={{ id: p.id }} label={tr('Send a warning')} who={name} className="btn ghost sm"
        ask={tr('Send a warning to {name}?', { name })} note={tr('It comes as a note with your reason and the rules of the site.')} words={tr('Why (this person reads these words)')} yes={tr('Yes, send the warning')} />
      {p.page && (p.page.status === 'suspended' ? <span className="badge n">{tr('The page is closed')}</span> : <RefuseStep page={p.page} at={at} tr={tr} className="btn ghost sm" />)}
    </div>);
}

/** Refused before and asks again: the old reason and what the person says now. */
export type Refused = { reason: string; at: string; again_at: string | null; again_words: string | null };
const RefusedSay = ({ r, tr, lang }: { r: Refused } & Say) => (<>
  <span className="sm"><b>{tr('Why:')}</b> <span className="rep-text">{whySay(r.reason, tr)}</span> <span className="mu xs">· {dateLabel(r.at, lang)}</span></span>
  {r.again_at && <span className="note sm"><b>{tr('Asks to look again:')}</b> <span className="rep-text" lang={textLang(r.again_words)}>{tr('“{q}”', { q: r.again_words ?? '' })}</span> <span className="mu xs">· {dateLabel(r.again_at, lang)}</span></span>}</>);
/** What stands on a card beside its question, for the database to compare (card_moved, 0112), and the mark of what the card says. */
const Card = ({ status, refused, asked, card }: { status: string; card?: string | null } & Stood) => <><input type="hidden" name="was" value={status} /><input type="hidden" name="refused" value={refused} /><input type="hidden" name="asked" value={asked} />{card && <input type="hidden" name="card" value={card} />}</>;
/** The words of the page, as clients read them. */
const Words = ({ text }: { text?: string | null }) => (text?.trim() ? <span className="sm rep-text" lang="en">“{text.trim()}”</span> : null);
/** The kinds of insurance a paper can name (the page of the pro names it: lib/insurance.ts). */
export const KINDS = { liability: 'General liability', workers_comp: 'Workers’ compensation', both: 'General liability and workers’ compensation' } as const;
/** The pictures clients see of a pro, as the database writes them (pro_face, 0112): an ID is compared with these. */
export const faceOf = (p: { photo_url?: string | null; figure_url?: string | null }) => [p.photo_url, p.figure_url].filter(Boolean).join(' ');
/** The name and the pictures an ID is compared with, and the hidden words that say which ones they were. */
export function Who({ p, children }: { p: any; children: React.ReactNode }) {
  return <div className="adm-who"><input type="hidden" name="name" value={p.display_name} /><input type="hidden" name="face" value={faceOf(p)} />
    {[ourFile(p.photo_url), ourFile(p.figure_url)].map((u) => u && <img key={u} src={u} alt="" />)}<div>{children}</div></div>;
}
/** There is a picture to compare an ID with, and every one is a file of the site: a picture on another site can change after the check
 *  (the database gives no mark for one either, 0112). */
const hasFace = (p: { photo_url?: string | null; figure_url?: string | null }) => { const u = [p.photo_url, p.figure_url].filter(Boolean); return u.length > 0 && u.every((x) => ourFile(x)); };
/** The tick for the ID. (With another name or photo, or a mark changed in another window, it is a new one: a tick made for the old photo
 *  does not stay.) `now`: what the open page says about it (TeamBox). There a mark from before can be taken off without a photo too. */
export function IdTick({ p, now, tr }: { p: any; now?: React.ReactNode; tr: T }) {
  if (!hasFace(p) && !(now && p.id_verified)) return <span className="note sm">{tr(now ? 'There is no photo on the page yet, so there is nothing to compare an ID with.' : 'There is no photo on the page yet, so there is nothing to compare an ID with. When there is one, you can mark the ID on the page of the pro.')}</span>;
  return <label className="rep-opt" key={`${p.id_verified} ${p.display_name} ${faceOf(p)}`}><input type="checkbox" name="id_ok" defaultChecked={Boolean(p.id_verified)} /> <span>{tr('ID matches the name and the photo')}{now}</span></label>;
}
/** Nobody asked again: the card is one line with the reason, and the check itself is folded. */
const shut = (r?: Refused | null): r is Refused => Boolean(r && !r.again_at);

/** A pro to check: who it is, what is missing, the license, the boxes for what was seen, and the two answers. */
export function ProCheck({ p, r, at, auto = null, visits, twins, tr, lang }: { p: any; r?: Refused | null; at: Queue; /** What the official list says of the number now. */ auto?: CslbAuto; visits?: Visits; twins?: Twin[] } & Say) {
  const own: string = p.license_no ?? ''; const co = p.company as { name: string; license_no: string | null; status: string } | null;
  const miss = [!ourFile(p.photo_url) && tr('a photo'), !many(p.services) && !many(p.own) && tr('prices'), !p.service_polygon && p.base_lat == null && tr('a work area on the map'), !many(p.work) && tr('photos of their work'), !p.bio && tr('a few words about themselves')].filter(Boolean);
  // the conditions and the phone the page names: an approval is for them too (pro_card, 0112)
  const terms = [Number(p.trip_fee) > 0 && `${tr('Visit fee')}: ${usdShort(Number(p.trip_fee))}`, Number(p.min_job) > 0 && tr('smallest job {sum}', { sum: usdShort(Number(p.min_job)) }),
    p.urgent_ok && (Number(p.urgent_fee) > 0 ? tr('Takes urgent calls · +{fee} call-out', { fee: usdShort(Number(p.urgent_fee)) }) : tr('Takes urgent calls')), p.public_phone && `📞 ${p.public_phone}`].filter(Boolean);
  const form = (
    <ActionForm action={approvePro} className="list" keep who={p.display_name}>
      <input type="hidden" name="id" value={p.id} /><input type="hidden" name="lic" value={own} /><input type="hidden" name="twins" value={twinIds(twins)} /><input type="hidden" name="at" value={at} /><Card status={p.status} card={p.card} {...stoodOf(r)} />
      <Who p={p}>
          <b>{p.display_name}</b> <span className="mu sm">· {tr(tradeLabel({ trade: p.trade as Trade, customTrade: p.custom_trade }))}{p.area ? ` · ${p.area}` : ''}{Number(p.years_exp) > 0 ? ` · ${p.years_exp} ${yearsWord(p.years_exp, lang)}` : ''} · {tr('on the site since {date}', { date: dateLabel(p.created_at, lang) })}</span><br />
          <span className="sm">{co ? tr(co.status === 'verified' ? 'Technician of {company}' : 'Technician of {company} (this company is not checked yet)', { company: co.name }) : p.business_name ? `${tr('Business name')}: ${p.business_name}` : tr('Independent')}</span><br />
          <Link className="sm tap" href={`/pro/${p.slug}`} target="_blank" aria-label={`${tr('Open profile')}: ${p.display_name}`}>{tr('Open profile')} ↗</Link>
      </Who>
      <Words text={p.bio} />
      {terms.length > 0 && <span className="sm">{terms.join(' · ')}</span>}
      {r?.again_at && <RefusedSay r={r} tr={tr} lang={lang} />}
      {miss.length > 0 && <span className="sm"><b>{tr('Still missing:')}</b> {miss.join(', ')}</span>}
      <span className="sm">{own ? <><b>{tr('License')}:</b> <Num n={own} tr={tr} /></> : co?.license_no ? <><b>{tr('License of the company')}:</b> <Num n={co.license_no} tr={tr} /></> : <b>{tr('No license: jobs under $1,000 only.')}</b>}</span>
      {own && <CslbMark a={auto} admin proName={p.display_name} />}
      <Twins list={twins} tr={tr} />
      <div className="adm-boxes">
        {/* (ticked beforehand only when the official list says yes to the number and to the name, and no other page has the number. A license confirmed here before under a class that the list does
            not show like that counts as long as the list calls it active: it may have ended while the page was closed. Never beside the red line "in the name of another": components/CslbMark) */}
        {own && <label className="rep-opt"><input type="checkbox" name="license_ok" defaultChecked={!twins?.length && (auto?.result === 'ok' || (auto?.result === 'class' && p.license_status === 'verified')) && namesMatch(p.display_name, auto.name, auto.name2)} /> <span>{tr('License active and name matches')}<span className="mu xs"><br />{Boolean(twins?.length) && <>{tr('Tick it only if both pages may have this license.')}<br /></>}{co?.status === 'verified' ? tr('Without the tick the number is removed: the license of {company} covers the jobs.', { company: co.name }) : tr('Without the tick the number is removed: jobs under $1,000 only.')}</span></span></label>}
        <IdTick p={p} tr={tr} />
        <label className="rep-opt"><input type="checkbox" name="insured_ok" defaultChecked={Boolean(p.insured)} /> <span>{tr('Insurance seen')}{p.insurance_claimed && <span className="mu xs"> · {tr('the pro says they are insured')}</span>}</span></label>
        {/* The kind of insurance on the document: the public page names it ("Liability insurance · seen Dec 2026"). */}
        <select className="inp" name="insurance_kind" defaultValue={p.insurance_kind ?? ''} aria-label={tr('Kind of insurance seen')}>
          <option value="">{tr('Kind of insurance seen')}</option>{Object.entries(KINDS).map(([k, say]) => <option key={k} value={k}>{tr(say)}</option>)}
        </select>
      </div>
      <button className="btn" aria-label={`${tr('Approve')}: ${p.display_name}`}>{tr('Approve')}</button>
    </ActionForm>);
  const no = <RefuseStep key={r?.at} page={{ kind: 'pro', id: p.id, name: p.display_name, status: p.status, office: co?.status === 'verified' ? co.name : null, visits: visits ?? NO_VISITS, card: p.card ?? '', ...stoodOf(r) }} at={at} tr={tr} />;
  const reach = <Reach who={p.id} name={p.display_name} />;
  if (shut(r)) return <Closed name={p.display_name} what={tr(tradeLabel({ trade: p.trade as Trade, customTrade: p.custom_trade }))} r={r} reach={reach} tr={tr} lang={lang}>{form}</Closed>;
  return <article className="card formcard">{form}{no}{reach}</article>;
}
/** A company to check: its license number, what the official list says about it, and the two answers. */
export function CompanyCheck({ c, r, at, auto, visits, twins, tr, lang }: { c: any; r?: Refused | null; at: Queue; auto?: CslbAuto; visits?: Visits; twins?: Twin[] } & Say) {
  const trade = tr(TRADES[c.trade as Trade]?.name ?? '');
  const form = (
    <ActionForm action={approveCompany} className="list" keep who={c.name}>
      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="name" value={c.name} /><input type="hidden" name="lic" value={c.license_no ?? ''} /><input type="hidden" name="twins" value={twinIds(twins)} /><input type="hidden" name="at" value={at} /><Card status={c.status} card={c.card} {...stoodOf(r)} />
      <div className="adm-who">{ourFile(c.logo_url) && <img src={c.logo_url} alt="" />}<div><b>{c.name}</b> <span className="mu sm">· {trade}{c.city ? ` · ${c.city}` : ''} · {tr('on the site since {date}', { date: dateLabel(c.created_at, lang) })}</span><br />
        <Link className="sm tap" href={`/company/${c.slug}`} target="_blank" aria-label={`${tr('Open the company page')}: ${c.name}`}>{tr('Open the company page')} ↗</Link></div></div>
      <Words text={c.about} />
      {r?.again_at && <RefusedSay r={r} tr={tr} lang={lang} />}
      {cslbNo(c.license_no) ? <><span className="sm"><b>{tr('License')}:</b> <Num n={c.license_no} tr={tr} /></span><CslbMark a={auto ?? null} admin company /><Twins list={twins} tr={tr} />
        {Boolean(twins?.length) && <label className="rep-opt"><input type="checkbox" name="both" required /> <span>{tr('Both pages may have this license')}</span></label>}<button className="btn" aria-label={`${tr('Approve')}: ${c.name}`}>{tr('Approve')}</button></>
        : <span className="note sm">{tr('No right license number: a company cannot be approved without one. Refuse it and write that the number is needed.')}</span>}
    </ActionForm>);
  const no = <RefuseStep key={r?.at} page={{ kind: 'company', id: c.id, name: c.name, status: c.status, office: null, visits: visits ?? NO_VISITS, card: c.card ?? '', ...stoodOf(r) }} at={at} tr={tr} />;
  const reach = c.owner_id ? <Reach who={c.owner_id} name={c.name} company /> : null;
  if (shut(r)) return <Closed name={c.name} what={trade} r={r} reach={reach} tr={tr} lang={lang}>{form}</Closed>;
  return <article className="card formcard">{form}{no}{reach}</article>;
}
/** Refused or stopped, and nobody asked again: who, why and when; the check opens with a tap. */
function Closed({ name, what, r, reach, children, tr, lang }: { name: string; what: string; r: Refused; reach: React.ReactNode; children: React.ReactNode } & Say) {
  return (
    <article className="card formcard">
      <span><b>{name}</b> <span className="mu sm">· {what}</span></span>
      <RefusedSay r={r} tr={tr} lang={lang} />
      <details className="rep-ask"><summary className="btn ghost sm" aria-label={`${tr('Approve after all')}: ${name}`}>{tr('Approve after all')}</summary><div style={{ marginTop: 14 }}>{children}</div></details>
      {reach}
    </article>);
}

/** A number sent by a pro whose page is open already: it is compared with the name on the card. `covered`: the checked company whose license covers the jobs without it. */
export function LicenseCheck({ p, auto = null, covered, twins, needs, tr }: { p: any; auto?: CslbAuto; covered?: string; twins?: Twin[]; needs?: Needs; tr: T }) {
  const fields = { id: p.id as string, lic: (p.license_no ?? '') as string, name: p.display_name as string };
  // "Confirm" is the highlighted button only when the list agrees: never right under "do not confirm it".
  const fits = auto?.result === 'ok' && namesMatch(p.display_name, auto.name, auto.name2);
  return (
    <article className="card formcard lic-q">
      <span><Link href={`/pro/${p.slug}`} target="_blank"><b>{p.display_name}</b></Link> <span className="mu sm">· {tr(tradeLabel({ trade: p.trade as Trade, customTrade: p.custom_trade }))} · {tr('wants license')} <b>#{p.license_no}</b> ({TRADES[p.trade as Trade]?.license || 'B'})</span></span>
      <CslbMark a={auto} admin proName={p.display_name} />
      <Twins list={twins} tr={tr} />
      <span className="sm">{tr('Check: the license is active, the class fits the trade, the name matches the pro.')}<br /><a className="tap" href={cslbUrl(p.license_no)} target="_blank" rel="noreferrer" aria-label={`${tr('Open in CSLB')}: ${p.display_name}`}>{tr('Open in CSLB')} ↗</a></span>
      <div className="chips">
        {/* a number that another checked page has is confirmed only after a question that names that page */}
        {twins?.length ? <PressStep act={licenseFound} fields={{ ...fields, twins: twinIds(twins) }} label={`✓ ${tr('Confirm')}`} who={p.display_name} ask={tr('Confirm the license #{n} for {name}?', { n: fields.lic, name: p.display_name })}
          note={`${twins.map((x) => twinSay(x, tr)).join(' ')} ${tr('Confirm it only if both pages may have this license.')}`} yes={tr('Yes, confirm the license')} />
          : <Press action={licenseFound}>{Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}<button className={fits ? 'btn' : 'btn ghost'} aria-label={`${tr('Confirm')}: ${p.display_name}`}>✓ {tr('Confirm')}</button></Press>}
        <PressStep act={licenseNotFound} fields={fields} label={`✕ ${tr('Do not confirm')}`} who={p.display_name} ask={tr('Remove the number #{n}?', { n: fields.lic })}
          note={`${covered ? tr(STAY, { company: covered }) : tr('Jobs of $1,000 or more and jobs with a permit are closed until the pro sends a right number. The pro gets a note.')}${needSay(tr, needs)}`} yes={tr('Yes, remove the number')} />
      </div>
      <Reach who={p.id} name={p.display_name} />
    </article>);
}
/** A license that was confirmed once and is not active in the official list now. `who`: the pro, or the owner of the company. */
export function LicenseEnded({ x, who, visits, covered, needs, tr }: { x: any; who?: string | null; visits?: Visits; covered?: string; needs?: Needs; tr: T }) {
  const co = x.kind === 'company'; const fields = { kind: x.kind as string, id: x.id as string, lic: x.license_no as string };
  return (
    <article className="card formcard lic-q">
      <span><Link href={co ? `/company/${x.slug}` : `/pro/${x.slug}`} target="_blank"><b>{x.name}</b></Link> <span className="mu sm">· {co && `${tr('Company')} · `}{tr('License')} <b>#{x.license_no}</b></span></span>
      <CslbMark a={x.found} />
      <span className="sm">{tr('Is this license still active? Look at the CSLB site: the list can be a few days late.')}<br /><a className="tap" href={cslbUrl(x.license_no)} target="_blank" rel="noreferrer" aria-label={`${tr('Open in CSLB')}: ${x.name}`}>{tr('Open in CSLB')} ↗</a></span>
      <div className="chips">
        <Press action={licenseEnded}>{Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}<button className="btn" aria-label={`${tr('Still active')}: ${x.name}`}>✓ {tr('Still active')}</button></Press>
        <PressStep act={licenseEnded} fields={{ ...fields, gone: '1' }} label={`✕ ${tr('It ended')}`} who={x.name} ask={tr('Has the license of {name} ended?', { name: x.name })}
          note={co ? `${tr('Clients will not see the company page until a number that is active is sent.')} ${visitsSay(tr, visits, null)}` : `${covered ? tr(STAY, { company: covered }) : tr('Jobs of $1,000 or more and jobs with a permit are closed until the pro sends an active number. The pro gets a note.')}${needSay(tr, needs)}`} yes={tr('Yes, it ended')} />
      </div>
      {who && <Reach who={who} name={x.name} company={co} />}
    </article>);
}
/** Links to the pro's own profiles on other sites. */
export function LinksCheck({ p, tr }: { p: any; tr: T }) {
  const links = JSON.stringify(p.ext_links);
  return (
    <article className="card formcard lic-q">
      <span><Link href={`/pro/${p.slug}`} target="_blank"><b>{p.display_name}</b></Link> <span className="mu sm">· {tr(tradeLabel({ trade: p.trade as Trade, customTrade: p.custom_trade }))}{p.area ? ` · ${p.area}` : ''}</span></span>
      <span className="chips">{extList(p.ext_links).map((x) => <a key={x.key} className="tap" href={x.url} target="_blank" rel="noreferrer" aria-label={`${x.name}: ${p.display_name}`}>{x.name} ↗</a>)}</span>
      <span className="mu xs">{tr('Check: the same name, trade and city as the pro.')}</span>
      <div className="chips">
        <Press action={extOk}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="links" value={links} /><button className="btn" aria-label={`${tr('These are theirs')}: ${p.display_name}`}>✓ {tr('These are theirs')}</button></Press>
        <PressStep act={extRemove} fields={{ id: p.id, links }} label={`✕ ${tr('Remove links')}`} who={p.display_name} ask={tr('Remove these links?')} note={tr('The pro gets a note and can add the right ones.')} yes={tr('Yes, remove them')} />
      </div>
      <Reach who={p.id} name={p.display_name} />
    </article>);
}
