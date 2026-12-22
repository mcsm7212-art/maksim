import Link from 'next/link';
import Ic3d from '@/components/Ic3d';
import { notFound } from 'next/navigation';
import Figure from '@/components/Figure';
import Icon from '@/components/Icon';
import BackToResults from '@/components/BackToResults';
import { jobPrice, priceFor } from '@/components/ProCard';
import SkillPassport, { type SkillRow } from '@/components/SkillPassport';
import Stars from '@/components/Stars';
import { starText } from '@/lib/reviews';
import WorkPhotos from '@/components/WorkPhotos';
import { startChat } from '@/app/messages/actions';
import { canTakeJob, serviceById, TRADES, usd, tradeLabel } from '@/lib/catalog';
import { getPro, listPros, openSlots } from '@/lib/data';
import type { Pro } from '@/lib/types';
import { colorWord } from '@/lib/colors';
import { JOBS_COUNTER_MIN, levelOf, showStars, showStats, STATS_MIN_JOBS, STATS_MIN_REVIEWS } from '@/lib/levels';
import { dateLabel, slotLabel, shortDay } from '@/lib/time';
import { getLang } from '@/lib/i18n';
import { getTheme } from '@/lib/theme';
import { makeT, svcName, yearsWord } from '@/lib/i18n-core';
import { SERVICES } from '@/lib/catalog';
import { mediumOf } from '@/lib/photo-info';
import SaveButton from '@/components/SaveButton';
import ConfirmButton from '@/components/ConfirmButton';
import { extList } from '@/lib/ext-sites';
import HelpfulButton from '@/components/HelpfulButton';
import PeerPicks from '@/components/PeerPicks';
import ServiceAreaMap from '@/components/ServiceAreaMap';
import ProjectCard from '@/components/ProjectCard';
import FlipCounter from '@/components/FlipCounter';
import HeroJobs from '@/components/HeroJobs';
import { listProjects } from '@/lib/projects';
import { SITE } from '@/lib/seo';
import { PRICE_FACTORS } from '@/lib/service-info';
import { alsoChosen } from '@/lib/discovery';
import PostCard from '@/components/PostCard';
import { getMe } from '@/lib/auth';
import { supabaseServer } from '@/lib/supabase/server';
import { isLive } from '@/lib/supabase/config';
import { colleaguesOf, mySaves, postsOf, saveCount, sendTargets } from '@/lib/social';
import { addHelper } from '@/app/friends/actions';
import { sendProTo } from '@/app/messages/actions';
import { recommendPro, unrecommendPro } from '@/app/social/actions';
import { toggleColleague } from '@/app/account/work/actions';
import { callHoursText, callsOpenNow } from '@/lib/calls';
import LicenseTag from '@/components/LicenseTag';
import CheckChip from '@/components/CheckChip';
import ViewPing from '@/components/ViewPing';

/** Letters in the longest word of the big heading (+1 for the dot), so the font can shrink to fit a phone. */
const longWord = (...lines: string[]) => Math.max(8, ...lines.join(' ').split(/\s+/).map((w) => w.length)) + 1;
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const pro = await getPro(slug);
  if (!pro) return { title: 'Pro not found', robots: { index: false } };
  const trade = tradeLabel(pro);
  const rating = showStars(pro) ? ` ★ ${pro.rating!.toFixed(1)} (${pro.reviewCount} reviews).` : pro.reviewCount > 0 ? ` ${pro.reviewCount} review${pro.reviewCount > 1 ? 's' : ''}.` : '';
  // California: a pro without a checked license says so in every listing, link previews included.
  const lic = pro.isDemo ? '' : pro.license ? ` CSLB #${pro.license}${pro.licenseFrom === 'company' ? ' (company license)' : ''}.` : pro.licenseState === 'pending' ? ' License not checked yet: jobs under $1,000.'
    : pro.licenseState === 'expired' ? ' License expired: jobs under $1,000.' : ' No contractor license: jobs under $1,000.';
  const description = `${pro.name}: ${trade.toLowerCase()} pro${pro.area ? ` in ${pro.area}` : ''}, Bay Area.${pro.unchecked ? ' New on NovaFides, not checked yet.' : ''}${lic}${rating} ${pro.bio.replace(/^TEST PROFILE[^.]*\.\s*/, '')}`.slice(0, 300);
  const image = pro.figureUrl ?? pro.photoUrl;
  const meta = {
    title: `${pro.name}${pro.businessName ? ` (${pro.businessName})` : ''} · ${trade}${pro.area ? ` in ${pro.area}` : ''}`, description,
    alternates: { canonical: `${SITE}/${pro.slug}` },
    // Demo profiles are examples: never in Google. A new profile goes to Google only after NovaFides checked it.
    robots: pro.isDemo ? { index: false, follow: false } : pro.unchecked ? { index: false, follow: true } : undefined,
    openGraph: { type: 'profile', title: `${pro.name} · ${trade}`, description, url: `${SITE}/${pro.slug}`, images: image ? [{ url: image }] : undefined },
  };
  // A link to one work photo (?photo=…, the viewer's Share button): the preview in a chat shows that photo, its job and price.
  // The page's own title and its address for Google stay the pro's.
  const want = ([] as (string | undefined)[]).concat(sp.photo)[0]; // ?photo=a&photo=b: the first, as the viewer does
  const ph = want ? pro.photos.find((x) => x.id === want && !x.url.startsWith('demo:')) : undefined;
  if (!ph) return meta;
  const svc = ph.serviceId ? serviceById(ph.serviceId) : null;
  const what = ph.title || ph.caption?.split('\n')[0].slice(0, 90) || svc?.name || `${trade} work photo`;
  const title = [what, ph.price != null ? usd(ph.price) : null, pro.name].filter(Boolean).join(' · ');
  const text = (ph.caption ? `${ph.caption} — ${pro.name}, ${trade.toLowerCase()}${pro.area ? `, ${pro.area}` : ''}.` : description).slice(0, 300);
  const url = `${SITE}/${pro.slug}?photo=${encodeURIComponent(ph.id)}`;
  const shareImg = mediumOf(ph.url) ?? ph.url; // chat previews: the screen-size copy is plenty (and much lighter)
  return {
    ...meta,
    openGraph: { type: 'website', title, description: text, url, images: [{ url: shareImg, alt: what }] },
    twitter: { card: 'summary_large_image', title, description: text, images: [shareImg] },
  };
}
const LD_TYPE: Record<string, string> = { plumbing: 'Plumber', electrical: 'Electrician', handyman: 'HomeAndConstructionBusiness', construction: 'GeneralContractor' };

const siteMarks = {
  yelp: <path fill="#e00707" d="M10 12 4 3Q8 0 12 1v10Zm-2 2-6-2-1 6 7-2Zm2 4-4 5h7l-1-5Zm5-2 2 6 5-4-6-4Zm0-4 7-2-3-5-5 5Z" />,
  google: <path fill="#4285f4" d="M22 10H12v4h6a6.5 6.5 0 1 1-1.7-7L19 4a10.5 10.5 0 1 0 3 6Z" />,
  thumbtack: <path fill="#009fd9" d="M6 2h12v3h-2v6l4 4v1h-7l-1 7-1-7H4v-1l4-4V5H6Z" />,
  nextdoor: <path fill="none" stroke="#149647" strokeWidth="4" d="M4 21V10l8-6 8 6v11M12 21v-8" />,
  angi: <path fill="none" stroke="#ff6153" strokeWidth="4" strokeLinejoin="round" d="M3 21 12 3l9 18M6 15h12" />,
};


