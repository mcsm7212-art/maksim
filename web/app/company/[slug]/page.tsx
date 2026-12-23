import { getTheme } from '@/lib/theme';
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Icon from '@/components/Icon';
import LicenseTag from '@/components/LicenseTag';
import ProCard, { jobPrice, mayTake } from '@/components/ProCard';
import Stars from '@/components/Stars';
import { marketMid, roundPrice, serviceById, SERVICES, TRADES, usd } from '@/lib/catalog';
import { getCompany, listPros } from '@/lib/data';
import { startChat } from '@/app/messages/actions';
import { getLang } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { showStars, STARS_MIN } from '@/lib/levels';
import { thumbOf } from '@/lib/photo-info';
import { SITE } from '@/lib/seo';
import { dateLabel } from '@/lib/time';
import { callName } from '@/lib/display-name';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';

type Props = { params: Promise<{ slug: string }> };

// What kind of business it is, for Google (as on a pro's page).
const LD_TYPE: Record<string, string> = { plumbing: 'Plumber', electrical: 'Electrician', handyman: 'HomeAndConstructionBusiness', construction: 'GeneralContractor' };

// The license line goes wherever a contractor advertises in California, link previews included.
const licText = (c: { license: string | null; licenseState?: string }) => c.license ? `CSLB #${c.license}.`
  : c.licenseState === 'pending' ? 'License not checked yet: jobs under $1,000.' : 'No contractor license: jobs under $1,000.';

export async function generateMetadata({ params }: Props) {
  const c = await getCompany((await params).slug);
  if (!c) return { title: 'Company not found', robots: { index: false } };
  const trade = TRADES[c.trade].name;
  const rating = showStars(c) ? ` ★ ${c.rating!.toFixed(1)} (${c.reviewCount} reviews).` : c.reviewCount > 0 ? ` ${c.reviewCount} review${c.reviewCount > 1 ? 's' : ''}.` : '';
  const description = `${c.name}: ${trade.toLowerCase()} company${c.city ? ` in ${c.city}` : ''}, Bay Area. ${licText(c)}${rating} ${c.about}`.trim().slice(0, 300);
  const url = `${SITE}/company/${c.slug}`;
  return {
    title: `${c.name} · ${trade} company${c.city ? ` in ${c.city}` : ''}`, description, alternates: { canonical: url },
    openGraph: { type: 'website', title: c.name, description, url, images: c.logoUrl ? [{ url: c.logoUrl }] : undefined },
  };
}

