import { getTheme } from '@/lib/theme';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import AskCheck from '@/components/AskCheck';
import BackToResults from '@/components/BackToResults';
import Icon from '@/components/Icon';
import LicenseTag from '@/components/LicenseTag';
import { inTurn } from '@/components/LineCard';
import ProCard, { atLeast, mayTake, proPrice } from '@/components/ProCard';
import { takesVisits } from '@/lib/pro-price';
import Stars from '@/components/Stars';
import { canTakeJob, priceUnit, serviceById, TRADES, usd } from '@/lib/catalog';
import { getMe } from '@/lib/auth';
import { guideKey } from '@/lib/guide-context';
import { navKind } from '@/lib/mode';
import { getCompany, listPros, movedTo, openSlots, withBusy } from '@/lib/data';
import { jobWords } from '@/lib/job-name';
import Press from '@/components/Press';
import { openChat } from '@/app/messages/actions';
import TeamBox from '@/app/admin/TeamBox';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { showStars, STARS_MIN } from '@/lib/levels';
import { getLoc, placeForLink } from '@/lib/loc';
import { signInAgain } from '@/lib/again';
import { officeBookable, pauseOf, whyNobody } from '@/lib/office';
import { thumbOf } from '@/lib/photo-info';
import { read } from '@/lib/read';
import { refusalOf } from '@/lib/refusal';
import { SITE } from '@/lib/seo';
import { shownName } from '@/lib/shown-name';
import { dateLabel, monthLabel } from '@/lib/time';
import { callName } from '@/lib/display-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import type { Pro } from '@/lib/types';
import { textLang } from '@/lib/text-lang';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// What kind of business it is, for Google (as on a pro's page).
const LD_TYPE: Record<string, string> = { plumbing: 'Plumber', electrical: 'Electrician', handyman: 'HomeAndConstructionBusiness', construction: 'GeneralContractor' };

// The license line goes wherever a contractor advertises in California, link previews included.
const licText = (c: { license: string | null; licenseState?: string }) => c.license ? `CSLB #${c.license}.`
  : c.licenseState === 'pending' ? 'License not checked yet: jobs under $1,000.' : 'No contractor license: jobs under $1,000.';

/** Of these technicians, the one whose own price for the job is the lowest, with the number that stands for it; null when
 *  none of them set a price. `min`: the technician's smallest job, when it is above their price. */
function cheapest(team: Pro[], id: string): { pro: Pro; price: number; min: number | null } | null {
  return team.flatMap((pro) => {
    const own = proPrice(pro, id), price = atLeast(pro, own, id);
    return price == null ? [] : [{ pro, price, min: pro.minJob != null && pro.minJob > own! ? pro.minJob : null }];
  }).sort((a, b) => a.price - b.price)[0] ?? null;
}

export async function generateMetadata({ params }: Props) {
  const c = await getCompany((await params).slug), lang = await getLang(), tr = makeT(lang);
  if (!c) return { title: tr('Company not found'), robots: { index: false } };
  if (c.isDemo) return { title: `${c.name} · ${tr('Demo profile')}`, robots: { index: false, follow: false } };
  const trade = TRADES[c.trade].name;
  const rating = showStars(c) ? ` ★ ${c.rating!.toFixed(1)} (${c.reviewCount} reviews).` : c.reviewCount > 0 ? ` ${c.reviewCount} review${c.reviewCount > 1 ? 's' : ''}.` : '';
  const description = `${c.name}: ${trade.toLowerCase()} company${c.city ? ` in ${c.city}` : ''}, Bay Area. ${licText(c)}${rating} ${c.about}`.trim().slice(0, 300);
  const url = `${SITE}/company/${c.slug}`;
  const image = c.logoUrl ?? '/og.png'; // the picture of a link: the logo, else the site's own (a link never goes out bare)
  // The tab in the reader's language; what search engines and chats show of a link stays in English.
  const what = tr('{trade} company', { trade: lang === 'en' ? trade : tr(trade).toLocaleLowerCase(lang) });
  return {
    title: `${c.name} · ${c.city ? tr('{trade} in {area}', { trade: what, area: c.city }) : what}`, description, alternates: { canonical: url },
    openGraph: { type: 'website', title: c.name, description, url, images: [{ url: image }] },
    twitter: { card: c.logoUrl ? 'summary' : 'summary_large_image', title: c.name, description, images: [image] },
  };
}