export default async function ProPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const pro = await getPro(slug);
  if (!pro) notFound();
  const lang = await getLang(); const tr = makeT(lang); const theme = await getTheme();
  const svcLabel = (name: string) => svcName(SERVICES.find((x) => x.name === name), lang) || name;
  const svcId = sp.svc && pro.services.some((s) => s.id === sp.svc) ? sp.svc : undefined;
  const slots = openSlots(pro).slice(0, 14);
  const first = pro.name.split(' ')[0];
  const showJobs = pro.jobs >= JOBS_COUNTER_MIN;
  const sites = extList(pro.extLinks);
  const serviceArea = pro.serviceArea && !pro.serviceArea.polygon
    ? tr('Travels up to {n} mi{from}', { n: pro.serviceArea.radius, from: pro.area ? ` · ${pro.area}` : '' })
    : pro.area;
  const stats = showStats(pro);
  const { data: outside } = isLive() && !pro.isDemo ? await (await supabaseServer()).from('outside_reviews').select('id, author_name, rating, job, body, job_year, created_at').eq('pro_id', pro.id).eq('hidden', false).order('created_at', { ascending: false }).limit(40) : { data: [] as any[] };
  const fromPrice = pro.services.length ? Math.min(...pro.services.map((x) => priceFor(pro, x.id) ?? 1e9)) : null;
  // Whether that lowest price is the pro's own (an own price wins a tie) or the usual Bay Area price (said under it).
  const fromOwn = fromPrice != null && pro.services.some((x) => x.price != null && priceFor(pro, x.id) === fromPrice);
  const [me, saves, saved, posts, colleagues, projects] = await Promise.all([getMe(), mySaves(), saveCount(pro.id), postsOf(pro.id), colleaguesOf(pro.id), listProjects({ proId: pro.id, limit: 6 })]);
  // Not taking jobs: a new client is asked before writing (clients the pro already knows are not asked).
  const knownClient = me && isLive() && !pro.isDemo ? Boolean((await (await supabaseServer()).from('conversations').select('id').eq('client_id', me.id).eq('pro_id', pro.id).limit(1)).data?.length) : false;
  const pausedAsk = !pro.accepting && !pro.isDemo && !knownClient && me?.id !== pro.id
    ? tr('{name} is not taking new jobs right now and may not answer soon. Do you still want to write?', { name: pro.name.split(' ')[0] }) : null;
  // Phone: public, or (for "only my clients") read through the rule that lets clients with a confirmed job see it.
  // Who holds the checked license and for which work, as the state record shows it.
  const licInfo = isLive() && !pro.isDemo && pro.license ? ((await (await supabaseServer()).rpc('license_public', { no: pro.license })).data?.[0] as { name: string; classes: string[]; expires: string | null } | undefined) : undefined;
  const clientPhone = me && isLive() && pro.callFrom === 'clients' ? ((await (await supabaseServer()).from('pro_client_phone').select('phone').eq('pro_id', pro.id).maybeSingle()).data?.phone as string | undefined) : undefined;
  const phone = pro.publicPhone ?? clientPhone ?? null;
  const callDays = pro.callDays ?? Object.fromEntries(pro.availability.map((a) => [a.weekday, { start: a.start, end: a.end }]));
  const callText = callHoursText(callDays, tr); const callOpen = callsOpenNow(callDays);
  const callsPaused = !pro.isDemo && !pro.accepting && pro.callPause !== false;
  const own = isLive() ? (((await (await supabaseServer()).from('pro_custom_services').select('name, price, category').eq('pro_id', pro.id).order('id')).data ?? []) as { name: string; price: number | null; category: string | null }[]) : [];
  const alsoMap = pro.isDemo ? new Map<string, number>() : await alsoChosen(pro.id, 6);
  const alsoPros = alsoMap.size ? (await listPros()).filter((p) => alsoMap.has(p.id)).sort((a, b) => (alsoMap.get(b.id) ?? 0) - (alsoMap.get(a.id) ?? 0)) : [];
  const voted = new Set<string>();
  if (me && pro.reviews.length) {
    const { data: hv } = await (await supabaseServer()).from('review_helpful').select('review_id').in('review_id', pro.reviews.map((r) => r.id));
    (hv ?? []).forEach((x: { review_id: string }) => voted.add(x.review_id));
  }
  const WHY: Record<string, string> = {
    competitor: 'Not counted in the rating: this author praises one pro and gives very low marks to others that everyone else rates well. A moderator is checking.',
    harsh: 'Counts 25%: this author rates much lower than other clients rate the same pros.',
    praise: 'Counts 25%: this author rates much higher than other clients rate the same pros.',
    resolved: 'Counts 50%: the problem was resolved with the pro.',
  };
  const reviewCard = (r: (typeof pro.reviews)[number]) => {
    return (
      <div key={r.id} className="card rv" data-review={r.id}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><b>{r.who}</b><Stars n={r.stars} label={tr('{n} of 5 stars', { n: starText(r.stars) })} /></div>
        <div className="mu xs">{svcLabel(r.service)} · {dateLabel(r.date, lang)}{r.resolved && <span className="badge ok" style={{ marginLeft: 8 }}>{tr('Resolved with the pro')}</span>}</div>
        {r.why && WHY[r.why] && <div className="rv-why">{tr(WHY[r.why])}</div>}
        {r.text && <div>{r.text}</div>}
        {r.reply && <div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{tr('Reply from {name}', { name: first })}{r.replyDate ? ` · ${dateLabel(r.replyDate, lang)}` : ''}</b>{r.reply}</div>}
        <div style={{ marginTop: 8 }}><HelpfulButton reviewId={r.id} count={r.helpful ?? 0} voted={voted.has(r.id)} back={`/${pro.slug}`} disabled={me?.id === pro.id} /></div>
      </div>
    );
  };
  // Reviews in the order the reader chose (newest first by default), and only one number of stars when a bar was picked.
  const rsort = sp.rsort === 'low' || sp.rsort === 'high' ? sp.rsort : 'new';
  const rstars = /^[1-5]$/.test(sp.rstars ?? '') ? Number(sp.rstars) : 0;
  const rq = (patch: Record<string, string>) => {
    const u = new URLSearchParams({ ...(svcId ? { svc: svcId } : {}), ...(rsort !== 'new' ? { rsort } : {}), ...(rstars ? { rstars: String(rstars) } : {}), ...patch });
    for (const [k, v] of [...u]) if (!v) u.delete(k);
    const qs = u.toString(); return `/pro/${pro.slug}${qs ? `?${qs}` : ''}#reviews`;
  };
  const inView = (list: typeof pro.reviews) => {
    const l = rstars ? list.filter((r) => Math.round(r.stars) === rstars) : list;
    return rsort === 'new' ? l : [...l].sort((a, b) => (rsort === 'low' ? a.stars - b.stars : b.stars - a.stars) || b.date.localeCompare(a.date));
  };
  const starCounts = pro.starCounts ?? [5, 4, 3, 2, 1].map((k) => pro.reviews.filter((r) => Math.round(r.stars) === k).length);
  const fullRv = inView(pro.reviews.filter((r) => (r.weight ?? 1) >= 1)), lessRv = inView(pro.reviews.filter((r) => (r.weight ?? 1) < 1));
  const isOwner = me?.id === pro.id;
  const isColleague = me?.pro && !isOwner ? Boolean((await (await supabaseServer()).from('pro_contacts').select('colleague_id').eq('pro_id', me.id).eq('colleague_id', pro.id).maybeSingle()).data) : false;
  const inHelpers = me?.pro && !isOwner ? Boolean((await (await supabaseServer()).from('pro_helpers').select('helper_id').eq('pro_id', me.id).eq('helper_id', pro.id).maybeSingle()).data) : false;
  const targets = me && !isOwner && !pro.isDemo ? await sendTargets(pro.id) : [];
  const myRec = me?.pro && !isOwner ? (await (await supabaseServer()).from('pro_recommendations').select('colleague_id').eq('pro_id', me.id).eq('colleague_id', pro.id).maybeSingle()).data : null;
  const bookHref = (t?: string) => `/book?pro=${pro.slug}${svcId ? `&svc=${svcId}` : ''}${t ? `&t=${encodeURIComponent(t)}` : ''}`;
  const estHref = `/book?pro=${pro.slug}&estimate=1${svcId ? `&svc=${svcId}` : ''}`;
  const q = (patch: Record<string, string>) => `/pro/${pro.slug}?${new URLSearchParams({ ...(svcId ? { svc: svcId } : {}), ...patch })}`;
  const selSvc = svcId ? serviceById(svcId) : undefined; const selPrice = svcId ? priceFor(pro, svcId) : null;
  // The pro's own price, or the usual Bay Area price for a job they have not priced (said under the number, as on the card).
  const selOwn = Boolean(selSvc && pro.services.find((x) => x.id === selSvc.id)?.price != null);
  // What a client would pay another pro for this job: their price, or their smallest job when that is higher.
  const peerPrice = (p: Pro) => (selSvc ? jobPrice(p, selSvc.id) : null) ?? p.minJob ?? 0;
  // Switch pros and keep the task (audit p6): others who do this job, in price order; the arrows keep the scroll place.
  const peers = selSvc && selPrice != null && !isOwner
    // Only pros who offer this job and may take it (a permit job or one over $1,000 needs a license), as in search.
    ? (await listPros({ trade: pro.trade, serviceId: selSvc.id })).filter((p) => p.isDemo === pro.isDemo && (p.id === pro.id || (p.accepting && canTakeJob(p, selSvc, jobPrice(p, selSvc.id)))))
        .sort((a, b) => peerPrice(a) - peerPrice(b) || a.name.localeCompare(b.name))
    : [];
  const at = peers.findIndex((p) => p.id === pro.id);
  const n = at >= 0 ? peers.length : 0;
  const prevPeer = n > 2 ? peers[(at - 1 + n) % n] : null; // with two, one link is enough
  const nextPeer = n > 1 ? peers[(at + 1) % n] : null;
  const sk = pro.skills;
  // A skill no review rated (all five are optional) is left out.
  const rows: SkillRow[] = (stats && sk ? [
    { key: 'p', name: tr('Punctuality'), icon: 'clock', score: sk.punctuality, desc: tr('Arrives within the agreed time window and warns in advance about any change.'), sample: tr('{n}% on-time score', { n: Math.round((sk.punctuality ?? 0) * 20) }) },
    { key: 'q', name: tr('Workmanship'), icon: 'tool', score: sk.workmanship, desc: tr('Work done right the first time, to code, and explained clearly.'), sample: showJobs ? tr('{n} verified jobs on NovaFides', { n: pro.jobs }) : '' },
    { key: 'c', name: tr('Cleanliness'), icon: 'spark', score: sk.cleanliness, desc: tr('Protects floors and furniture and leaves the space cleaner than before.'), sample: tr('Rated {n} of 5', { n: (sk.cleanliness ?? 0).toFixed(1) }) },
    { key: 'r', name: tr('Communication'), icon: 'chat', score: sk.communication, desc: tr('Clear updates before, during and after the visit.'), sample: pro.responseMin ? tr('Replies in about {n} minutes', { n: pro.responseMin }) : '' },
    { key: 't', name: tr('Pricing transparency'), icon: 'tag', score: sk.pricing, desc: tr('The final bill matches the quote. No surprise fees.'), sample: tr('Rated {n} of 5', { n: (sk.pricing ?? 0).toFixed(1) }) },
  ] : []).filter((r): r is SkillRow => r.score != null);

  // Structured data for Google (not for demo profiles). Ratings only from counted reviews of finished jobs.
  const ld = pro.isDemo ? null : {
    '@context': 'https://schema.org', '@type': LD_TYPE[pro.trade] ?? 'HomeAndConstructionBusiness', name: pro.businessName ?? pro.name, url: `${SITE}/${pro.slug}`,
    founder: pro.businessName ? { '@type': 'Person', name: pro.name } : undefined,
    image: pro.photoUrl ? new URL(pro.photoUrl, SITE).toString() : undefined, description: pro.bio || undefined,
    areaServed: pro.area ? { '@type': 'City', name: pro.area } : 'San Francisco Bay Area', knowsLanguage: pro.languages.length ? pro.languages : undefined,
    aggregateRating: showStars(pro) ? { '@type': 'AggregateRating', ratingValue: pro.rating!.toFixed(1), reviewCount: pro.counted ?? pro.reviewCount, bestRating: 5, worstRating: 1 } : undefined,
    hasCredential: pro.license && pro.licenseFrom !== 'company' ? { '@type': 'EducationalOccupationalCredential', credentialCategory: 'license', name: `CSLB license ${pro.license}` } : undefined,
  };
  return (
    <div className={`themed ${theme === 'light' ? 'light' : pro.base} has-sticky`} style={{ ['--acc' as string]: pro.accent }}>
      {!pro.isDemo && <ViewPing pro={pro.id} />}
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />}
      <div className="pad"><div className="in" style={{ maxWidth: 1040, paddingBottom: 40 }}>

        {pro.isDemo && <div className="note demo-note" style={{ marginTop: 12 }}>🧪 <b>{tr('Demo profile')}</b> · {tr('This is an example profile. It shows how NovaFides works; requests cannot be sent to it.')} <Link href="/search">{tr('Find a pro')}</Link></div>}
        {!isOwner && <div className="backrow"><BackToResults fallback={`/search?trade=${pro.trade}${selSvc ? `&svc=${selSvc.id}` : ''}`} /></div>}
        <div className="ph3 phero2 pf-hero">
          <div style={{ minWidth: 0 }}>
            <div className="eyerow"><i />{tr('Your pro. Their reputation.')}</div>
            <h1 className="pname">{pro.name}</h1>
            {/* The owner's rule: a new pro is shown at once, and the label is seen at once (first screen, phone and desktop).
                California asks that a pro without a contractor license says so where they advertise: that label stands
                right under the name, above the big business name, so a long business name (up to four lines) never
                pushes it below the first screen of a short laptop window. */}
            {(pro.unchecked || (!pro.isDemo && !pro.license)) && <div className="hchip htop">
              {pro.unchecked && <CheckChip target="checked" className="tchip unchk">{tr('New · not checked yet')}</CheckChip>}
              {!pro.isDemo && !pro.license && <LicenseTag license={null} state={pro.licenseState} tr={tr} className="tchip lic-tag" />}
            </div>}
            {pro.company
              ? <Link className="pco" style={{ ['--pl' as string]: longWord(pro.company.name, tr(tradeLabel(pro))) }} href={`/company/${pro.company.slug}`}>{pro.company.name.toUpperCase()}<br />{tr(tradeLabel(pro)).toUpperCase()}<b>.</b></Link>
              : pro.businessName
                ? <span className="pco" style={{ ['--pl' as string]: longWord(pro.businessName, tr(tradeLabel(pro))) }}>{pro.businessName.toUpperCase()}<br />{tr(tradeLabel(pro)).toUpperCase()}<b>.</b></span>
              : (() => { const l2 = pro.trade === 'other' ? (pro.customTrade ?? '').toUpperCase() : tr(({ plumbing: 'PLUMBING', electrical: 'ELECTRICAL', handyman: 'HANDYMAN', construction: 'CONSTRUCTION' } as const)[pro.trade]); return <span className="pco" style={{ ['--pl' as string]: longWord(tr('INDEPENDENT'), l2) }}>{tr('INDEPENDENT')}<br />{l2}<b>.</b></span>; })()}
            <p className="ptag">{tr('Behind every rating is a job.')}<br />{tr('Behind every job is a person.')}</p>
            {pro.area && <div className="locline"><Icon name="pin" size={18} /> {pro.area} · San Francisco Bay Area</div>}
          </div>
          <div className="pf-details">
            {sites.length > 0 ? (
              <div className="card ext-box pf-sites">
                <b>{tr('Reviews on other sites')}</b>
                <div className="pf-links">
                  {sites.map(({ key, name, url }) => (
                    <a key={key} href={url} target="_blank" rel="noopener noreferrer nofollow">
                      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">{siteMarks[key]}</svg>
                      {name} <span aria-hidden="true">↗</span>
                    </a>
                  ))}
                </div>
                <span className="mu xs">
                  {pro.extCheckedAt ? `✓ ${tr('NovaFides checked that these profiles belong to this pro.')}` : tr('Links added by the pro; NovaFides has not checked them yet.')}
                  {' '}{tr('Ratings there are not ours: open the site to see them.')}
                </span>
              </div>
            ) : isOwner && (
              <Link className="pf-add" href="/account/work">{tr('Add your Yelp, Google or Thumbtack links so clients can read your reviews')}</Link>
            )}
            {showJobs && <FlipCounter jobs={pro.jobs} />}
            {pro.online && <div className="onl"><span className="dot" />{pro.onlineArea ? tr('Online in {city}', { city: pro.onlineArea }) : tr('Online now')}{pro.onlineSpot ? ` · ${tr('takes jobs within {n} mi', { n: pro.onlineSpot.radius })}` : ''}</div>}
            {pro.urgent && <div className="badge urg" style={{ marginTop: 8 }}>⚡ {pro.urgentFee ? tr('Takes urgent calls · +${fee} call-out', { fee: pro.urgentFee }) : tr('Takes urgent calls')}</div>}
            {stats
              ? <div className="hexlvl"><i /><div><small>{tr('Pro level')}</small><b style={{ color: 'var(--cu-l)' }}>{tr(levelOf(pro.jobs, pro.rating).n)}</b></div></div>
              : null}
            {selSvc && selPrice != null
              ? <div className="yourtask">
                  <small>{tr('Your task')} · <Link href={`/pro/${pro.slug}#prices`} scroll={false}>{tr('Change')}</Link></small>
                  <span className="yt-row"><b>{svcName(selSvc, lang)}</b><b className="num">≈ {usd(selPrice)}</b></span>
                  {!selOwn && <span className="mu xs">{tr('typical in the area')}</span>}
                  {/* The pro's smallest job above this price: said here, as on the card (a peer link shows that amount). */}
                  {pro.minJob != null && pro.minJob > selPrice && <span className="mu xs">{tr('Takes jobs from {sum}', { sum: usd(pro.minJob) })}</span>}
                  <span className="xs">{tr('Visit fee {fee}: if you hire the pro, it goes toward this total.', { fee: usd(pro.tripFee) })}</span>
                  {slots[0] && (pro.accepting || pro.isDemo) && <span className="xs">🕑 {slotLabel(slots[0], tr).join(', ')} · {tr('the pro confirms the time')}</span>}
                  <a className="xs" href="#task">{tr('What is included')} →</a>
                  {nextPeer && <span className="yt-switch" role="group" aria-label={tr('Other pros for this job')}>
                    {prevPeer ? <Link scroll={false} href={`/pro/${prevPeer.slug}?svc=${selSvc.id}`}>‹ {prevPeer.name.split(' ')[0]} <span className="num">≈ {usd(peerPrice(prevPeer))}</span></Link> : <span />}
                    <span className="mu xs">{at + 1} / {n}</span>
                    <Link scroll={false} href={`/pro/${nextPeer.slug}?svc=${selSvc.id}`}>{nextPeer.name.split(' ')[0]} <span className="num">≈ {usd(peerPrice(nextPeer))}</span> ›</Link>
                  </span>}
                </div>
              : <HeroJobs title={tr('Popular jobs')} from={tr('from')} typical={tr('typical in the area')} jobs={[...pro.services].sort((a, b) => (b.jobs ?? 0) - (a.jobs ?? 0)).slice(0, 3).flatMap((x) => {
              const sv = serviceById(x.id); const p = priceFor(pro, x.id); return sv && p ? [{ id: x.id, name: svcName(sv, lang), price: p, est: x.price == null, href: `/book?pro=${pro.slug}&svc=${x.id}` }] : [];
            }).concat(own.filter((c) => c.price != null).map((c, i) => ({ id: `own-${i}`, name: c.name, price: Number(c.price), est: false, href: estHref }))).slice(0, 3)} />}
          </div>
          <div className="figcol">
            <div className="lbl">{tr(tradeLabel(pro)).toUpperCase()} / {tr(colorWord(pro.accent))}</div>
            <Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} figure={pro.figureUrl} big />
          </div>
        </div>

        <div className="kp3">
          <div>{showStars(pro)
            ? <><span className="num">{pro.rating!.toFixed(1)}</span><small><span className="stars">★★★★★</span><br />{tr(pro.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: pro.reviewCount })}</small></>
            : pro.reviewCount > 0 ? <><span className="num">{pro.reviewCount}</span><small>{tr(pro.reviewCount > 1 ? 'reviews' : 'review')}<br />{tr('The average shows from 3 reviews')}</small></>
            : <><span className="num" style={{ fontSize: 'clamp(20px,4.4vw,30px)' }}>{tr('New to NovaFides')}</span><small>{tr('No reviews yet')}</small></>}</div>
          <div><span className="num">{pro.years || '—'}</span><small>{yearsWord(pro.years || 5, lang)}<br />{tr('reported by the pro')}</small></div>
          <div><span className="num">{pro.responseMin ?? '—'}{pro.responseMin != null && <span style={{ fontSize: '.45em' }}> {tr('min')}</span>}</span><small>{tr('typical response')}</small></div>
        </div>

        <div className="tchips">
          {!pro.isDemo && pro.license && <LicenseTag license={pro.license} state={pro.licenseState} tr={tr} className="tchip lic-tag" company={pro.licenseFrom === 'company'} />}
          {pro.verified.id && <span className="tchip">{tr('ID checked')}</span>}
          {pro.verified.insured && <span className="tchip">{tr('Insurance checked')}</span>}
          {pro.languages.length > 0 && <span className="tchip">{pro.languages.join(', ')}</span>}
          {pro.company && <span className="tchip">{tr('Technician at')} {pro.company.name}</span>}
        </div>

        <details className="card trustinfo" id="checked">
          <summary className="sum-ic"><Ic3d name="verified" size={30} />{tr('What NovaFides checked')}</summary>
          <ul>
            {pro.unchecked && <li className="n"><b>{tr('New profile')}</b>: {tr('{name} joined NovaFides recently, and NovaFides has not checked the profile yet. What is checked appears here with the date.', { name: first })}</li>}
            {(pro.trade !== 'handyman' || pro.license || pro.licenseState !== 'none' || !pro.company) && <li className={pro.license ? 'y' : pro.licenseState === 'pending' ? 'i' : 'n'}><b>{tr('CSLB license')}</b>: {pro.license
              ? <>{tr('license #{n} is active in the official CSLB database', { n: pro.license })}{licInfo?.name ? ` · ${tr('holder: {name}', { name: licInfo.name })}` : ''}{licInfo?.classes?.length ? ` · ${tr('classes: {list}', { list: licInfo.classes.join(', ') })}` : ''}{licInfo?.expires ? ` · ${tr('valid until {date}', { date: dateLabel(licInfo.expires + 'T12:00:00', lang) })}` : ''}{pro.checkedAt.license && ` · ${tr('checked {date}', { date: dateLabel(pro.checkedAt.license, lang) })}`} · <a href={`https://www.cslb.ca.gov/OnlineServices/CheckLicenseII/LicenseDetail.aspx?LicNum=${pro.license}`} target="_blank" rel="noreferrer">{tr('check on cslb.ca.gov')}</a></>
              : pro.licenseState === 'pending' ? tr('the pro sent a license number; NovaFides has not checked it with CSLB yet. Until then: only jobs under $1,000 total (labor and materials), with no permit')
              : pro.licenseState === 'expired' ? tr('the license is no longer active in the CSLB database')
              : pro.company ? tr('no contractor license: only jobs under $1,000 total (labor and materials), with no permit')
              : tr('no contractor license: only jobs under $1,000 total (labor and materials), with no permit, done by {name} alone', { name: first })}</li>}
            <li className={pro.verified.id ? 'y' : 'n'}><b>{tr('Identity')}</b>: {pro.verified.id ? <>{tr('a NovaFides admin compared the photo with a government ID')}{pro.checkedAt.id && ` · ${dateLabel(pro.checkedAt.id, lang)}`}</> : tr('not checked yet')}</li>
            <li className={pro.verified.insured ? 'y' : 'n'}><b>{tr('Insurance')}</b>: {pro.verified.insured ? <>{tr('a NovaFides admin saw the insurance document')}{pro.checkedAt.insured && ` · ${dateLabel(pro.checkedAt.insured, lang)}`}</> : tr('not confirmed')}</li>
            <li className="i"><b>{tr('Reviews')}</b>: {tr('only from clients with a finished NovaFides job; a review is never removed for being negative')}</li>
            <li className="i"><b>{tr('Experience and skills')}</b>: {tr('written by the pro')}</li>
          </ul>
          <span className="mu xs">{tr('A check confirms the item at that date. It is not a guarantee of future work; if something goes wrong, use “Report a problem” in the order.')}</span>
        </details>
        {!pro.accepting && !pro.isDemo && <div className="note" style={{ marginTop: 16 }}>{pro.pausedUntil ? tr('{name} is not taking new jobs right now: back on {date}. You can still send a message.', { name: first, date: shortDay(pro.pausedUntil, lang) }) : tr('{name} is not taking new jobs right now. You can still send a message.', { name: first })}</div>}
        {selSvc && selPrice != null && <details className="card taskinfo">
          <summary>{tr('What the price for “{job}” means', { job: svcName(selSvc, lang) })}</summary>
          <ul id="task">
            <li>{pro.services.find((x) => x.id === selSvc.id)?.price != null
              ? tr('≈ {price} is what {name} usually charges for this job. The exact price comes in a quote before work starts, and it changes only if you accept a new quote.', { price: usd(selPrice), name: first })
              : tr('≈ {price} is the typical Bay Area price for this job: {name} has not set an own price for it. The exact price comes in a quote before work starts, and it changes only if you accept a new quote.', { price: usd(selPrice), name: first })}</li>
            <li>{tr('Visit fee {fee}: if you hire the pro, it goes toward this total. If after the visit you decide not to do the work, you pay only the visit fee.', { fee: usd(pro.tripFee) })}</li>
            {pro.urgent && pro.urgentFee ? <li>{tr('Urgent visit +{fee}', { fee: usd(pro.urgentFee) })}</li> : null}
            <li>{tr('What can change the price')}: {PRICE_FACTORS[selSvc.trade].map((f) => tr(f)).join('; ')}.</li>
            {!pro.license && <li>{tr('Without a checked CSLB license this pro takes only jobs under $1,000 total (labor and materials) with no permit. If the job turns out bigger, the pro must say so before starting.')}</li>}
          </ul>
        </details>}
        <div className="pricebox2">
          {selSvc && selPrice != null
            ? <div className="selprice"><div className="mu">{svcName(selSvc, lang)}</div><div className="big num">≈ {usd(selPrice)}</div>{!selOwn && <div className="mu xs">{tr('typical in the area')}</div>}{pro.minJob != null && pro.minJob > selPrice && <div className="mu xs">{tr('Takes jobs from {sum}', { sum: usd(pro.minJob) })}</div>}
                <div className="mu xs">{tr('Visit fee {fee}: if you hire the pro, it goes toward this total.', { fee: usd(pro.tripFee) })}{pro.urgent && pro.urgentFee ? ` · ${tr('Urgent visit +{fee}', { fee: usd(pro.urgentFee) })}` : ''} · <a href="#task">{tr('What is included')}</a></div></div>
            : fromPrice != null && fromPrice < 1e9 && <div><div className="mu">{tr('Starting at')}</div><div className="big num">{usd(fromPrice)}</div>{!fromOwn && <div className="mu xs">{tr('typical in the area')}</div>}</div>}
          <div className="contact" style={{ flex: 1 }}>
            <h2 className="contact-h">{tr('Contact {name}', { name: first })}</h2>
            {pro.minJob ? <span className="mu sm">💵 {tr('Takes jobs from {sum}', { sum: usd(pro.minJob) })}</span> : null}
            <div className="cta2">
              {(pro.accepting || pro.isDemo) && <Link className="btn" href={bookHref()}>{tr('Request a time')} <Icon name="arrow" /></Link>}
              {(pro.accepting || pro.isDemo) && <span className="mu xs cta-hint">{tr('The pro confirms the visit. Nothing is booked until then.')}</span>}
              {(pro.accepting || pro.isDemo) && <Link className="btn ghost" href={estHref}>{tr('Ask for estimate')}</Link>}
              {pro.isDemo ? <Link className="btn ghost" href={`/callback?pro=${pro.slug}&msg=1`}><Icon name="chat" /> {tr('Message {name}', { name: first })}</Link>
                : <form action={startChat} data-nav><input type="hidden" name="pro" value={pro.slug} /><ConfirmButton ask={pausedAsk} className="btn ghost" style={{ width: '100%' }}><Icon name="chat" /> {tr('Message {name}', { name: first })}</ConfirmButton></form>}
              <Link className="btn ghost" href={`/callback?pro=${pro.slug}`}>📞 {tr('Request a call back')}</Link>
              {phone && !callsPaused && <div className="callrow">
                {pro.isDemo ? <span className="btn ghost off">📞 {phone}</span> : <a className="btn ghost" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>📞 {tr('Call')} {phone}</a>}
                {callText && <span className="mu xs">{callOpen ? <><i className="dot-live" aria-hidden /> {tr('Takes calls now')} · </> : <>{tr('Not taking calls right now')} · </>}{tr('Calls')}: {callText}</span>}
                {pro.callFrom === 'clients' && <span className="mu xs">🔒 {tr('You see this number because you are a client of this pro.')}</span>}
              </div>}
              {callsPaused && (phone || pro.callFrom === 'clients') && <div className="callrow"><span className="mu sm">📵 {tr('{name} is not taking calls right now. Write a message: the answer comes when {name} is back.', { name: first })}</span></div>}
            </div>
            <p className="mu xs" style={{ margin: '8px 0 0' }}>{tr('Estimate: describe the problem and add photos, the pro answers in the chat. Call back: leave your number and when it is convenient.')}</p>
          </div>
        </div>
        <div className="chips" style={{ marginTop: 12 }}>
          {!isOwner && <SaveButton proId={pro.id} initial={saves.get(pro.id) ?? null} count={saved} />}
          {me?.pro?.status === 'verified' && !isOwner && <form action={toggleColleague}><input type="hidden" name="id" value={pro.id} /><input type="hidden" name="path" value={`/pro/${pro.slug}`} /><input type="hidden" name="on" value={isColleague ? '0' : '1'} />
            <button className={`btn sm ${isColleague ? '' : 'ghost'}`}>{isColleague ? `✓ ${tr('My colleague')}` : `+ ${tr('Add to my colleagues')}`}</button></form>}
          {isOwner && saved > 0 && <span className="badge cu">♥ {tr('{n} people saved you', { n: saved })}</span>}
          {me?.pro?.status === 'verified' && !isOwner && (inHelpers
            ? <Link className="btn sm" href="/friends?tab=helpers">✓ {tr('In my Pros I need')}</Link>
            : <form action={addHelper}><input type="hidden" name="id" value={pro.id} /><input type="hidden" name="back" value={`/pro/${pro.slug}`} /><button className="btn ghost sm" title={tr('Your private list: keep this pro for future jobs without adding them as a friend.')}>🧰 {tr('Add to Pros I need')}</button></form>)}
          <a className="btn ghost sm" href={`/api/vcard/${pro.slug}`}>{tr('Save to contacts')}</a>
          <a className="btn ghost sm" href={`/api/qr/${pro.slug}?format=png`}>{tr('QR code')}</a>
        </div>
        {sp.helper === '1' && <p className="okmsg sm" role="status" id="me-tools">✓ {tr('Saved in your Pros I need. Find them any time in My pro friends → Pros I need.')}</p>}
        {me && !isOwner && !pro.isDemo && <details className="send-pro" id="send" open={Boolean(sp.sent)}>
          <summary className="btn ghost sm">📨 {tr('Send to a friend')}</summary>
          {targets.length
            ? <form action={sendProTo} className="list" style={{ gap: 8, marginTop: 8 }}>
                <input type="hidden" name="pro" value={pro.slug} />
                <select className="inp" name="to" required defaultValue="" aria-label={tr('Who gets it')}>
                  <option value="" disabled>{tr('Who gets it')}</option>
                  {(['friends', 'helpers', 'neighbors'] as const).map((g) => { const list = targets.filter((x) => x.group === g); return list.length ? (
                    <optgroup key={g} label={tr(g === 'friends' ? 'Friends' : g === 'helpers' ? 'Pros I need' : 'Neighbors')}>{list.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</optgroup>) : null; })}
                </select>
                <input className="inp" name="note" maxLength={300} placeholder={tr('A few words, e.g. “Did my panel, fair price.”')} aria-label={tr('Your note')} />
                <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send in a chat')}</button>
                {sp.sent === 'closed' && <p className="err sm">{tr('This person does not take messages right now.')}</p>}
                {(sp.sent === 'error' || sp.sent === 'pick') && <p className="err sm">{tr('Could not send. Pick who gets it and try again.')}</p>}
              </form>
            : <p className="mu sm" style={{ marginTop: 8 }}>{tr(me.pro ? 'Add pro friends or Pros I need first, then you can send them pages like this in a chat.' : 'Join your neighbors first: then you can send them pros you trust in a chat.')} <Link href={me.pro ? '/friends?tab=friends' : '/neighbors'}>{tr(me.pro ? 'My pro friends' : 'Neighbors')} →</Link></p>}
        </details>}
        {sp.chat === 'error' && <p className="note">{tr('The chat could not be opened: this pro is not accepting messages right now, or you opened too many new chats today.')}</p>}
        {sp.chat === 'demo' && <p className="note">{tr('Demo mode: chat turns on when the database is connected.')}</p>}

        <section className="blk card pf-about">
          <div className="pf-intro">
            {pro.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={pro.photoUrl} alt={pro.name} width="112" height="112" loading="lazy" />
            )}
            <div>
              <h2>{tr('About {name}', { name: first })}</h2>
              {pro.bio && <p lang="en">{pro.bio}</p>}
              {pro.experience && <p lang="en" className="mu">{pro.experience}</p>}
            </div>
          </div>
          <ul className="pf-facts sm">
            {pro.years > 0 && <li><Ic3d name="handyman" size={30} /><span>{pro.years} {yearsWord(pro.years, lang)} <small className="mu">({tr('reported by the pro')})</small></span></li>}
            {pro.languages.length > 0 && <li><Ic3d name="chat" size={30} /><span>{tr('Languages')}: {pro.languages.join(', ')}</span></li>}
            {serviceArea && <li><Ic3d name="location" size={30} /><span>{tr('Service area')}: {serviceArea}</span></li>}
            {!pro.isDemo && <li><Ic3d name="verified" size={30} /><LicenseTag license={pro.license} state={pro.licenseState} tr={tr} company={pro.licenseFrom === 'company'} /></li>}
            {pro.verified.insured && <li><Ic3d name="verified" size={30} />{tr('Insurance checked')}</li>}
            {pro.responseMin != null && <li><Ic3d name="chat" size={30} />{tr('Replies in about {n} minutes', { n: pro.responseMin })}</li>}
            {pro.memberSince && !pro.isDemo && <li><Ic3d name="calendar" size={30} />{tr('On NovaFides since {date}', { date: dateLabel(pro.memberSince, lang) })}</li>}
            {pro.photos.length > 0 && <li><Ic3d name="photo-search" size={30} /><span>{tr('Work photos')}: {pro.photos.length}</span></li>}
          </ul>
        </section>

        {pro.serviceArea && <div className="blk">
          <h2 className="h-ic"><Ic3d name="location" size={40} />{tr('Service area')}</h2>
          <p className="mu sm" style={{ margin: '0 0 10px' }}>{serviceArea}</p>
          {/* The area the pro drew (or a circle around a rounded center): never the pro's exact address. */}
          <ServiceAreaMap readOnly polygon={pro.serviceArea.polygon} lat={+pro.serviceArea.lat.toFixed(2)} lng={+pro.serviceArea.lng.toFixed(2)} radius={pro.serviceArea.radius} />
        </div>}

        {pro.skillTags.length > 0 && <div className="blk">
          <h2>{tr('Skills')}</h2>
          <div className="tags">{pro.skillTags.map((t) => <span key={t}>{t}</span>)}</div>
        </div>}

        <div className="blk">
          <h2>{tr('Work photos')} <small>{tr(pro.photos.length === 1 ? '{n} photo' : '{n} photos', { n: pro.photos.length })}</small></h2>
          {pro.photos.length ? <WorkPhotos photos={pro.photos} proName={pro.name} askSlug={!pro.isDemo && pro.accepting && me?.id !== pro.id ? pro.slug : null} licensed={pro.trade !== 'handyman' && Boolean(pro.license)}
            ownPrices={Object.fromEntries(pro.services.map((s) => [s.id, priceFor(pro, s.id)]).filter((e) => e[1] != null))} paused={!pro.isDemo && !pro.accepting && me?.id !== pro.id} /> : <p className="mu">{tr('No work photos yet.')}</p>}
        </div>

        {(posts.length > 0 || isOwner) && <div className="blk">
          <h2>{tr('Posts')} <small><a href="/feed">{tr('Work & tips')} →</a></small></h2>
          {isOwner && <p className="mu sm" style={{ marginTop: 0 }}>{tr('Share new work in the')} <a href="/feed">{tr('Work & tips')}</a>.</p>}
          <div className="list">{posts.map((p) => <PostCard key={p.id} p={p} tr={tr} lang={lang} mine={isOwner} meId={me?.id ?? null} path={`/pro/${pro.slug}`} />)}</div>
        </div>}

        {projects.length > 0 && <div className="blk">
          <h2>{tr('Client projects')} <small>{tr('confirmed by {name}', { name: first })}</small></h2>
          <div className="list">{projects.map((p) => <ProjectCard key={p.id} p={p} tr={tr} lang={lang} />)}</div>
        </div>}

        {(colleagues.length > 0 || isOwner) && <div className="blk">
          <h2>{tr('{name} recommends', { name: first })} <small>{tr('trusted colleagues')}</small></h2>
          {isOwner && !colleagues.length && <p className="mu sm">{tr('Open another pro’s page and press “Recommend” to vouch for a colleague you trust: an electrician, a handyman, a drain specialist.')}</p>}
          <div className="colls">{colleagues.map((c) => (
            <div key={c.id} className="card coll" style={{ ['--acc' as string]: c.accent }}>
              <a href={`/${c.slug}`} className="ava"><Figure name={c.name} accent={c.accent} photo={c.photoUrl} /></a>
              <span style={{ minWidth: 0 }}><a href={`/${c.slug}`}><b>{c.name}</b></a><br /><span className="mu xs">{tr(TRADES[c.trade as keyof typeof TRADES]?.name ?? '')}{c.note ? ` · “${c.note}”` : ''}</span></span>
              {isOwner && <form action={unrecommendPro} style={{ marginLeft: 'auto' }}><input type="hidden" name="colleague" value={c.id} /><input type="hidden" name="path" value={`/${pro.slug}`} /><button className="btn ghost sm" aria-label={tr('Remove')}>✕</button></form>}
            </div>))}</div>
        </div>}

        {me?.pro && me.pro.status === 'verified' && !isOwner && !myRec && !pro.unchecked && <div className="blk">
          <form action={recommendPro} className="card formcard">
            <b>{tr('Do you trust {name}? Recommend them on your page.', { name: first })}</b>
            <input type="hidden" name="colleague" value={pro.id} /><input type="hidden" name="path" value={`/${pro.slug}`} />
            <input className="inp" name="note" maxLength={140} placeholder={tr('Why? E.g. “My go-to electrician, always on time.”')} />
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Recommend')}</button>
          </form>
        </div>}

        <div className="blk" id="prices">
          <h2>{tr('Services and prices')}</h2>
          <p className="mu xs" style={{ margin: '4px 0 6px' }}>{tr('Typical price for the job. The exact price is in the quote before work starts.')} {tr('Trip fee {fee}, credited if you hire.', { fee: usd(pro.tripFee) })}</p>
          {pro.services.map((s) => {
            const sv = serviceById(s.id); if (!sv) return null;
            return <Link key={s.id} className="prow" href={q({ svc: s.id })} scroll={false} aria-current={s.id === svcId}><span>{svcName(sv, lang)}{showJobs && s.jobs > 0 && <small className="mu"> · {tr('{n} done', { n: s.jobs })}</small>}</span><b>{usd(priceFor(pro, s.id) ?? 0)}{s.price == null && <small className="mu" style={{ fontWeight: 400 }}> · {tr('typical in the area')}</small>}</b></Link>;
          })}
          {/* the pro's own jobs, in their own categories (a pro with their own trade has only these) */}
          {[...new Set(own.map((c) => c.category ?? ''))].map((cat) => <div key={cat || '-'}>
            {cat && <h3 className="own-cat">{cat}</h3>}
            {own.filter((c) => (c.category ?? '') === cat).map((c) => <Link key={c.name} className="prow" href={estHref}><span>{c.name}</span><b>{c.price != null ? usd(Number(c.price)) : tr('In the quote')}</b></Link>)}
          </div>)}
        </div>

        <div className="blk">
          <h2>{tr('Available times')} <small>{tr('next 7 days')}</small></h2>
          <div className="slots">
            {slots.map((t) => { const [d, h] = slotLabel(t, tr); return <Link key={t} className="slot" href={bookHref(t)} style={{ textDecoration: 'none' }}><b>{h}</b>{d}</Link>; })}
            {!slots.length && <span className="mu">{pro.busyUnknown ? tr('Open times could not be checked: ask the pro') : tr('No open times this week. Ask for an estimate and {name} will suggest a time.', { name: first })}</span>}
          </div>
        </div>

        {stats && <div className="blk">
          <h2>{tr('NovaFides record')}</h2>
          <div className={showJobs ? "kp3" : "kp3 pf-pair"} style={{ marginTop: 0 }}>
            <div><span className="num">{pro.rating?.toFixed(2)}</span><small>{tr('Rating')} · {tr('{n} reviews', { n: pro.reviewCount })}</small></div>
            {showJobs && <div><span className="num">{pro.jobs}</span><small>{tr('Jobs on NovaFides')}</small></div>}
            <div><span className="num" style={{ fontSize: 'clamp(22px,5vw,32px)' }}>{tr(levelOf(pro.jobs, pro.rating).n)}</span><small>{tr('Level')}</small></div>
          </div>
          <SkillPassport rows={rows} />
        </div>}

        <div className="blk" id="reviews" style={{ scrollMarginTop: 90 }}>
          <h2 className="h-ic"><Ic3d name="reviews" size={40} />{tr('Reviews')} <small>{pro.reviewCount}</small></h2>
          {/* The average with how many reviews it comes from, on one line, and how many reviews have each number of stars
              (a bar opens only those reviews). Only from three reviews that count, like the stars everywhere else. */}
          {showStars(pro) && <div className="rsum">
            <p className="rsum-t"><b className="num">{pro.rating!.toFixed(1)}</b> {tr('out of 5')} · {tr(pro.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: pro.reviewCount })}</p>
            <div className="rbars">{[5, 4, 3, 2, 1].map((k) => { const c = starCounts[5 - k] ?? 0; return (
              <Link key={k} className={`rbar${rstars === k ? ' on' : ''}`} href={rq({ rstars: rstars === k ? '' : String(k) })} scroll={false}
                aria-label={tr(c === 1 ? 'Rated {k} of 5: {n} review' : 'Rated {k} of 5: {n} reviews', { k, n: c })} aria-current={rstars === k ? 'true' : undefined}>
                <span className="rbar-k">{k} ★</span><span className="rbar-l"><i style={{ width: `${pro.reviewCount ? Math.round((c / pro.reviewCount) * 100) : 0}%` }} /></span><span className="num rbar-n">{c}</span>
              </Link>); })}</div>
          </div>}
          {!pro.isDemo && <div className="chips"><Link className="btn ghost sm" href={`/pro/${pro.slug}/jobs`}>📒 {tr('Job history')} →</Link><Link className="btn ghost sm" href={`/pro/${pro.slug}/passport`}>🪪 {tr('Pro passport')} →</Link></div>}
          <p className="mu xs" style={{ marginTop: -6 }}>{tr('Every review stays visible. A review counts less in the rating only when its author follows an unusual pattern, and a moderator checks it.')} <Link href="/rules#reviews">{tr('How the rating works')}</Link></p>
          {pro.reviews.length > 1 && <div className="chips rsort" role="group" aria-label={tr('Sort reviews')}>
            {(['new', 'low', 'high'] as const).map((k) => <Link key={k} className={`chip${rsort === k ? ' on' : ''}`} href={rq({ rsort: k === 'new' ? '' : k })} scroll={false} aria-current={rsort === k ? 'true' : undefined}>{tr(k === 'new' ? 'Newest' : k === 'low' ? 'Lowest rated' : 'Highest rated')}</Link>)}
            {rstars > 0 && <Link className="chip on" href={rq({ rstars: '' })} scroll={false}>{tr(rstars === 1 ? 'Only 1 star' : 'Only {k} stars', { k: rstars })} ✕</Link>}
          </div>}
          <div className="list">
            {fullRv.map((r) => reviewCard(r))}
          </div>
          {rstars > 0 && !fullRv.length && !lessRv.length && <p className="mu">{tr('No reviews with this number of stars.')}</p>}
          {lessRv.length > 0 && <details className="rv-less">
            <summary>{tr('Reviews that count less in the rating ({n})', { n: lessRv.length })}</summary>
            <div className="list" style={{ marginTop: 10 }}>{lessRv.map((r) => reviewCard(r))}</div>
          </details>}
          <div className="list">
            {!pro.reviews.length && <p className="mu">{tr('No reviews yet. Reviews come only from clients who booked {name} here.', { name: first })}</p>}
          </div>
          {/* Progress to detailed scores is the owner's business (audit p9): clients see the reviews and jobs that exist now. */}
          {!stats && isOwner && <p className="mu xs" style={{ marginTop: 14 }}>{tr('Only you see this: level and detailed skill scores appear after {jobs} jobs and {reviews} reviews on NovaFides.', { jobs: STATS_MIN_JOBS, reviews: STATS_MIN_REVIEWS })}</p>}
        </div>
        {(outside ?? []).length > 0 && <div className="blk" id="outside" style={{ scrollMarginTop: 90 }}>
          <h2>{tr('Work outside NovaFides')} <small>{(outside ?? []).length}</small></h2>
          <p className="mu xs" style={{ marginTop: -6 }}>{tr('Past clients of {name} confirmed these jobs themselves. They were not booked here, so they are kept apart and do not count in the rating.', { name: first })}</p>
          <div className="list">{(outside ?? []).map((o: any) => (
            <div key={o.id} className="card rv"><div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{o.author_name}</b><span className="stars">{'★'.repeat(o.rating)}<span className="mu2">{'★'.repeat(5 - o.rating)}</span></span></div>
              <div className="mu xs">{o.job}{o.job_year ? ` · ${o.job_year}` : ''}</div>{o.body && <div>{o.body}</div>}</div>))}</div>
        </div>}
        {alsoPros.length > 0 && <div className="blk"><PeerPicks pros={alsoPros} counts={alsoMap} title={tr('Clients who chose {name} also choose', { name: first })} note={tr('Counted from finished jobs, saves and high ratings. Shown only when at least 3 clients agree.')} /></div>}
      </div></div>
      <div className="stick3">
        {/* The license state stays whole at the end of the line (California asks the ad to say it): on a phone held sideways the label under the name is below this bar. */}
        <span className="mu xs s3-line"><span className="s3-who">{pro.name}{selSvc ? ` · ${svcName(selSvc, lang)}` : ''}</span>{selPrice != null ? <span className="s3-keep">{'\u00a0· '}<b className="num">≈ {usd(selPrice)}</b></span> : <span className="s3-more">{'\u00a0· '}{showStars(pro) ? `★ ${pro.rating!.toFixed(1)}` : pro.reviewCount > 0 ? tr(pro.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: pro.reviewCount }) : tr('New to NovaFides')}</span>}{!pro.isDemo && !pro.license && <span className={`s3-lic ${pro.licenseState === 'pending' ? 'wait' : 'none'}`}>{'\u00a0· '}{tr(pro.licenseState === 'pending' ? 'License not checked yet' : pro.licenseState === 'expired' ? 'License expired' : 'No contractor license')}</span>}</span>
        <div className="s3-btns">
          {!pro.isDemo && <form action={startChat} data-nav><input type="hidden" name="pro" value={pro.slug} /><ConfirmButton ask={pausedAsk} className={pro.accepting ? 'btn ghost' : 'btn'}>{tr('Message')}</ConfirmButton></form>}
          {(pro.isDemo || pro.accepting) && <Link className="btn" href={bookHref()}>{tr('Request a time')}</Link>}
        </div>
      </div>
    </div>
  );
}