export default async function CompanyPage({ params }: Props) {
  const { slug } = await params;
  const c = await getCompany(slug);
  if (!c) notFound();
  const [team, lang, theme] = await Promise.all([listPros({ companySlug: slug }), getLang(), getTheme()]);
  const tr = makeT(lang);
  // The office has its own score (how the visit was organized), apart from the technicians' work. Published reviews only (RLS).
  const { data: os } = isLive() && c.id ? await (await supabaseServer()).from('reviews').select('office_score').eq('company_id', c.id).not('office_score', 'is', null)
    .lte('publish_at', new Date().toISOString()).eq('hidden', false).limit(10000) : { data: [] as { office_score: number }[] };
  const officeN = (os ?? []).length; const officeAvg = officeN ? (os ?? []).reduce((n, r) => n + Number(r.office_score), 0) / officeN : null;

  // Everything below comes from the checked technicians: their work photos, where they work, their prices, their reviews.
  const photos = team.flatMap((p) => p.photos.filter((x) => !x.url.startsWith('demo:')).map((x) => ({ ...x, pro: p }))).slice(0, 12);
  const areas = [...new Set([c.city, ...team.map((p) => p.area)].map((a) => (a ?? '').trim()).filter(Boolean))];
  // New requests go only to technicians taking new jobs (the team list and the rating keep everyone checked).
  const bookable = team.filter((p) => p.accepting && !p.isDemo);
  // One row per job a bookable technician takes (a job that needs a license only with one): the lowest price a technician
  // set (their smallest job counted), and the row books that technician at that price. A job nobody priced shows the
  // usual Bay Area price, said so, and goes to the office, which books it at that same price.
  const jobs = new Map<string, { best: { pro: (typeof team)[number]; price: number } | null }>();
  for (const p of bookable) for (const s of p.services) {
    if (!mayTake(p, s.id) || !serviceById(s.id)) continue;
    const j = jobs.get(s.id) ?? { best: null };
    const v = s.price != null ? jobPrice(p, s.id) : null;
    if (v != null && (!j.best || v < j.best.price)) j.best = { pro: p, price: v };
    jobs.set(s.id, j);
  }
  // (a job of another trade that nobody priced is left out: the office's booking form lists the company's own trade)
  const prices = [...jobs].filter(([id, j]) => j.best || serviceById(id)!.trade === c.trade).map(([id, j]) => {
    const s = serviceById(id)!;
    return j.best ? { id, name: svcName(s, lang), own: true, price: j.best.price, who: j.best.pro.name, href: `/book?pro=${j.best.pro.slug}&svc=${id}` }
      : { id, name: svcName(s, lang), own: false, price: roundPrice(marketMid(s)), who: '', href: `/book?company=${c.slug}&svc=${id}` };
  }).sort((a, b) => a.price - b.price).slice(0, 12);
  // The latest reviews of the team's work, each with the technician it is about (bad ones too: nothing is filtered).
  const reviews = team.flatMap((p) => p.reviews.map((r) => ({ ...r, pro: p }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const solo = team.length === 1 ? team[0] : null;

  const url = `${SITE}/company/${c.slug}`;
  const ld = !isLive() ? null : {
    '@context': 'https://schema.org', '@type': LD_TYPE[c.trade] ?? 'HomeAndConstructionBusiness', name: c.name, url,
    logo: c.logoUrl ? new URL(c.logoUrl, SITE).toString() : undefined, description: c.about || undefined,
    address: c.city ? { '@type': 'PostalAddress', addressLocality: c.city, addressRegion: 'CA', addressCountry: 'US' } : undefined,
    areaServed: areas.length ? areas.map((name) => ({ '@type': 'City', name })) : 'San Francisco Bay Area',
    foundingDate: c.since ? String(c.since) : undefined,
    aggregateRating: showStars(c) ? { '@type': 'AggregateRating', ratingValue: c.rating!.toFixed(1), reviewCount: c.counted ?? c.reviewCount, bestRating: 5, worstRating: 1 } : undefined,
    hasCredential: c.license ? { '@type': 'EducationalOccupationalCredential', credentialCategory: 'license', name: `CSLB license ${c.license}` } : undefined,
    employee: team.length ? team.map((p) => ({ '@type': 'Person', name: p.name, url: `${SITE}/${p.slug}` })) : undefined,
  };
  return (
    <div className={`themed ${theme === 'light' ? 'light' : c.base}`} style={{ ['--acc' as string]: c.accent, minHeight: '70vh' }}>
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />}
      <div className="pad"><div className="in" style={{ paddingBottom: 40 }}>
        <div className="cban">
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            {c.logoUrl ? <img src={c.logoUrl} alt="" width={74} height={74} style={{ borderRadius: 18, objectFit: 'cover' }} />
              : <span className="cmono">{c.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}
            <div style={{ minWidth: 0 }}>
              <div className="eyerow"><i />{tr('{trade} company', { trade: tr(TRADES[c.trade].name) })}</div>
              <h1 style={{ margin: '6px 0 0', fontSize: 'clamp(28px,5vw,44px)' }}>{c.name}</h1>
              <div className="mu sm">{[c.city, c.since ? tr('since {y}', { y: c.since }) : ''].filter(Boolean).join(' · ')}</div>
              {/* California: the license line in the header, linked to the state record; without one, what that means. */}
              <div className="co-lic"><LicenseTag license={c.license} state={c.licenseState ?? (c.license ? 'verified' : 'none')} tr={tr} /></div>
            </div>
          </div>
          {/* The company's own words (English, like every profile text): marked so a reader or translator knows. */}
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
          {/* One technician: that person comes, so the page says so instead of offering a choice of one. */}
          {solo ? (
            <div className="card co-solo">
              <b>{tr('Who comes: {name}', { name: solo.name })}</b>
              <span className="mu sm">{tr('{company} has one technician: {name} comes to your visit.', { company: c.name, name: solo.name })}</span>
              {/* A company's request goes to its office (it may be another person), which sends its one technician. An
                  estimate is a chat with the office: the booking form makes estimates only with a pro. */}
              {solo.accepting && !solo.isDemo
                ? <div className="cta2"><Link className="btn" href={`/book?company=${c.slug}`}>{tr('Request a visit')} <Icon name="arrow" /></Link></div>
                : <span className="mu sm">{tr('{name} is not taking new jobs right now. You can still chat with the office.', { name: callName(solo.name) })}</span>}
              <span className="mu xs">{tr('For an estimate, chat with the office below.')}</span>
            </div>
          ) : (
            <div className="choose2">
              <div className="card">
                <b>{tr('Let the office choose')}</b>
                <span className="mu sm">{tr('The office picks an available technician. You see who is coming in your order before the visit.')}</span>
                {bookable.length > 0
                  ? <div className="cta2"><Link className="btn" href={`/book?company=${c.slug}`}>{tr('Request a visit')} <Icon name="arrow" /></Link></div>
                  : <span className="mu sm">{team.length ? tr('No technician is taking new jobs right now. You can still chat with the office.') : tr('Technicians appear here after verification.')}</span>}
                <span className="mu xs">{tr('For an estimate, chat with the office below.')}</span>
              </div>
              <div className="card">
                <b>{tr('Choose a technician yourself')}</b>
                <span className="mu sm">{team.length ? tr('{techs} with photos, ratings and prices. Your request goes to the one you pick.', { techs: nForm(team.length, lang, FORMS.techs) }) : tr('Technicians appear here after verification.')}</span>
                {team.length > 0 && <a className="btn ghost" href="#team">{tr('See the team')} ↓</a>}
              </div>
            </div>
          )}
          <form action={startChat} data-nav style={{ maxWidth: 520, marginTop: 10 }}><input type="hidden" name="company" value={c.slug} /><button className="btn ghost" style={{ width: '100%' }}><Icon name="chat" /> {tr('Chat with the office')}</button></form>
        </div>

        <div className="sec" id="team" style={{ paddingBottom: 0 }}>
          <div className="eyebrow acc-t">{tr('Team')}</div><h2>{solo ? tr('Technician') : tr('Choose a technician')}</h2>
          <div className="list">{team.map((p) => <ProCard key={p.id} pro={p} />)}</div>
          {!team.length && <p className="mu">{tr('Technicians appear here after verification.')}</p>}
        </div>

        {photos.length > 0 && <div className="sec" id="work" style={{ paddingBottom: 0 }}>
          <h2>{tr('Work photos')} <small>{photos.length}</small></h2>
          <div className="co-photos">
            {photos.map((x) => (
              <Link key={x.id} href={`/${x.pro.slug}?photo=${x.id}`}>
                <img src={thumbOf(x.url)} alt={x.title || x.caption || tr('Work photo')} loading="lazy" />
                <span className="xs">{x.title ? <b lang="en">{x.title}</b> : null}<span className="mu">{x.pro.name}</span></span>
              </Link>
            ))}
          </div>
        </div>}

        {prices.length > 0 && <div className="sec" id="prices" style={{ paddingBottom: 0 }}>
          <h2>{tr('Prices')}</h2>
          <p className="mu xs" style={{ marginTop: -6 }}>{tr('The lowest price a technician here set for the job: the request goes to that technician. The exact price comes in a written quote before work starts.')}</p>
          <div className="card co-prices">
            {prices.map((p) => (
              <Link key={p.id} href={p.href}>
                <span>{p.name}<br /><span className="mu xs">{p.own ? tr('price set by {name}', { name: p.who }) : tr('typical in the area, not this company’s price')}</span></span>
                <b className="num">{tr('from')} {usd(p.price)}</b>
              </Link>
            ))}
          </div>
        </div>}

        <div className="sec" id="area" style={{ paddingBottom: 0 }}>
          <h2>{tr('Service area')}</h2>
          <p className="mu">{areas.length ? `${areas.join(' · ')} · San Francisco Bay Area` : 'San Francisco Bay Area'}</p>
        </div>

        <div className="sec" id="reviews" style={{ paddingBottom: 0 }}>
          <h2>{tr('Reviews')} <small>{c.reviewCount}</small></h2>
          {reviews.length ? <>
            <p className="mu xs" style={{ marginTop: -6 }}>{tr('The latest reviews of the team’s work. Every review is on the technician’s page.')}</p>
            <div className="list">{reviews.map((r) => (
              <div key={r.id} className="card rv">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><b>{r.who}</b><Stars n={r.stars} label={tr('{n} of 5 stars', { n: r.stars.toFixed(1) })} /></div>
                <span className="mu xs">{svcName(SERVICES.find((x) => x.name === r.service), lang) || r.service} · {dateLabel(r.date, lang)} · <Link href={`/${r.pro.slug}#reviews`}>{tr('Technician: {name}', { name: r.pro.name })}</Link></span>
                {r.text && <p lang="en" style={{ margin: 0 }}>{r.text}</p>}
                {r.reply && <div className="reply" lang="en">{r.reply}</div>}
              </div>
            ))}</div>
          </> : <p className="mu">{tr('No reviews yet. Reviews come only from clients who booked through NovaFides.')}</p>}
        </div>
      </div></div>
    </div>
  );
}