export default async function CompanyPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const c = await getCompany(slug);
  if (!c) notFound();
  if (c.slug !== slug) redirect(movedTo(`/company/${c.slug}`, sp)); // capital letters in the address
  const city = placeForLink(sp.loc);
  const where = city ? `&loc=${encodeURIComponent(city)}` : '';
  const [people, lang, theme, loc, me] = await Promise.all([listPros({ companySlug: slug }), getLang(), getTheme(), getLoc(city || null), getMe()]);
  const tr = makeT(lang);
  // What a price is for when it is not the whole job: " per hour".
  const per = (id: string) => { const u = priceUnit(serviceById(id)); return u ? ` ${tr(u)}` : ''; };
  const kind = await navKind(me), member = me?.companies.find((x) => x.id === c.id);
  const officeView = kind === 'company' && !!member && member.role !== 'technician';
  const technician = kind === 'pro' && member?.role === 'technician';
  const hiring = !member && (kind === 'guest' || kind === 'client');
  // The team in the order of every list of the site: a good reputation first, then the nearest to the client. Each with the
  // times that are taken: the card shows a client the first free one (its own people book nobody here).
  const team = inTurn(hiring ? await withBusy(people) : people, loc.pt);
  // A technician who paused with "Do not show me to new clients" is not on this page: no card, no photos, no name, not for
  // Google either. The rating, the license rules and "can somebody come" go by the whole team, and its own office sees it whole.
  const seen = officeView ? team : team.filter((p) => p.accepting || !p.hidePaused), shown = new Set(seen.map((p) => p.id));
  const sb = isLive() && c.id ? await supabaseServer() : null;
  const [os, row, takes, refusal] = await Promise.all([
    // The office has its own score (how the visit was organized), apart from the technicians' work. Published reviews only (RLS).
    sb ? sb.from('reviews').select('office_score').eq('company_id', c.id).not('office_score', 'is', null)
      .lte('publish_at', new Date().toISOString()).eq('hidden', false).limit(10000).then((r) => (read(r) ?? []) as { office_score: number }[]) : [],
    sb ? sb.from('companies').select('status, license_no, license_checked_at').eq('id', c.id).maybeSingle().then((r) => read(r) as { status: string; license_no: string | null; license_checked_at: string | null } | null) : null,
    // Clients can ask for a visit now: the one rule of this page, the booking form and the chat with the office.
    sb ? officeBookable(sb, c.id) : true,
    officeView ? refusalOf('company', c.id) : null,
  ]);
  const officeN = os.length; const officeAvg = officeN ? os.reduce((n, r) => n + Number(r.office_score), 0) / officeN : null;
  // A company that is not checked yet, or was stopped, opens only for its own people and the admins: they read that clients do not see it.
  const closed = row && row.status !== 'verified' ? row.status : null;

  // Everything below comes from the checked technicians: their work photos, where they work, their prices, their reviews.
  const photos = seen.flatMap((p) => p.photos.filter((x) => !x.url.startsWith('demo:')).map((x) => ({ ...x, pro: p }))).slice(0, 12);
  const areas = [...new Set([c.city, ...seen.map((p) => p.area)].map((a) => (a ?? '').trim()).filter(Boolean))];
  // New requests go only to technicians taking new jobs (the team list and the rating keep everyone checked).
  const bookable = takes && !closed ? team.filter((p) => takesVisits(p) && !p.isDemo) : [];
  // Its own office reads why nobody can be booked, with the way to the team.
  const nobody = officeView && !closed && !bookable.length && sb ? whyNobody((read(await sb.from('pros').select('status, accepting, paused_until').eq('company_id', c.id)) ?? []).map((p) => ({ onTeam: true, status: p.status as string, ...pauseOf(p) }))) : null;
  /** The technician has the job in their list and may take it (a job that needs a license only with one). */
  const does = (p: Pro, id: string) => p.services.some((s) => s.id === id) && mayTake(p, id);
  // The job the client came with (?svc=…, from the results or a link). Only a one-person business works without a
  // license: a job that needs one is not theirs, one line says so and the page stays as it is without the job.
  const asked = serviceById([sp.svc].flat()[0] ?? '');
  const houseKey = hiring && sp.h ? guideKey(asked?.id, sp.h) : undefined;
  // A company lists many jobs. Keep the room only for the one the visitor picked.
  const room = (id?: string) => houseKey && id === asked?.id ? `&h=${encodeURIComponent(houseKey)}` : '';
  const beyond = Boolean(asked && !c.license && (team.length ? !team.some((p) => mayTake(p, asked.id)) : !canTakeJob(c, asked)));
  const svc = beyond ? undefined : asked;
  // Who does it, and the lowest price they set. As in the results, those taking jobs now speak for the company, not a
  // paused colleague.
  const able = svc ? seen.filter((p) => does(p, svc.id)) : []; const ready = able.filter((p) => takesVisits(p) && !p.isDemo);
  const rest = seen.filter((p) => !able.includes(p));
  // Somebody does it, but asked not to be shown while they take no new jobs: "nobody lists this job" would not be true.
  const away = Boolean(svc && !able.length && team.some((p) => does(p, svc.id)));
  // A job of another trade that nobody here lists: the office's request form has only the company's own trade, so nothing is promised.
  const elsewhere = Boolean(svc && svc.trade !== c.trade && !able.length);
  const price = svc ? cheapest(ready.length ? ready : able, svc.id) : null;
  // One row per job a bookable technician does: the lowest price a technician set (their smallest job counted), and the
  // row books that technician at that price. Only prices the technicians set are shown (the owner's rule, 24 Dec 2026).
  const jobs = [...new Set(bookable.flatMap((p) => p.services.map((s) => s.id)))].flatMap((id) => {
    const s = serviceById(id); const who = bookable.filter((p) => does(p, id));
    return s && who.length ? [{ id, trade: s.trade, name: svcName(s, lang), best: cheapest(who, id) }] : [];
  });
  const prices = jobs.flatMap(({ best, ...j }) => (best ? [{ ...j, ...best }] : [])).sort((a, b) => a.price - b.price).slice(0, 12);
  // Jobs nobody priced: no number, only their names, each leading to the office's request form for that job.
  // (a job of another trade that nobody priced is left out: the office's booking form lists the company's own trade)
  const onAsk = jobs.filter((j) => !j.best && j.trade === c.trade).sort((a, b) => a.name.localeCompare(b.name, lang));
  // The latest reviews of the team's work, each with the technician it is about (bad ones too: nothing is filtered; one who
  // is not shown now is not named).
  const latest = team.flatMap((p) => p.reviews.map((r) => ({ ...r, pro: p }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  // Which office wrote a reply, and a job named in the pro's own words: the lists of pros do not ask for them
  // (lib/data.ts), so this page asks for the few reviews it shows.
  const extra: any[] = sb && latest.length ? read(await sb.from('reviews').select('id, review_job, review_replies(office_name)').in('id', latest.map((r) => r.id))) ?? [] : [];
  const fromOffice = new Map(extra.map((x) => [x.id as string, (Array.isArray(x.review_replies) ? x.review_replies[0] : x.review_replies)?.office_name as string | null | undefined]));
  const reviews = latest.map((r) => ({ ...r, service: (extra.find((x) => x.id === r.id)?.review_job as string | null) ?? r.service }));
  const solo = team.length === 1 ? seen[0] ?? null : null;
  /** The office's request form, with the job already chosen in it. */
  const office = (id?: string) => `/book?company=${c.slug}${id ? `&svc=${id}` : ''}${where}${room(id)}`;
  const paused = closed ? tr('New visits open after NovaFides has approved the company.')
    : !team.length ? tr('This company has no checked technician here yet, so a visit cannot be requested. Ask the office in the chat who can come.') : solo ? tr('{name} is not taking new jobs right now. You can still chat with the office.', { name: callName(solo.name) })
    : tr('No technician is taking new jobs right now. You can still chat with the office.');
  const officeSays = solo ? tr('{company} has one technician: {name} comes to your visit.', { company: c.name, name: solo.name })
    : tr('The office picks an available technician. You see who is coming in your order before the visit.');
  // An estimate is a chat with the office: the booking form makes estimates only with a pro.
  const estimate = tr('To ask about a price, write to the office below.');

  // The job the client came with: its name, the price a technician here set and the two ways to ask, right under the
  // company's name, so all of it is on the first screen of a phone.
  const jobBox = hiring && svc && (
    <section className="card co-job" aria-labelledby="co-job-h">
      <small>{tr('What needs doing')}</small>
      <h2 id="co-job-h">{svcName(svc, lang)}</h2>
      {able.length > 0 ? <>
        <div className="co-job-price">
          {price ? <span><span className="mu sm">{tr('from')}</span> <b className="price">{usd(price.price)}</b>{per(svc.id)} <span className="mu xs">{tr('technician’s own price')}</span></span> : <b>{tr('Price on request')}</b>}
          {price?.min != null && <span className="mu xs">{tr('Takes jobs from {sum}', { sum: usd(price.min) })}</span>}
          {!price && <Link className="xs" href={`/services/${svc.id}`}>{tr('What this job usually costs')}&nbsp;→</Link>}
        </div>
        <span className="mu sm co-who">{solo ? <b>{tr('Who comes: {name}', { name: solo.name })}</b> : nForm(able.length, lang, FORMS.techsDo)}{!ready.length && bookable.length > 0 && ` · ${tr('Not taking new jobs right now')}`}</span>
      </> : team.length > 0 && <p>{away ? tr('The technicians for this job are not taking new jobs right now.') : elsewhere ? tr('No technician here lists this job. The trade of the company: {trade}.', { trade: tr(TRADES[c.trade].name) }) : tr('No technician here lists this job. The office may still take it: ask.')}</p>}
      <div className="co-ways">
        {bookable.length > 0 && !elsewhere && <Link className="btn" href={office(svc.id)}>{solo ? tr('Request a visit') : tr('Let the office choose')} <Icon name="arrow" /></Link>}
        {/* Nobody here for this job now: the others who do it. */}
        {!ready.length ? <Link className="btn ghost" href={`/search?svc=${svc.id}${where}${room(svc.id)}`}>{tr('Other pros for this job')}&nbsp;→</Link>
          : !solo && <a className="btn ghost" href="#team">{tr('Choose a technician yourself')}&nbsp;↓</a>}
      </div>
      {!(elsewhere && bookable.length > 0) && <span className="mu xs">{bookable.length > 0 ? officeSays : paused} {bookable.length > 0 && estimate}</span>}
    </section>);
  /** The company's own words (English, like every profile text: marked so a reader or translator knows), its scores, its warranty. */
  const about = <>
    {c.about && <p lang="en" style={{ maxWidth: '62ch' }}>{c.about}</p>}
    {/* Two scores side by side: the technicians' work, and how the office organized visits. Averages from 3 ratings. */}
    <div className="co-scores">
      <a className="card" href="#reviews">
        <small>{tr('Technicians’ work')}</small>
        {showStars(c) ? <span><Stars n={c.rating!} label={tr('{n} of 5 stars', { n: c.rating!.toFixed(1) })} /> <b className="num">{c.rating!.toFixed(1)}</b></span> : null}
        <span className="mu xs">{c.reviewCount > 0 ? nForm(c.reviewCount, lang, FORMS.reviewsN) : tr('No reviews yet')}</span>
      </a>
      {officeN > 0 && <div className="card">
        <small>{tr('Office')}</small>
        {officeAvg != null && officeN >= STARS_MIN ? <span><Stars n={officeAvg} label={tr('{n} of 5 stars', { n: officeAvg.toFixed(1) })} /> <b className="num">{officeAvg.toFixed(1)}</b></span> : null}
        <span className="mu xs">{nForm(officeN, lang, FORMS.ratings)} · {tr('How the office organized visits: calls, arrival windows, replacements')}</span>
      </div>}
    </div>
    {c.warrantyMonths > 0 && <div className="tchips"><span className="tchip"><Icon name="shield" size={15} />{tr('{n}-month labor warranty', { n: c.warrantyMonths })}</span></div>}
  </>;
  // The office manages incoming chats. Its technicians can write to their own office.
  const chat = officeView ? <p className="mu sm co-own">{tr('Clients write to your office with the button “Chat with the office” here. Their chats are in Messages.')} <Link href="/messages">{tr('Messages')}&nbsp;→</Link></p>
    : (hiring || technician) && <div style={{ maxWidth: 620, marginTop: 10 }}><Press action={openChat} nav><input type="hidden" name="company" value={c.slug} /><button className="btn ghost" data-again="office" style={{ width: '100%' }}><Icon name="chat" /> {tr(technician ? 'Write to the office' : 'Chat with the office')}</button></Press></div>;
  // Why the button did not open a chat (app/messages/actions sends the reason), said near the top, where the reader lands.
  const chatWhy = [sp.chat].flat()[0];
  const chatNote = !chatWhy || !(hiring || technician) ? null : chatWhy === 'signin' ? (me ? null : tr('Sign in to write to {name}.', { name: c.name }))
    : chatWhy === 'busy' ? tr('You opened too many new chats in the last 24 hours. You can open new ones later. The chats you already have stay open.')
    : chatWhy === 'blocked' || chatWhy === 'closed' ? tr('{name} does not take messages right now.', { name: c.name })
    : chatWhy === 'demo' ? tr('Demo mode: chat turns on when the database is connected.')
    : tr('The chat did not open. Press “Chat with the office” once more.');

  const url = `${SITE}/company/${c.slug}`;
  const ld = !isLive() ? null : {
    '@context': 'https://schema.org', '@type': LD_TYPE[c.trade] ?? 'HomeAndConstructionBusiness', name: c.name, url,
    logo: c.logoUrl ? new URL(c.logoUrl, SITE).toString() : undefined, description: c.about || undefined,
    address: c.city ? { '@type': 'PostalAddress', addressLocality: c.city, addressRegion: 'CA', addressCountry: 'US' } : undefined,
    areaServed: areas.length ? areas.map((name) => ({ '@type': 'City', name })) : 'San Francisco Bay Area',
    foundingDate: c.since ? String(c.since) : undefined,
    aggregateRating: showStars(c) ? { '@type': 'AggregateRating', ratingValue: c.rating!.toFixed(1), reviewCount: c.counted ?? c.reviewCount, bestRating: 5, worstRating: 1 } : undefined,
    hasCredential: c.license ? { '@type': 'EducationalOccupationalCredential', credentialCategory: 'license', name: `CSLB license ${c.license}` } : undefined,
    employee: seen.length ? seen.map((p) => ({ '@type': 'Person', name: p.name, url: `${SITE}/${p.slug}` })) : undefined,
  };
  return (
    <div className={`themed ${theme === 'light' ? 'light' : c.base}`} style={{ ['--acc' as string]: c.accent, minHeight: '70vh' }}>
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />}
      <div className="pad"><div className="in" style={{ paddingBottom: 40 }}>
        {hiring && <div className="backrow"><BackToResults fallback={asked ? `/search?svc=${asked.id}${where}${room(asked.id)}` : `/search?trade=${c.trade}${where}`} /></div>}
        {chatNote && <p className="note sm" id="chat-note" role="status" style={{ marginTop: 12 }}>{chatNote}{chatWhy === 'signin' && <> <Link href={signInAgain(`/company/${c.slug}`, 'office')}>{tr('Sign in')}&nbsp;→</Link></>}</p>}
        {closed && (refusal ? <div style={{ marginTop: 14 }}><AskCheck kind="company" id={c.id} tr={tr} lang={lang} mayAsk={me?.companies.find((x) => x.id === c.id)?.role === 'owner'} number={row?.license_no} /></div>
          : <p className="note sm" role="note" style={{ marginTop: 14 }}>{closed === 'pending' ? tr('Clients do not see this page yet: NovaFides is checking the company.') : `${tr('Clients do not see this page now')}.`}</p>)}
        {nobody && <p className="note sm" role="note" style={{ marginTop: 14 }}>{tr(nobody)}. <Link href="/business/team">{tr('Open Team')}&nbsp;→</Link></p>}
        <div className="cban">
          <div className="co-head">
            {c.logoUrl ? <img src={c.logoUrl} alt="" width={74} height={74} style={{ borderRadius: 18, objectFit: 'cover' }} />
              : <span className="cmono">{c.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}
            <div>
              <div className="eyerow"><i />{tr('{trade} company', { trade: tr(TRADES[c.trade].name) })}</div>
              <h1 style={{ margin: '6px 0 0', fontSize: 'clamp(28px,5vw,44px)' }}>{c.name}</h1>
              <div className="mu sm">{[c.city, c.since ? tr('since {y}', { y: c.since }) : ''].filter(Boolean).join(' · ')}</div>
              {/* California: the license line in the header, linked to the state record; without one, what that means. */}
              <div className="co-lic">{c.isDemo ? <span className="badge p">{tr('Demo profile')}</span> : <LicenseTag license={c.license} state={c.licenseState ?? (c.license ? 'verified' : 'none')} tr={tr} />}
                {c.license && row?.license_checked_at && <span className="hchk">{tr('license checked {date}', { date: monthLabel(row.license_checked_at, lang) })}</span>}</div>
            </div>
          </div>
          {hiring && beyond && <p className="note sm co-beyond">{tr('In California “{job}” needs a contractor license, so {name} can’t take it.', { job: svcName(asked, lang), name: c.name })} <Link href={`/search?svc=${asked!.id}${where}${room(asked!.id)}`}>{tr('Who can take it')}&nbsp;→</Link></p>}
          {jobBox ? <>{jobBox}{chat}{about}</> : <>
            {about}
            {/* Nobody to book: one card says so, instead of two ways to ask for a visit that lead nowhere. One technician: that
                person comes, so the page says so instead of offering a choice of one. */}
            {hiring && (!bookable.length ? (
              <div className="card co-solo">
                <b>{tr(team.length && !closed ? 'Nobody can be booked here right now' : 'Nobody can be booked here yet')}</b>
                <span className="mu sm">{paused}</span>
                <Link className="btn ghost" href={`/search?trade=${c.trade}${where}`}>{tr('Find another pro')}&nbsp;→</Link>
              </div>
            ) : solo ? (
              <div className="card co-solo">
                <b>{tr('Who comes: {name}', { name: solo.name })}</b>
                <span className="mu sm">{officeSays}</span>
                {/* A company's request goes to its office (it may be another person), which sends its one technician. */}
                <Link className="btn" href={office()}>{tr('Request a visit')} <Icon name="arrow" /></Link>
                <span className="mu xs">{estimate}</span>
              </div>
            ) : (
              <div className="choose2">
                <div className="card">
                  <b>{tr('Let the office choose')}</b>
                  <span className="mu sm">{officeSays}</span>
                  <Link className="btn" href={office()}>{tr('Request a visit')} <Icon name="arrow" /></Link>
                  <span className="mu xs">{estimate}</span>
                </div>
                <div className="card">
                  <b>{tr('Choose a technician yourself')}</b>
                  <span className="mu sm">{tr('{techs}. Your request goes to the one you pick.', { techs: nForm(seen.length, lang, FORMS.techs) })}</span>
                  <a className="btn ghost" href="#team">{tr('See the team')} ↓</a>
                </div>
              </div>
            ))}
            {chat}
          </>}
        </div>
        {me?.role === 'admin' && <TeamBox kind="company" id={c.id} tr={tr} lang={lang} />}

        {team.length > 0 && !seen.length && <div className="sec" id="team" style={{ paddingBottom: 0 }}>
          <h2>{tr('Team')}</h2><p className="mu">{tr('The technicians are not shown here while they are not taking new jobs.')}</p>
        </div>}
        {seen.length > 0 && <div className="sec" id="team" style={{ paddingBottom: 0 }}>
          <div className="eyebrow acc-t">{tr('Team')}</div><h2>{solo ? tr('Technician') : tr(hiring ? 'Choose a technician' : 'Technicians')}</h2>
          {/* With a job chosen: first those who do it, with their own price for it, then the rest of the team. */}
          {svc && able.length > 0 && !solo && <p className="mu sm" style={{ marginTop: -6 }}>{svcName(svc, lang)}: {nForm(able.length, lang, FORMS.techsDo)}</p>}
          <div className="list">
            {able.map((p) => <ProCard key={p.id} pro={p} loc={city} serviceId={svc!.id} houseKey={houseKey} next={openSlots(p, 7)[0] ?? null} showNext={hiring && !closed} />)}
            {svc && !solo && !elsewhere && rest.length > 0 && <h3 className="res-part">{able.length ? tr('Others on the team: this job is not in their list') : tr('They do not list this job, but they may take it: ask.')}</h3>}
            {rest.map((p) => <ProCard key={p.id} pro={p} loc={city} next={openSlots(p, 7)[0] ?? null} showNext={hiring && !closed} />)}
          </div>
        </div>}

        {photos.length > 0 && <div className="sec" id="work" style={{ paddingBottom: 0 }}>
          <h2>{tr('Work photos')} <small>{photos.length}</small></h2>
          <div className="co-photos">
            {photos.map((x) => (
              <Link key={x.id} href={`/pro/${x.pro.slug}?photo=${x.id}${where}`}>
                <img src={thumbOf(x.url)} alt={x.title || x.caption || tr('Work photo')} loading="lazy" />
                <span className="xs">{x.title ? <b lang="en">{x.title}</b> : null}<span className="mu">{x.pro.name}</span></span>
              </Link>
            ))}
          </div>
        </div>}

        {(prices.length > 0 || onAsk.length > 0) && <div className="sec" id="prices" style={{ paddingBottom: 0 }}>
          <h2>{tr('Prices')}</h2>
          {prices.length > 0 && <>
            {hiring && <p className="mu xs" style={{ marginTop: -6 }}>{tr('The lowest price a technician here set for the job: the request goes to that technician. The exact price is agreed in a quote before work starts; sales tax on materials may be added.')}</p>}
            <div className="card co-prices">
              {prices.map((p) => (
                <Link key={p.id} href={hiring ? `/book?pro=${p.pro.slug}&svc=${p.id}${where}${room(p.id)}` : `/pro/${p.pro.slug}?svc=${p.id}${where}#prices`}>
                  <span>{p.name}<br /><span className="mu xs">{tr('price set by {name}', { name: p.pro.name })}{p.min != null ? ` · ${tr('Takes jobs from {sum}', { sum: usd(p.min) })}` : ''}</span></span>
                  <b className="num">{tr('from')} {usd(p.price)}{per(p.id)}</b>
                </Link>
              ))}
            </div>
          </>}
          {onAsk.length > 0 && <p className="sm co-ask"><b>{tr('Price on request')}:</b> {(hiring ? onAsk.slice(0, 12) : onAsk).map((j, i) => <span key={j.id}>{i > 0 && ', '}{hiring ? <Link href={office(j.id)}>{j.name}</Link> : j.name}</span>)}{hiring && onAsk.length > 12 && <> <Link href={office()}>{tr('and {n} more', { n: onAsk.length - 12 })}</Link></>}</p>}
        </div>}

        <div className="sec" id="area" style={{ paddingBottom: 0 }}>
          <h2>{tr('Service area')}</h2>
          <p className="mu">{[...areas, tr('San Francisco Bay Area')].join(' · ')}</p>
        </div>

        <div className="sec" id="reviews" style={{ paddingBottom: 0 }}>
          <h2>{tr('Reviews')} <small>{c.reviewCount}</small></h2>
          {reviews.length ? <>
            <p className="mu xs" style={{ marginTop: -6 }}>{tr('The latest reviews of the team’s work. Every review is on the technician’s page.')}</p>
            <div className="list">{reviews.map((r) => (
              <div key={r.id} className="card rv">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><b>{shownName(r.who, tr)}</b><Stars n={r.stars} label={tr('{n} of 5 stars', { n: r.stars.toFixed(1) })} /></div>
                <span className="mu xs">{jobWords(r.service, lang) || tr('Job by agreement')} · {dateLabel(r.date, lang)}{shown.has(r.pro.id) && <> · <Link href={`/pro/${r.pro.slug}${city ? `?loc=${encodeURIComponent(city)}` : ''}#reviews`}>{tr('Technician: {name}', { name: r.pro.name })}</Link></>}</span>
                {r.text && <p lang={textLang(r.text)} style={{ margin: 0 }}>{r.text}</p>}
                {r.reply && <div className="reply" lang={textLang(r.reply)}><b className="xs acc-t" style={{ display: 'block' }} lang={lang}>{fromOffice.get(r.id) ? tr('Reply from the office of {company}', { company: fromOffice.get(r.id)! }) : shown.has(r.pro.id) ? tr('Reply from {name}', { name: callName(r.pro.name) }) : tr('Reply')}{r.replyDate ? ` · ${dateLabel(r.replyDate, lang)}` : ''}</b>{r.reply}</div>}
              </div>
            ))}</div>
          </> : <p className="mu">{tr('No reviews yet. Reviews come only from clients who booked through NovaFides.')}</p>}
        </div>
      </div></div>
    </div>
  );
}
