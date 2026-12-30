import { JOB_DANGER } from '@/lib/job-danger';
import StepHint from '@/components/guide/StepHint';
import Link from 'next/link';
import { guideKey } from '@/lib/guide-context';
import Ic3d from '@/components/Ic3d';
import { notFound, redirect } from 'next/navigation';
import AskCheck from '@/components/AskCheck';
import Figure from '@/components/Figure';
import Fold from '@/components/Fold';
import ActionForm from '@/components/ActionForm';
import Press, { PressStep } from '@/components/Press';
import BlockPerson from '@/components/BlockPerson';
import FriendButtons from '@/components/FriendButtons';
import OpenText from '@/components/OpenText';
import Icon from '@/components/Icon';
import BackToResults from '@/components/BackToResults';
import { inTurn, linesFor } from '@/components/LineCard';
import { atLeast, lowestOffer, mayTake, ownOffered, proPrice } from '@/components/ProCard';
import { minBars, minOwn, minWhy, takesVisits } from '@/lib/pro-price';
import SkillPassport, { type SkillRow } from '@/components/SkillPassport';
import Stars from '@/components/Stars';
import { starText } from '@/lib/reviews';
import WorkPhotos from '@/components/WorkPhotos';
import NoMessages from '@/components/NoMessages';
import { openChat } from '@/app/messages/actions';
import { LICENSE_WHY, licenseNeeded, priceUnit, serviceById, usd, tradeLabel, type Trade } from '@/lib/catalog';
import { getPro, listPros, movedTo, openSlots } from '@/lib/data';
import { jobWords } from '@/lib/job-name';
import { extra, read } from '@/lib/read';
import { refusalOf } from '@/lib/refusal';
import { signInAgain } from '@/lib/again';
import { INSURANCE } from '@/lib/insurance';
import { colorWord } from '@/lib/colors';
import { JOBS_COUNTER_MIN, levelOf, showStars, showStats, STARS_MIN, STATS_MIN_JOBS, STATS_MIN_REVIEWS } from '@/lib/levels';
import { listSaves, myBlocked } from '@/lib/list-saves';
import { getLoc, placeForLink } from '@/lib/loc';
import { lineKey, type Line } from '@/lib/results';
import { dateLabel, monthLabel, pacificParts, slotLabel, shortDay } from '@/lib/time';
import { getLang } from '@/lib/i18n';
import { getTheme } from '@/lib/theme';
import { FORMS, makeT, nForm, svcName, yearsWord } from '@/lib/i18n-core';
import { replyParts, replyTime } from '@/lib/reply-time';
import { shownName } from '@/lib/shown-name';
import { mediumOf } from '@/lib/photo-info';
import SaveButton from '@/components/SaveButton';
import ConfirmButton from '@/components/ConfirmButton';
import { extList } from '@/lib/ext-sites';
import HelpfulButton from '@/components/HelpfulButton';
import PeerPicks from '@/components/PeerPicks';
import AreaCheck from '@/components/AreaCheck';
import StickyBar from '@/components/StickyBar';
import { CITIES } from '@/lib/areas';
import { inPolygon, miles, nameAt, placeOf } from '@/lib/geo';
import ProjectCard from '@/components/ProjectCard';
import FlipCounter from '@/components/FlipCounter';
import HeroJobs from '@/components/HeroJobs';
import { listProjects } from '@/lib/projects';
import { proRobots, SITE } from '@/lib/seo';
import { PRICE_FACTORS } from '@/lib/service-info';
import { alsoChosen } from '@/lib/discovery';
import PostCard from '@/components/PostCard';
import { getMe } from '@/lib/auth';
import { navKind } from '@/lib/mode';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { supabaseServer } from '@/lib/supabase/server';
import { isLive } from '@/lib/supabase/config';
import { friendSay } from '@/lib/friend-say';
import { notesOff } from '@/lib/notes-off';
import TeamBox from '@/app/admin/TeamBox';
import { askedAfter, closedToMe, colleaguesOf, friendKinds, mySaves, postsOf, saveCount, sendTargets } from '@/lib/social';
import { mayInvite } from '@/lib/job-invites';
import Said from '@/app/friends/Said';
import { cut, howMany, moreHref } from '@/lib/more';
import { iRecommend, myNeighborhood, neighborsOf, votesOf } from '@/lib/neighbors';
import { friendStep } from '@/app/friends/actions';
import { sendProTo } from '@/app/messages/actions';
import { recommendHere, takeBack } from '@/app/neighbors/actions';
import { recommendPro, unrecommendPro } from '@/app/social/actions';
import { callHoursText, callsOpenNow } from '@/lib/calls';
import LicenseTag from '@/components/LicenseTag';
import MoreLink from '@/components/MoreLink';
import CheckChip from '@/components/CheckChip';
import ViewPing from '@/components/ViewPing';
import { callName, tradeLine } from '@/lib/display-name';
import { textLang } from '@/lib/text-lang';

/** Letters in the longest word of the big heading (+1 for the dot), so the font can shrink to fit a phone. */
const longWord = (...lines: string[]) => Math.max(8, ...lines.join(' ').split(/\s+/).map((w) => w.length)) + 1;
/** The open times for a short row: two of each day (the first of the morning and the first after noon, or the day's first two),
 *  so the row covers every day it speaks of and does not end after the first three. */
const twoADay = (isos: string[]) => {
  const at = (x: string) => pacificParts(new Date(x)); const days = new Map<string, string[]>();
  for (const x of isos) { const { m, d } = at(x), k = `${m}-${d}`; days.set(k, [...(days.get(k) ?? []), x]); }
  return [...days.values()].flatMap((l) => { const pm = l.find((x) => at(x).h >= 12); return pm && pm !== l[0] ? [l[0], pm] : l.slice(0, 2); });
};
type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const pro = await getPro(slug), tr = makeT(await getLang());
  if (!pro) return { title: tr('Pro not found'), robots: { index: false } };
  if (pro.isDemo) return { title: `${pro.name} · ${tr('Demo profile')}`, robots: proRobots(pro) };
  const trade = tradeLabel(pro);
  const rating = showStars(pro) ? ` ★ ${pro.rating!.toFixed(1)} (${pro.reviewCount} reviews).` : pro.reviewCount > 0 ? ` ${pro.reviewCount} review${pro.reviewCount > 1 ? 's' : ''}.` : '';
  // California: a pro without a checked license says so in every listing, link previews included.
  const lic = pro.isDemo ? '' : pro.license ? ` CSLB #${pro.license}${pro.licenseFrom === 'company' ? ' (company license)' : ''}.` : pro.licenseState === 'pending' ? ' License not checked yet: jobs under $1,000.'
    : pro.licenseState === 'expired' ? ' License expired: jobs under $1,000.' : ' No contractor license: jobs under $1,000.';
  const description = `${pro.name}: ${trade.toLowerCase()} pro${pro.area ? ` in ${pro.area}` : ''}, Bay Area.${pro.unchecked ? ' New on NovaFides, not checked yet.' : ''}${lic}${rating} ${pro.bio.replace(/^TEST PROFILE[^.]*\.\s*/, '')}`.slice(0, 300);
  // The picture of a link: the pro, else the first photo of their work, else the site's own (a link never goes out bare).
  const face = pro.figureUrl ?? pro.photoUrl, work = pro.photos.find((x) => !x.url.startsWith('demo:'))?.url;
  const image = face ?? (work ? mediumOf(work) ?? work : '/og.png');
  const meta = {
    // the tab in the reader's language; what search engines and chats show of a link stays in English
    title: `${pro.name}${pro.businessName ? ` (${pro.businessName})` : ''} · ${pro.area ? tr('{trade} in {area}', { trade: tr(trade), area: pro.area }) : tr(trade)}`, description,
    alternates: { canonical: `${SITE}/${pro.slug}` },
    robots: proRobots(pro),
    openGraph: { type: 'profile', title: `${pro.name} · ${trade}`, description, url: `${SITE}/${pro.slug}`, images: [{ url: image }] },
    twitter: { card: face ? 'summary' : 'summary_large_image', title: `${pro.name} · ${trade}`, description, images: [image] },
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
// CSLB's guide for clients ("What you should know before you hire a contractor"), in English and in Spanish.
const CSLB_GUIDE = { en: 'https://www2.cslb.ca.gov/Resources/GuidesAndPublications/WYSKbro_ENG0525_ADA.pdf', es: 'https://www.cslb.ca.gov/Resources/GuidesAndPublications/WYSKbro_ES0525_ADA.pdf' };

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
  if (pro.slug !== slug) redirect(movedTo(`/pro/${pro.slug}`, sp)); // opened by an address the pro had before
  const lang = await getLang(); const tr = makeT(lang); const theme = await getTheme();
  const me = await getMe(), kind = await navKind(me);
  // Membership and ownership still govern access. The selected role decides which tools to offer.
  const self = me?.id === pro.id, asPro = kind === 'pro';
  const isOwner = self && asPro, hiring = !self && (kind === 'guest' || kind === 'client');
  const contact = hiring || (asPro && !self && !pro.isDemo);
  // The jobs offered here: a job that needs a CSLB license the pro does not have now (it expired, or the pro left a licensed
  // company) is not offered, as in search and on the booking page.
  const offered = pro.services.filter((s) => mayTake(pro, s.id));
  const svcId = sp.svc && offered.some((s) => s.id === sp.svc) ? sp.svc : undefined;
  // A visit can be asked for: not paused, and there is a job this pro may take (a smallest job of $1,000 or more needs a license).
  const barred = !pro.isDemo && minBars(pro), takes = hiring && (Boolean(pro.isDemo) || takesVisits(pro));
  // A job named in the link that is not offered here (found for a toilet, the client now wants a water heater): the page
  // says so near the top instead of dropping the job without a word.
  const asked = !svcId && sp.svc ? serviceById(sp.svc) : undefined;
  const houseKey = hiring && sp.h ? guideKey(sp.svc, sp.h) : undefined;
  const room = houseKey ? `&h=${encodeURIComponent(houseKey)}` : '';
  // The open times: of this week, else of the next one (the booking form shows 14 days). `slots[0]` is the earliest of all.
  const free = openSlots(pro, 14), week = openSlots(pro), slots = twoADay(week.length ? week : free);
  // The name a client would use: a business-like display name whole ("Contact Bay Test Plumbing"), a person's first name.
  const first = callName(pro.name);
  const showJobs = pro.jobs >= JOBS_COUNTER_MIN;
  const sites = extList(pro.extLinks);
  // The service area in words (Part 8, DT-2): how far from where, and the known Bay Area cities inside it.
  // What reaches the browser is only the public shape: the center rounded to 0.01° (as before), and a drawn area moved so
  // its middle sits on that rounded point. A pro's saved point is the middle of the drawn area, and an area made with
  // "My location" is a ring around the pro's own spot: unmoved, it would show where the pro lives.
  const sa = pro.serviceArea;
  const c0 = sa ? { lat: +sa.lat.toFixed(2), lng: +sa.lng.toFixed(2) } : null;
  const drawn = sa?.polygon && sa.polygon.length >= 3 ? sa.polygon : null;
  const pubPoly: [number, number][] | null = drawn && sa && c0 ? drawn.map(([a, b]) => [+(a + c0.lat - sa.lat).toFixed(4), +(b + c0.lng - sa.lng).toFixed(4)]) : null;
  // A drawn area that is a ring (as "My location" or a town search makes it: 8 corners) is said as a circle: "Within 15
  // miles of …". Its corners and the middles of its sides are all about as far from the center; a rectangle's are not.
  const ringR = drawn && sa && drawn.length >= 8 ? (() => {
    const ds = drawn.flatMap(([a, b], i) => { const [c, d] = drawn[(i + 1) % drawn.length]; return [miles(sa, { lat: a, lng: b }), miles(sa, { lat: (a + c) / 2, lng: (b + d) / 2 })]; });
    const lo = Math.min(...ds), hi = Math.max(...ds), r = Math.round(hi);
    return lo > 0 && lo / hi >= 0.87 && r >= 1 ? r : null;
  })() : null;
  // Said around the town the pro typed when it is near the center; otherwise around the town at the rounded center.
  const typedTown = pro.area ? placeOf(pro.area) : null;
  const hub = c0 && (!typedTown || miles(typedTown, c0) > 5) ? nameAt(c0.lat, c0.lng) ?? pro.area : pro.area;
  const reach = drawn ? ringR : sa?.radius ?? null;
  const areaLine = !sa ? '' : reach == null ? tr('The area {name} marked on the map.', { name: first })
    : hub ? nForm(reach, lang, FORMS.withinMi).split('{city}').join(hub) : nForm(reach, lang, FORMS.withinMiOnly);
  // Known cities inside the real area (worked out here; only their names reach the page), the center's town first.
  const areaTowns = sa && c0 ? CITIES.map((c) => ({ name: c.name, pt: { lat: c.lat, lng: c.lon }, d: miles(c0, { lat: c.lat, lng: c.lon }) }))
    .filter((c) => (drawn ? inPolygon(c.pt, drawn) : miles(sa, c.pt) <= sa.radius + 0.5))
    .sort((a, b) => Number(b.name === hub) - Number(a.name === hub) || a.d - b.d).slice(0, 8).map((c) => c.name) : [];
  const stats = showStats(pro);
  const outside = isLive() && !pro.isDemo ? read(await (await supabaseServer()).from('outside_reviews').select('id, author_name, rating, job, body, job_year, created_at').eq('pro_id', pro.id).eq('hidden', false).order('created_at', { ascending: false }).limit(40)) : [];
  // Said next to the first price and in the price list: the visit fee is part of what a client pays.
  // Only what the pro set: a fee nobody chose is never shown, the client is told to ask.
  const feeText = (withFee: string) => (pro.tripFee == null ? tr('Visit fee: not set. Ask before the visit.') : pro.tripFee > 0 ? tr(withFee, { fee: usd(pro.tripFee) }) : tr('No visit fee.'));
  const feeLine = feeText('Visit fee {fee}, credited if you hire.');
  // Insurance is said only with its kind (data.ts gives `insured` only with a kind recorded).
  const ins = pro.verified.insured && pro.insuranceKind ? INSURANCE[pro.insuranceKind] : null;
  // The trade, said once, as a role: "Independent plumber", "Electrician at Test Valley Electric", or the business name
  // (with the role only when the name does not already say the trade). A business name is the pro's own words.
  const tl = tradeLine(pro);
  const line = pro.company || !pro.businessName ? tr(tl.key, tl.vars) : tl.key;
  const role = tl.role ? tr(tl.role) : '';
  // The owner's notes about this page ("A neighbor from … recommends you."), asked for before the page reads what they are about.
  const page = `/pro/${pro.slug}`, notes = isLive() && isOwner ? await notesTo(await supabaseServer(), pro.id, page) : [];
  // `saves`: this client's own mark on this pro (Save, Hide). `lists`: who stays out of the lists of other pros here: those this
  // client hid and those they blocked.
  const [saves, lists, saved, posts, vouched, projects, nb] = await Promise.all([mySaves(), listSaves(), saveCount(pro.id), postsOf(pro.id), colleaguesOf(pro.id), listProjects({ proId: pro.id, limit: 6 }), neighborsOf(pro.id)]);
  // Not taking jobs: a new client is asked before writing (clients the pro already knows are not asked).
  const clientChat = me && isLive() && !pro.isDemo ? read(await (await supabaseServer()).from('conversations')
    .select('id, between_pros').eq('client_id', me.id).eq('pro_id', pro.id).is('company_id', null).limit(1))?.[0] : null;
  // open_pro_chat can reuse a colleague thread in either direction. A pro hiring another pro
  // continues their own client thread, or starts one by asking for an estimate or a visit (0093).
  const hiringPro = hiring && me?.pro && me.pro.status !== 'pending' && !pro.unchecked && !pro.isDemo;
  const threadHref = hiringPro && clientChat && !clientChat.between_pros ? `/messages/${clientChat.id}` : null;
  const needsRequest = hiringPro && !threadHref;
  const pausedAsk = !pro.accepting && !pro.isDemo && !clientChat && me?.id !== pro.id
    ? tr('{name} is not taking new jobs right now and may not answer soon. Do you still want to write?', { name: first }) : null;
  // Phone: public, or (for "only my clients") read through the rule that lets clients with a confirmed job see it.
  // Who holds the checked license and for which work, as the state record shows it.
  const licInfo = isLive() && !pro.isDemo && pro.license ? (read(await (await supabaseServer()).rpc('license_public', { no: pro.license }))?.[0] as { name: string; classes: string[]; expires: string | null } | undefined) : undefined;
  const clientPhone = me && isLive() && pro.callFrom === 'clients' ? (read(await (await supabaseServer()).from('pro_client_phone').select('phone').eq('pro_id', pro.id).maybeSingle())?.phone as string | undefined) : undefined;
  const phone = pro.publicPhone ?? clientPhone ?? null;
  const callDays = pro.callDays ?? Object.fromEntries(pro.availability.map((a) => [a.weekday, { start: a.start, end: a.end }]));
  const callText = callHoursText(callDays, tr); const callOpen = callsOpenNow(callDays);
  const callsPaused = !pro.isDemo && !pro.accepting && pro.callPause !== false;
  // The pro's own jobs that they may take now: one of $1,000 or more needs a CSLB license, as for the jobs from the list.
  const ownShown = ownOffered(pro);
  // Prices on this page are only the ones the pro set (the owner's rule, 24 Dec 2026), never under the pro's smallest job:
  // $129 with a $300 minimum is $300, and `raised` says why. Without one it is "Price on request": the usual Bay Area
  // price is nobody's offer, it stays on /services and inside the license rule (mayTake).
  // A price per hour or per piece stays as the pro set it, with those words after it (`per`).
  const lift = (set: number | null, id: string | null) => { const v = atLeast(pro, set, id), u = priceUnit(serviceById(id ?? '')); return { v, raised: v != null && v > set!, per: v != null && u ? ` ${tr(u)}` : '' }; };
  const jobs = [
    ...offered.map((s) => ({ key: s.id, id: s.id as string | null, name: svcName(serviceById(s.id), lang), ...lift(s.price, s.id), done: s.jobs, cat: '', book: `svc=${s.id}` })),
    // `id: null`: a job the pro named in their own words (English), in the pro's own category. `book`: the job in the booking link.
    ...ownShown.map((c) => ({ key: `own-${c.id}`, id: null, name: c.name, ...lift(c.price, null), done: 0, cat: c.category ?? '', book: `own=${c.id}` })),
  ];
  const priced = jobs.filter((j) => j.v != null);
  // "Starting at": the same job and number as on the pro's card in the lists.
  const cheap = lowestOffer(pro, lang), fromPrice = cheap?.price ?? null;
  // The first screen names three jobs: those with a price first, then others without a number; the most done here first.
  const heroJobs = [...jobs].sort((a, b) => Number(b.v != null) - Number(a.v != null) || b.done - a.done).slice(0, 3);
  // "Popular" only when it is true: a pro with real NovaFides history, and each of the three was done here.
  const heroAsk = heroJobs.every((j) => j.v == null);
  const heroTitle = showJobs && heroJobs.every((j) => j.done > 0) ? tr('Popular jobs') : heroAsk ? tr('What {name} does', { name: first }) : tr('Starting prices');
  const minLine = pro.minJob ? tr('Takes jobs from {sum}', { sum: usd(pro.minJob) }) : null;
  const heroNote = [heroAsk && tr('Price on request'), (heroAsk || heroJobs.some((j) => j.raised || (j.per && (pro.minJob ?? 0) > (j.v ?? 0)))) && minLine, feeLine].filter(Boolean).join(' · ');
  const city = placeForLink(sp.loc);
  const place: Record<string, string> = city ? { loc: city } : {};
  const where = city ? `&loc=${encodeURIComponent(city)}` : '';
  const loc = await getLoc(city || null);
  const alsoMap = pro.isDemo ? new Map<string, number>() : await alsoChosen(pro.id, 6);
  // In the order of every list of pros on the site (a good reputation first, then the nearest); how many clients chose
  // each one is said on the card.
  const alsoPros = alsoMap.size ? inTurn((await listPros({ ids: [...alsoMap.keys()] })).filter((p) => lists.get(p.id) !== 'hidden'), loc.pt) : [];
  const voted = new Set<string>(), wrote = new Set<string>(); // (reviews I found helpful, and the ones I wrote: nobody votes for the own one)
  if (me && pro.reviews.length) {
    const db = await supabaseServer(), [hv, own] = await Promise.all([db.from('review_helpful').select('review_id').in('review_id', pro.reviews.map((r) => r.id)), db.from('reviews').select('id').eq('pro_id', pro.id).eq('client_id', me.id)]);
    (extra(hv) ?? []).forEach((x: { review_id: string }) => voted.add(x.review_id));
    (extra(own) ?? []).forEach((x: { id: string }) => wrote.add(x.id));
  }
  const WHY: Record<string, string> = {
    competitor: 'Not counted in the rating: this author praises one pro and gives very low marks to others that everyone else rates well. A moderator is checking.',
    harsh: 'Counts 25%: this author rates much lower than other clients rate the same pros.',
    praise: 'Counts 25%: this author rates much higher than other clients rate the same pros.',
    resolved: 'Counts 50%: the problem was resolved with the pro.',
  };
  const reviewCard = (r: (typeof pro.reviews)[number]) => {
    return (
      <div key={r.id} id={`review-${r.id}`} className="card rv" data-review={r.id}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><b>{shownName(r.who, tr)}</b><Stars n={r.stars} label={tr('{n} of 5 stars', { n: starText(r.stars) })} /></div>
        {r.why && WHY[r.why] && <div className="rv-why">{tr(WHY[r.why])}</div>}
        {r.text && <div lang={textLang(r.text)}>{r.text}</div>}
        {/* The job and the date share one row with "Helpful" (Part 8: a shorter card), before the pro's reply. */}
        <div className="rv-foot"><span className="mu xs">{jobWords(r.service, lang) || tr('Job by agreement')} · {dateLabel(r.date, lang)}{r.resolved && <span className="badge ok" style={{ marginLeft: 8 }}>{tr('Resolved with the pro')}</span>}</span>
          <HelpfulButton reviewId={r.id} count={r.helpful ?? 0} voted={voted.has(r.id)} back={`/${pro.slug}`} disabled={me?.id === pro.id || wrote.has(r.id)} /></div>
        {r.reply && <div className="reply" lang={textLang(r.reply)}><b className="xs acc-t" style={{ display: 'block' }} lang={lang}>{r.replyOffice ? tr('Reply from the office of {company}', { company: r.replyOffice }) : tr('Reply from {name}', { name: first })}{r.replyDate ? ` · ${dateLabel(r.replyDate, lang)}` : ''}</b>{r.reply}</div>}
      </div>
    );
  };
  // Reviews in the order the reader chose (newest first by default), and only one number of stars when a bar was picked.
  const rsort = sp.rsort === 'low' || sp.rsort === 'high' ? sp.rsort : 'new';
  const rstars = /^[1-5]$/.test(sp.rstars ?? '') ? Number(sp.rstars) : 0;
  const roomParams = (patch: Record<string, string>): Record<string, string> =>
    svcId && houseKey && (patch.svc ?? svcId) === svcId ? { h: houseKey } : {};
  const rq = (patch: Record<string, string>) => {
    const u = new URLSearchParams({ ...place, ...(svcId ? { svc: svcId } : {}), ...roomParams(patch), ...(rsort !== 'new' ? { rsort } : {}), ...(rstars ? { rstars: String(rstars) } : {}), ...patch });
    for (const [k, v] of [...u]) if (!v) u.delete(k);
    const qs = u.toString(); return `/pro/${pro.slug}${qs ? `?${qs}` : ''}#reviews`;
  };
  const inView = (list: typeof pro.reviews) => {
    const l = rstars ? list.filter((r) => Math.round(r.stars) === rstars) : list;
    return rsort === 'new' ? l : [...l].sort((a, b) => (rsort === 'low' ? a.stars - b.stars : b.stars - a.stars) || b.date.localeCompare(a.date));
  };
  const starCounts = pro.starCounts ?? [5, 4, 3, 2, 1].map((k) => pro.reviews.filter((r) => Math.round(r.stars) === k).length);
  const fullRv = inView(pro.reviews.filter((r) => (r.weight ?? 1) >= 1)), lessRv = inView(pro.reviews.filter((r) => (r.weight ?? 1) < 1));
  // The 5 first in the chosen order (Part 8, RV-3), the rest one tap away and never removed. In the default order the
  // newest review of 3 stars or fewer is always on view, so a low review is never tucked behind the button (LW-2).
  const RV_FIRST = 5;
  const firstRv = fullRv.length > RV_FIRST + 1 ? fullRv.slice(0, RV_FIRST) : fullRv;
  const pinRv = firstRv.length < fullRv.length && rsort === 'new' && !rstars && !firstRv.some((r) => r.stars <= 3) ? fullRv.slice(RV_FIRST).find((r) => r.stars <= 3) ?? null : null;
  const restRv = fullRv.filter((r) => !firstRv.includes(r) && r !== pinRv);
  const newest = pro.reviews.reduce<string | null>((m, r) => (!m || r.date > m ? r.date : m), null);
  // "… recommends": without a colleague this reader hid or blocked, and without one who takes no jobs and asked not to be shown
  // to new clients. The pro reads the own list whole.
  const colleagues = isOwner ? vouched : vouched.filter((c) => !c.away && lists.get(c.id) !== 'hidden');
  const say = asPro && friendSay(sp.friend, sp.friend === 'sent' && await notesOff(me?.id, 'friends'));
  const friendKind = asPro && !self ? (await friendKinds()).get(pro.id) : undefined;
  // a pro who takes no messages from other pros takes no job invites either (their own setting); as their client I still write
  const [shut, may] = asPro && !self && me?.pro && !pro.isDemo ? await Promise.all([closedToMe([pro.id]), me.pro.status === 'verified' ? mayInvite(me.id) : null]) : [null, null]; const noMates = Boolean(shut?.chat.has(pro.id));
  const inHelpers = asPro && me?.pro && !self ? Boolean(read(await (await supabaseServer()).from('pro_helpers').select('helper_id').eq('pro_id', me.id).eq('helper_id', pro.id).maybeSingle())) : false;
  const targets = contact && me && !pro.isDemo
    ? (await sendTargets(pro.id)).filter((x) => asPro ? x.group !== 'neighbors' : x.group === 'neighbors') : [];
  const myRec = asPro && me?.pro && !self ? read(await (await supabaseServer()).from('pro_recommendations').select('colleague_id').eq('pro_id', me.id).eq('colleague_id', pro.id).maybeSingle()) : null;
  const iBlocked = !self && !pro.isDemo && (await myBlocked()).has(pro.id);
  // Why "Message" did not open a chat (app/messages/actions sends the reason): said near the top, where the reader lands. That this pro
  // blocked the reader is never told: only that they take no messages now.
  const chatNote = sp.chat === 'closed' ? tr('{name} does not take messages from other pros right now.', { name: first })
    : sp.chat === 'blocked' ? (iBlocked ? tr('You blocked {name}. To write to them, press “Unblock” first.', { name: first }) : tr('{name} does not take messages right now.', { name: first }))
    : sp.chat === 'own' && isOwner ? tr('This is your own page. Clients write to you from here, and you answer in Messages.')
    : sp.chat === 'busy' ? tr('You opened too many new chats in the last 24 hours. You can open new ones later. The chats you already have stay open.')
    : sp.chat === 'gone' || sp.chat === 'error' ? tr('The chat did not open. Press “Message” once more.')
    : sp.chat === 'signin' && !me ? tr('Sign in to write to {name}.', { name: first })
    : sp.chat === 'demo' ? tr('Demo mode: chat turns on when the database is connected.') : null;
  // A closed page is seen only by the pro, their office and the admins: they read that clients do not see it, the pro also why.
  const refusal = pro.closed && isOwner ? await refusalOf('pro', pro.id) : null;
  // A client who turned neighbors on may recommend a checked pro to them: on this page only the number grows.
  const mayRec = Boolean(hiring && me && !me.pro && !me.companies.length && !pro.isDemo && !pro.unchecked && !iBlocked && (await myNeighborhood(me.id, false)).on);
  const iRec = mayRec ? await iRecommend(me!.id, pro.id) : null; // how many of my answers to neighbors name this pro
  const nv = howMany(sp.nb), { list: votes, more: moreVotes } = cut(me?.role === 'admin' ? await votesOf(pro.id, nv + 1) : [], nv); // the owner of the site: who recommends, to remove a false one
  const postAsks = isOwner ? await askedAfter(posts.map((p) => p.id)) : new Map<string, number>();
  if (notes.length) await notesSeen(await supabaseServer(), page, notes);
  const context = (svcId ? `&svc=${svcId}` : '') + where;
  const bookHref = (t?: string) => `/book?pro=${pro.slug}${context}${svcId ? room : ''}${t ? `&t=${encodeURIComponent(t)}` : ''}`;
  const estHref = `/book?pro=${pro.slug}&estimate=1${context}${svcId ? room : ''}`;
  const clientAction = needsRequest ? <Link className={takes ? 'btn ghost' : 'btn'} href={estHref}>{tr('Ask for estimate')}</Link>
    : threadHref ? <Link className="btn ghost" href={threadHref}><Icon name="chat" /> {tr('Message {name}', { name: first })}</Link> : null;
  // A job of the list or one of the pro's own: the form opens with that job chosen.
  const jobHref = (j: { book: string }) => `/book?pro=${pro.slug}&${j.book}${where}${svcId && j.book === `svc=${svcId}` ? room : ''}`;
  const q = (patch: Record<string, string>) => `/pro/${pro.slug}?${new URLSearchParams({ ...place, ...(svcId ? { svc: svcId } : {}), ...roomParams(patch), ...patch })}`;
  const selSvc = svcId ? serviceById(svcId) : undefined;
  const { v: selPrice, raised: selRaised, per: selPer } = lift(svcId ? proPrice(pro, svcId) : null, svcId ?? null);
  // The number in the price box: the chosen job's, else the lowest the pro set.
  const boxPrice = selSvc ? selPrice : fromPrice, boxPer = selSvc ? selPer : cheap?.per ? ` ${tr(cheap.per)}` : '';
  // The pro's smallest job is said beside a number it changed, or beside a price per hour or per piece it does not change.
  const selMin = selRaised || (Boolean(selPer) && pro.minJob != null && pro.minJob > (selPrice ?? 0));
  // Switch pros and keep the task (audit p6): the lines of the results page in the same order, a good reputation first,
  // then the nearest to the client, a company as one line for its team. Only those who offer this job, may take it and
  // take jobs now, without the ones this client hid or blocked; this pro keeps their own place among them.
  const rest = selSvc && hiring ? (await listPros({ trade: selSvc.trade, serviceId: selSvc.id }))
    .filter((p) => p.id !== pro.id && p.isDemo === pro.isDemo && p.accepting && mayTake(p, selSvc.id) && lists.get(p.id) !== 'hidden') : [];
  const lines = rest.length ? (await linesFor([pro, ...rest], loc.pt))({ svc: svcId }) : [];
  const at = lines.findIndex((l) => l.key === lineKey(pro)), n = lines.length;
  const prevLine = n > 2 ? lines[(at - 1 + n) % n] : null; // with two, one link is enough
  const nextLine = n > 1 ? lines[(at + 1) % n] : null;
  // A price stands by a name only when that pro set it (for a team "from": the lowest its technicians set). The page of
  // another pro keeps the scroll place; a company's page opens from its top.
  const switchTo = (l: Line, back: boolean) => {
    const set = l.team.flatMap((c) => (c.price != null ? [c.price] : []));
    return (
      <Link scroll={Boolean(l.co)} href={`${l.co ? `/company/${l.co.slug}` : `/pro/${l.team[0].p.slug}`}?svc=${svcId}${where}${room}`}>
        {back && <i aria-hidden>‹</i>}
        <span className="yt-who"><span>{l.co?.name ?? callName(l.team[0].p.name)}</span>{' '}{set.length > 0 && <span className="num">{l.team.length > 1 ? `${tr('from')} ` : ''}{usd(Math.min(...set))}{selPer}</span>}</span>
        {!back && <i aria-hidden>›</i>}
      </Link>);
  };
  const sticky = takes || (contact && !pro.isDemo && !noMates);
  const sk = pro.skills;
  // A skill no review rated (all five are optional) is left out.
  const rows: SkillRow[] = (stats && sk ? [
    { key: 'p', name: tr('Punctuality'), icon: 'clock', score: sk.punctuality, desc: tr('Clients rate: did the pro arrive within the agreed time and warn about a change?'), sample: tr('Rated {n} of 5', { n: (sk.punctuality ?? 0).toFixed(1) }) },
    { key: 'q', name: tr('Workmanship'), icon: 'tool', score: sk.workmanship, desc: tr('Clients rate: was the work done well and explained clearly?'), sample: showJobs ? tr('{n} verified jobs on NovaFides', { n: pro.jobs }) : '' },
    { key: 'c', name: tr('Cleanliness'), icon: 'spark', score: sk.cleanliness, desc: tr('Clients rate: were floors and furniture protected and the place left clean?'), sample: tr('Rated {n} of 5', { n: (sk.cleanliness ?? 0).toFixed(1) }) },
    { key: 'r', name: tr('Communication'), icon: 'chat', score: sk.communication, desc: tr('Clients rate: was it clear what happens before, during and after the visit?'), sample: pro.responseMin ? tr('Replies in about {t}', { t: replyTime(pro.responseMin, tr, lang) }) : '' },
    { key: 't', name: tr('Pricing transparency'), icon: 'tag', score: sk.pricing, desc: tr('Clients rate: was the price clear before the work, and did the bill match it?'), sample: tr('Rated {n} of 5', { n: (sk.pricing ?? 0).toFixed(1) }) },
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
    <div className={`themed ${theme === 'light' ? 'light' : pro.base}${sticky ? ' has-sticky' : ''}`} style={{ ['--acc' as string]: pro.accent }}>
      {!pro.isDemo && <ViewPing pro={pro.id} />}
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />}
      <div className="pad"><div className="in" style={{ maxWidth: 1040, paddingBottom: 40 }}>

        {pro.isDemo && <div className="note demo-note" style={{ marginTop: 12 }}>🧪 <b>{tr('Demo profile')}</b> · {tr('This is an example profile. It shows how NovaFides works; requests cannot be sent to it.')} {hiring && <Link href="/search">{tr('Find a pro')}</Link>}</div>}
        {hiring && <div className="backrow"><BackToResults fallback={selSvc ?? asked ? `/search?svc=${(selSvc ?? asked)!.id}${where}${room}` : `/search?trade=${pro.trade}${where}`} /></div>}
        {pro.closed && (refusal ? <div style={{ marginTop: 14 }}><AskCheck kind="pro" id={pro.id} tr={tr} lang={lang} /></div> : <p className="note sm" role="note" style={{ margin: `${isOwner ? 14 : 4}px 0 0` }}>{tr(isOwner ? 'Clients do not see your page now' : 'Clients do not see this page now')}.</p>)}
        {chatNote && <p className="note sm chat-note" id="chat-note" role="status">{chatNote}{sp.chat === 'signin' && <> <Link href={signInAgain(`/pro/${pro.slug}`, 'message')}>{tr('Sign in')} →</Link></>}{sp.chat === 'own' && <> <Link href="/messages">{tr('Messages')} →</Link></>}</p>}
        {/* The job in the link is not one this pro does: why, and who does it. Asking is offered only where it can help (as
            under the results: the same trade, or a handyman for a small job), and not for a job the pro turned off. */}
        {asked && hiring && <p className="note sm not-here" role="note">{!mayTake(pro, asked.id)
          ? <>{licenseNeeded(asked) ? tr('In California “{job}” needs a contractor license, so {name} can’t take it.', { job: svcName(asked, lang), name: first }) : tr(LICENSE_WHY.price)}
              <span className="nh-go"><Link href={`/search?svc=${asked.id}${where}${room}`}>{tr('Who can take it')} →</Link></span></>
          : <>{tr('{name} does not list “{job}”.', { name: first, job: svcName(asked, lang) })}
              <span className="nh-go">{takesVisits(pro) && !pro.servicesOff?.includes(asked.id) && (asked.trade === pro.trade || (pro.trade === 'handyman' && asked.handymanOk)) && <Link href={`/book?pro=${pro.slug}&svc=${asked.id}&estimate=1${where}${room}`}>{tr('Ask if they take it')} →</Link>}
                <Link href={`/search?svc=${asked.id}${where}${room}`}>{tr('See who does it')} →</Link></span></>}</p>}
        <div className="ph3 phero2 pf-hero">
          <div style={{ minWidth: 0 }}>
            <h1 className="pname">{pro.name}</h1>
            {/* The first screen says who this is, what they do, what it costs and whether to trust them (Part 8). Right under
                the name: the license line California asks for wherever a contractor advertises (the CSLB number linked to the
                state record, with the month NovaFides checked it; a technician's company license; "No contractor license";
                or "New · not checked yet"), then the rating with its count. Both stand above the big business name, so a long
                business name (up to four lines) never pushes them below the first screen of a short laptop window. */}
            {(pro.unchecked || !pro.isDemo) && <div className="hchip htop">
              {pro.unchecked && <CheckChip target="checked" className="tchip unchk">{tr('New · not checked yet')}</CheckChip>}
              {!pro.isDemo && <LicenseTag license={pro.license} state={pro.licenseState} tr={tr} className="tchip lic-tag" company={pro.licenseFrom === 'company'} />}
              {!pro.isDemo && pro.license && pro.checkedAt.license && <span className="hchk">{tr('license checked {date}', { date: monthLabel(pro.checkedAt.license, lang) })}</span>}
            </div>}
            {/* The stars drawn match the average (4.4 draws four), and it shows from three reviews, as everywhere else. */}
            <a className="hrate" href="#reviews">{showStars(pro)
              ? <><Stars n={pro.rating!} label={tr('{n} of 5 stars', { n: pro.rating!.toFixed(1) })} /> <b className="num">{pro.rating!.toFixed(1)}</b> · {nForm(pro.reviewCount, lang, FORMS.reviewsN)}</>
              : pro.reviewCount > 0 ? nForm(pro.reviewCount, lang, FORMS.reviewsN) : tr('No reviews yet')}</a>
            {pro.company
              ? <Link className="pco" style={{ ['--pl' as string]: longWord(line) }} href={`/company/${pro.company.slug}${selSvc ?? asked ? `?svc=${(selSvc ?? asked)!.id}${where}${room}` : city ? `?loc=${encodeURIComponent(city)}` : ''}`}>{line.toUpperCase()}<b>.</b></Link>
              : <span className="pco" style={{ ['--pl' as string]: longWord(line, role) }}>{line.toUpperCase()}{role && <><br />{role.toUpperCase()}</>}<b>.</b></span>}
            {pro.area && <div className="locline"><Icon name="pin" size={18} /> {pro.area} · {tr('San Francisco Bay Area')}</div>}
            {iBlocked && <p className="note sm blocked-top">🚫 {tr('You blocked this person.')} <a href="#block">{tr('Unblock')}</a></p>}
            {/* Laptop and tablet: the two main buttons on the first screen (a phone has them in the bar at the bottom). */}
            {contact && <div className="hero-cta">
              {takes && <Link className="btn" href={bookHref()}>{tr('Request a time')} <Icon name="arrow" /></Link>}
              {clientAction ?? (noMates ? <NoMessages tr={tr} name={first} /> : pro.isDemo ? <Link className="btn ghost" href={`/callback?pro=${pro.slug}${context}&msg=1`}><Icon name="chat" /> {tr('Message {name}', { name: first })}</Link>
                : <Press action={openChat} nav className="hero-chat"><input type="hidden" name="pro" value={pro.slug} /><ConfirmButton data-again="message" ask={pausedAsk} className={pro.accepting ? 'btn ghost' : 'btn'}><Icon name="chat" /> {tr('Message {name}', { name: first })}</ConfirmButton></Press>)}
            </div>}
          </div>
          <div className="pf-details">
            {showJobs && <FlipCounter jobs={pro.jobs} />}
            {pro.online && <div className="onl"><span className="dot" />{pro.onlineArea ? tr('Online in {city}', { city: pro.onlineArea }) : tr('Online now')}{pro.onlineSpot ? ` · ${tr('takes jobs within {n} mi', { n: pro.onlineSpot.radius })}` : ''}</div>}
            {pro.urgent && <div className="badge urg" style={{ marginTop: 8 }}>⚡ {pro.urgentFee ? tr('Takes urgent calls · +{fee} call-out', { fee: usd(pro.urgentFee) }) : tr('Takes urgent calls')}</div>}
            {/* The level says how it is earned (only from NovaFides jobs and ratings): the rules page lists what counts. */}
            {stats
              ? <Link className="hexlvl" href="/rules#levels" title={tr(levelOf(pro.jobs, pro.rating).rule)}><i /><div><small>{tr('Pro level')} · {tr('how it is earned')}</small><b style={{ color: 'var(--cu-l)' }}>{tr(levelOf(pro.jobs, pro.rating).n)}</b></div></Link>
              : null}
            {selSvc
              ? <div className="yourtask">
                  <small>{tr('Your task')} · <Link href={`/pro/${pro.slug}${city ? `?loc=${encodeURIComponent(city)}` : ''}#prices`} scroll={false}>{tr('Change')}</Link></small>
                  <span className="yt-row"><b>{svcName(selSvc, lang)}</b>{selPrice != null ? <b className="num">{usd(selPrice)}{selPer && <small className="mu">{selPer}</small>}</b> : <b className="yt-ask">{tr('Price on request')}</b>}</span>
                  {/* The price is the pro's smallest job, or there is no price: the least this pro comes for, as on the card. */}
                  {minLine && (selMin || selPrice == null) && <span className="mu xs">{minLine}</span>}
                  <span className="xs">{selPrice != null ? feeText('Visit fee {fee}: if you hire the pro, it goes toward this total.') : feeLine}</span>
                  {slots[0] && takes && <span className="xs">🕑 {slotLabel(slots[0], tr).join(', ')} · {tr('the pro confirms the time')}</span>}
                  {/* No price of the pro's own: what the job usually costs is one tap away on its own page, never here as a number. */}
                  {selPrice != null ? <a className="xs" href="#task">{tr('What is included')} →</a> : <Link className="xs" href={`/services/${selSvc.id}`}>{tr('What this job usually costs')} →</Link>}
                  {nextLine && <span className="yt-switch" role="group" aria-label={tr('Other pros for this job')}>
                    {prevLine ? switchTo(prevLine, true) : <span />}
                    <span className="mu xs">{at + 1} / {n}</span>
                    {switchTo(nextLine, false)}
                  </span>}
                </div>
              : <HeroJobs title={heroTitle} note={heroNote} jobs={heroJobs.map((j) => ({ id: j.key, name: j.name, own: !j.id, price: j.v, per: j.per, href: takes ? jobHref(j) : undefined }))} />}
          </div>
          <div className="figcol">
            <div className="lbl">{tr(tradeLabel(pro)).toUpperCase()} / {tr(colorWord(pro.accent))}</div>
            <Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} figure={pro.figureUrl} big />
          </div>
        </div>

        {/* The figures: stars drawn as the average is (4.4 draws four), and a figure that is not known is left out (never "—"). */}
        <div className="kp3" style={{ gridTemplateColumns: `repeat(${1 + (pro.years > 0 ? 1 : 0) + (pro.responseMin != null ? 1 : 0)},minmax(0,1fr))` }}>
          <div>{showStars(pro)
            ? <><span className="num">{pro.rating!.toFixed(1)}</span><small><Stars n={pro.rating!} label={tr('{n} of 5 stars', { n: pro.rating!.toFixed(1) })} /><br />{nForm(pro.reviewCount, lang, FORMS.reviewsN)}</small></>
            : pro.reviewCount > 0 ? <><span className="num">{pro.reviewCount}</span><small>{nForm(pro.reviewCount, lang, FORMS.reviewsN).replace(/^\d+\s*/, '')}<br />{pro.reviewCount >= STARS_MIN ? <Link href="/rules#rating">{tr('The average shows once {n} of them count', { n: STARS_MIN })}</Link> : tr('The average shows from 3 reviews')}</small></>
            : <><span className="num" style={{ fontSize: 'clamp(20px,4.4vw,30px)' }}>{tr('New to NovaFides')}</span><small>{tr('No reviews yet')}</small></>}</div>
          {pro.years > 0 && <div><span className="num">{pro.years}</span><small>{yearsWord(pro.years, lang)}<br />{tr('reported by the pro')}</small></div>}
          {pro.responseMin != null && <div><span className="num">{replyParts(pro.responseMin, tr, lang)[0]}<span style={{ fontSize: '.45em' }}> {replyParts(pro.responseMin, tr, lang)[1]}</span></span><small>{tr('typical response')}</small></div>}
        </div>

        {/* Each check says when, and opens "What NovaFides checked" below (the license is under the name, linked to CSLB). */}
        <div className="tchips">
          {!pro.isDemo && pro.verified.id && <CheckChip target="checked" className="tchip">{tr('ID checked')}{pro.checkedAt.id ? ` · ${monthLabel(pro.checkedAt.id, lang)}` : ''}</CheckChip>}
          {!pro.isDemo && ins && <CheckChip target="checked" className="tchip">{tr(ins.chip)}{pro.checkedAt.insured ? ` · ${tr('seen {date}', { date: monthLabel(pro.checkedAt.insured, lang) })}` : ''}</CheckChip>}
          {pro.languages.length > 0 && <span className="tchip">{pro.languages.map((l) => tr(l)).join(', ')}</span>}
        </div>
        {/* Links to the parts clients look for, near the top (Part 8, DT-3): one row, only the parts this page has. */}
        <nav className="pf-toc" aria-label={tr('On this page')}>
          {(offered.length > 0 || ownShown.length > 0) && <a href="#prices">{tr('Prices')}</a>}
          {pro.photos.length > 0 && <a href="#photos">{tr('Photos')} <small>{pro.photos.length}</small></a>}
          <a href="#reviews">{tr('Reviews')}{pro.reviewCount > 0 && <> <small>{pro.reviewCount}</small></>}</a>
          {nb.people > 0 && <a href="#neighbors">{tr('Neighbors')} <small>{nb.people}</small></a>}
          {pro.serviceArea && <a href="#area">{tr('Area')}</a>}
        </nav>

        {!isOwner && !iBlocked && !pro.closed && !pro.isDemo && takes && !barred && !asked && !JOB_DANGER[svcId ?? ''] &&
          <StepHint lang={lang} step={selSvc && selPrice == null ? 'priceMissing' : 'profile'} />}
        {!pro.isDemo && <details className="card trustinfo" id="checked">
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
            <li className={ins ? 'y' : 'n'}><b>{tr('Insurance')}</b>: {ins ? <>{tr(ins.seen)}{pro.checkedAt.insured && ` · ${dateLabel(pro.checkedAt.insured, lang)}`}</> : tr('not confirmed')}</li>
            <li className="i"><b>{tr('Reviews')}</b>: {tr('only from clients with a finished NovaFides job; a review is never removed for being negative')}{(outside ?? []).length > 0 && `. ${tr('Reviews of jobs outside NovaFides stand apart, and NovaFides did not check them')}`}</li>
            <li className="i"><b>{tr('Experience and skills')}</b>: {tr('written by the pro')}</li>
          </ul>
          <span className="mu xs">{tr('A check confirms the item at that date. It is not a guarantee of future work; if something goes wrong, use “Report a problem” in the order.')}</span>
        </details>}
        {me?.role === 'admin' && <TeamBox kind="pro" id={pro.id} tr={tr} lang={lang} />}
        {barred && hiring && <div className="note" style={{ marginTop: 16 }}>{tr(minWhy(pro), { name: first, sum: usd(pro.minJob!) })} <Link href={`/search?${selSvc ? `svc=${selSvc.id}` : `trade=${pro.trade}`}${where}${selSvc ? room : ''}`}>{tr('Find another pro')} →</Link></div>}
        {contact && !barred && !pro.accepting && !pro.isDemo && <div className="note" style={{ marginTop: 16 }}>{needsRequest ? tr('Ask for an estimate: they answer when they are back') : pro.pausedUntil ? tr('{name} is not taking new jobs right now: back on {date}. You can still send a message.', { name: first, date: shortDay(pro.pausedUntil, lang) }) : tr('{name} is not taking new jobs right now. You can still send a message.', { name: first })}</div>}
        {selSvc && <details className="card taskinfo">
          <summary>{tr(selPrice != null ? 'What the price for “{job}” means' : 'How you get the price for “{job}”', { job: svcName(selSvc, lang) })}</summary>
          <ul id="task">
            <li>{selPrice != null
              ? tr('{price} is {name}’s own price for this job. The exact price is agreed in a quote before work starts. You pay more than that only if you agree to it. Sales tax on materials may be added.', { price: usd(selPrice) + selPer, name: first })
              : tr('{name} has not set a price for this job. The exact price is agreed in a quote before work starts. You pay more than that only if you agree to it. Sales tax on materials may be added.', { name: first })}</li>
            <li>{feeText(selPrice != null ? 'Visit fee {fee}: if you hire the pro, it goes toward this total. If after the visit you decide not to do the work, you pay only the visit fee.'
              : 'Visit fee {fee}: if you hire the pro, it goes toward the price. If after the visit you decide not to do the work, you pay only the visit fee.')}</li>
            {pro.urgent && pro.urgentFee ? <li>{tr('Urgent visit +{fee}', { fee: usd(pro.urgentFee) })}</li> : null}
            <li>{tr('What can change the price')}: {PRICE_FACTORS[selSvc.trade].map((f) => tr(f)).join('; ')}.</li>
            {!pro.license && <li>{tr('Without a checked CSLB license this pro takes only jobs under $1,000 total (labor and materials) with no permit. If the job turns out bigger, the pro must say so before starting.')}</li>}
          </ul>
        </details>}
        <div className="pricebox2">
          {/* The price of the chosen job, else the lowest price the pro set; with neither, how the client gets one. */}
          <div className="selprice">
            {selSvc ? <div className="mu">{svcName(selSvc, lang)}</div> : fromPrice != null && <div className="mu">{tr('Starting at')}</div>}
            {boxPrice != null ? <div className="big num">{usd(boxPrice)}{boxPer && <small className="mu" style={{ fontSize: '.45em' }}>{boxPer}</small>}</div>
              : <><div className="ask-price">{tr('Price on request')}</div><div className="mu xs">{tr('The exact price is agreed in a quote before work starts.')}</div></>}
            {selMin && <div className="mu xs">{minLine}</div>}
            <div className="mu xs">{selPrice != null ? feeText('Visit fee {fee}: if you hire the pro, it goes toward this total.') : feeLine}{selSvc && pro.urgent && pro.urgentFee ? ` · ${tr('Urgent visit +{fee}', { fee: usd(pro.urgentFee) })}` : ''}{selPrice != null && <> · <a href="#task">{tr('What is included')}</a></>}</div>
            {pro.tripFee == null && !pro.isDemo && (isOwner ? <Link className="xs tap" href="/account/work">{tr('Set your visit fee')} →</Link>
              : threadHref ? <Link className="xs tap" href={threadHref}>{tr('Ask {name} in a message', { name: first })} →</Link>
              : hiring && !needsRequest && !noMates && <Press action={openChat} nav className="xs"><input type="hidden" name="pro" value={pro.slug} /><ConfirmButton ask={pausedAsk} className="linkbtn">{tr('Ask {name} in a message', { name: first })} →</ConfirmButton></Press>)}
          </div>
          {contact && <div className="contact">
            <h2 className="contact-h">{tr('Contact {name}', { name: first })}</h2>
            {minLine && <span className="mu sm">💵 {minLine}</span>}
            <div className="cta2">
              {takes && <Link className="btn" href={bookHref()}>{tr('Request a time')} <Icon name="arrow" /></Link>}
              {takes && <span className="mu xs cta-hint">{tr('The pro confirms the visit. Nothing is booked until then.')}</span>}
              {takes && !needsRequest && <Link className="btn ghost" href={estHref}>{tr('Ask for estimate')}</Link>}
              {clientAction ?? (noMates ? <NoMessages tr={tr} name={first} /> : pro.isDemo ? <Link className="btn ghost" href={`/callback?pro=${pro.slug}${context}&msg=1`}><Icon name="chat" /> {tr('Message {name}', { name: first })}</Link>
                : <Press action={openChat} nav><input type="hidden" name="pro" value={pro.slug} /><ConfirmButton data-again="message" ask={pausedAsk} className="btn ghost" style={{ width: '100%' }}><Icon name="chat" /> {tr('Message {name}', { name: first })}</ConfirmButton></Press>)}
              {hiring && <Link className="btn ghost" href={`/callback?pro=${pro.slug}${context}`}>📞 {tr('Request a call back')}</Link>}
              {phone && !callsPaused && <div className="callrow">
                {pro.isDemo ? <span className="btn ghost off">📞 {phone}</span> : <a className="btn ghost" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>📞 {tr('Call')} {phone}</a>}
                {callText && <span className="mu xs">{callOpen ? <><i className="dot-live" aria-hidden /> {tr('Takes calls now')} · </> : <>{tr('Not taking calls right now')} · </>}{tr('Calls')}: {callText}</span>}
                {pro.callFrom === 'clients' && <span className="mu xs">🔒 {tr('You see this number because you are a client of this pro.')}</span>}
              </div>}
              {callsPaused && (phone || pro.callFrom === 'clients') && <div className="callrow"><span className="mu sm">📵 {needsRequest ? tr('Not taking calls right now') : tr('{name} is not taking calls right now. Write a message: the answer comes when {name} is back.', { name: first })}</span></div>}
            </div>
            {hiring && <><p className="mu xs" style={{ margin: '8px 0 0' }}>{tr(takes || needsRequest ? 'Estimate: describe the problem and add photos, the pro answers in the chat. Call back: leave your number and when it is convenient.' : 'Call back: leave your number and when it is convenient.')}</p>
            {/* California's rules for hiring a contractor, from CSLB's guide for clients (B&P 7159); older clients need them most. */}
            {/* Folded, so the contact block stays short on a phone (Part 8, DT-4); one tap opens it. */}
            <details className="rights xs"><summary><b>{tr('Your rights when hiring')}</b></summary><p className="rights-t">{tr('get a written contract; the down payment is at most 10% of the price or $1,000, whichever is less; most home improvement contracts can be canceled within 3 business days (5 if you are 65 or older).')} <a href={lang === 'es' ? CSLB_GUIDE.es : CSLB_GUIDE.en} target="_blank" rel="noreferrer">{tr('CSLB guide for clients')} ↗</a></p></details></>}
          </div>}
        </div>
        {asPro && me?.pro?.status === 'verified' && friendKind === 'incoming' && <div className="note fr-ask"><span>🤝 {tr('{a} wants to add you as a friend.', { a: first })}</span><FriendButtons id={pro.id} name={first} kind="incoming" checked={!pro.unchecked} back={`/pro/${pro.slug}`} tr={tr} /></div>}
        <div className="chips" style={{ marginTop: 12 }}>
          {hiring && <SaveButton proId={pro.id} initial={saves.get(pro.id) ?? null} count={saved} />}
          {asPro && me?.pro?.status === 'verified' && !isOwner && !pro.isDemo && friendKind !== 'incoming' && <FriendButtons id={pro.id} name={first} kind={friendKind} checked={!pro.unchecked} back={`/pro/${pro.slug}`} tr={tr} />}
          {asPro && me?.pro && me.pro.status !== 'verified' && !isOwner && !pro.isDemo && <span className="mu xs">{tr('Friend requests open once your profile is checked.')}</span>}
          {isOwner && saved > 0 && <span className="badge cu">♥ {nForm(saved, lang, FORMS.savedYou)}</span>}
          {asPro && me?.pro?.status === 'verified' && !isOwner && (inHelpers
            ? <Link className="btn sm" href="/friends?tab=helpers">✓ {tr('In my Pros I need')}</Link>
            : !pro.isDemo && <Press action={friendStep}><input type="hidden" name="do" value="need" /><input type="hidden" name="id" value={pro.id} /><input type="hidden" name="back" value={`/pro/${pro.slug}`} /><button className="btn ghost sm" title={tr('Your private list: keep this pro for future jobs without adding them as a friend.')}>🧰 {tr('Add to Pros I need')}</button></Press>)}
          {may === 'yes' && !pro.unchecked && !shut?.mate.has(pro.id) && !iBlocked && <Link className="btn ghost sm" href={`/friends/invite?to=${pro.slug}`}>🗓 {tr('Invite to a job')}</Link>}
          <a className="btn ghost sm" href={`/api/vcard/${pro.slug}`}>{tr('Save to contacts')}</a>
          <Link className="btn ghost sm" href={`/pro/${pro.slug}/card`}>{tr('QR code')}</Link>
        </div>
        {/* (brought into view: the buttons of a refusal stand far down the page, and it opens at its top) */}
        {say && <p className="sm" id="me-tools"><Said ok={say.ok} text={tr(say.text)} drop="friend" />{['friends', 'sent', 'already', 'accepted'].includes(sp.friend ?? '') ? <> <Link href="/friends?tab=friends">{tr('My pro friends')} →</Link></> : null}</p>}
        {asPro && sp.helper === '1' && <p className="sm" id="me-tools"><Said ok text={tr('Saved in your Pros I need. Find them any time in My pro friends → Pros I need.')} drop="helper" /></p>}
        {me && contact && !pro.isDemo && <details className="send-pro" id="send">
          <summary className="btn ghost sm">📨 {tr('Send to a friend')}</summary>
          {targets.length
            ? <ActionForm action={sendProTo} className="list" style={{ gap: 8, marginTop: 8 }}>
                <input type="hidden" name="pro" value={pro.slug} />
                <select className="inp" name="to" required defaultValue="" aria-label={tr('Who gets it')}>
                  <option value="" disabled>{tr('Who gets it')}</option>
                  {(['friends', 'helpers', 'neighbors'] as const).map((g) => { const list = targets.filter((x) => x.group === g); return list.length ? (
                    <optgroup key={g} label={tr(g === 'friends' ? 'Friends' : g === 'helpers' ? 'Pros I need' : 'Neighbors')}>{list.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</optgroup>) : null; })}
                </select>
                <input className="inp" name="note" maxLength={300} placeholder={tr('A few words, e.g. “Did my panel, fair price.”')} aria-label={tr('Your note')} />
                <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send in a chat')}</button>
              </ActionForm>
            : <p className="mu sm" style={{ marginTop: 8 }}>{tr(asPro ? 'Add pro friends or Pros I need first, then you can send them pages like this in a chat.' : 'Join your neighbors first: then you can send them pros you trust in a chat.')} <Link href={asPro ? '/friends?tab=friends' : '/neighbors'}>{tr(asPro ? 'My pro friends' : 'Neighbors')} →</Link></p>}
        </details>}
        {me && !self && !pro.isDemo && <div className="pf-block" id="block"><BlockPerson id={pro.id} name={first} blocked={iBlocked} back={`/pro/${pro.slug}`} pros={Boolean(me.pro)} office={me.companies.some((c) => c.role !== 'technician')} tr={tr} className="linkbtn xs mu2" /></div>}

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
              {!pro.bio && !pro.experience && <p className="mu">{tr('No description yet.')}{isOwner && <> <Link href="/account/profile">{tr('Edit profile')} →</Link></>}</p>}
            </div>
          </div>
          {/* Only facts the page does not already show above (years and reply time are in the figures, the license
              under the name, insurance and languages in the chips, the area and the photos in their own parts): Part 8, DT-4. */}
          {pro.memberSince && !pro.isDemo && <ul className="pf-facts sm">
            <li><Ic3d name="calendar" size={30} />{tr('On NovaFides since {date}', { date: dateLabel(pro.memberSince, lang) })}</li>
          </ul>}
          {/* The pro's own words: marked English for screen readers in the Spanish and Russian interface (AX-2). */}
          {pro.skillTags.length > 0 && <div className="pf-skills"><h3>{tr('Skills')}</h3><div className="tags" lang="en">{pro.skillTags.map((t) => <span key={t}>{t}</span>)}</div></div>}
        </section>

        {pro.serviceArea && <div className="blk" id="area">
          <h2 className="h-ic"><Ic3d name="location" size={40} />{tr('Service area')}</h2>
          {/* The area in words first; the map loads only when asked (Part 8, DT-2). The ZIP check uses the same area as the
              map (a circle around a rounded center, or the shape the pro drew): never the pro's exact address. */}
          <p className="area-t">{areaLine}</p>
          {areaTowns.length > 0 && <p className="mu sm area-towns">{tr('Cities include {list}.', { list: areaTowns.join(', ') })}</p>}
          <AreaCheck slug={pro.slug} lat={c0!.lat} lng={c0!.lng} radius={pro.serviceArea.radius} polygon={pubPoly} who={first} />
        </div>}

        <div className="blk pf-photos" id="photos">
          <h2>{tr('Work photos')}{pro.photos.length > 0 && <> <small>{tr(pro.photos.length === 1 ? '{n} photo' : '{n} photos', { n: pro.photos.length })}</small></>}</h2>
          {pro.photos.length ? <WorkPhotos photos={pro.photos} proName={pro.name} askSlug={!pro.isDemo && takes && me?.id !== pro.id ? pro.slug : null} licensed={pro.trade !== 'handyman' && Boolean(pro.license)}
            ownPrices={Object.fromEntries(pro.services.flatMap((s) => (s.price != null ? [[s.id, s.price]] : [])))} paused={hiring && !pro.isDemo && !pro.accepting} /> : <p className="mu">{tr('No work photos yet.')}{isOwner && <> <Link href="/account#work-photos">{tr('Add photos')} →</Link></>}</p>}
        </div>

        {(posts.length > 0 || isOwner) && <div className="blk">
          <h2>{tr('Posts')} <small><a href="/feed">{tr('Work & tips')} →</a></small></h2>
          {isOwner && <p className="sm" style={{ marginTop: 0 }}><Link href="/feed?new=1">{tr('Share new work in “Work & tips”')} →</Link></p>}
          <div className="list">{posts.map((p) => <PostCard key={p.id} p={p} tr={tr} lang={lang} mine={self} hiring={hiring} meId={me?.id ?? null} admin={me?.role === 'admin'} path={`/pro/${pro.slug}`} tools={isOwner} asked={postAsks.get(p.id)} />)}</div>
        </div>}

        {projects.length > 0 && <div className="blk">
          <h2>{tr('Client projects')} <small>{tr('confirmed by {name}', { name: first })}</small></h2>
          <div className="list">{projects.map((p) => <ProjectCard key={p.id} p={p} tr={tr} lang={lang} meId={me?.id ?? null} admin={me?.role === 'admin'} />)}</div>
        </div>}

        {(colleagues.length > 0 || isOwner) && <div className="blk" id="recommends">
          <h2>{tr('{name} recommends', { name: first })} <small>{tr('trusted colleagues')}</small></h2>
          {isOwner && !colleagues.length && <p className="mu sm">{tr('Open another pro’s page and press “Recommend” to vouch for a colleague you trust: an electrician, a handyman, a drain specialist.')}</p>}
          <div className="colls">{colleagues.map((c) => (
            <div key={c.id} className="card coll" style={{ ['--acc' as string]: c.accent }}>
              <a href={`/${c.slug}`} className="ava"><Figure name={c.name} accent={c.accent} photo={c.photoUrl} /></a>
              <span style={{ minWidth: 0 }}><a href={`/${c.slug}`}><b>{c.name}</b></a><br /><span className="mu xs">{tr(tradeLabel(c as { trade: Trade; customTrade?: string | null }))}{c.note && <> · <span lang={textLang(c.note)}>{tr('“{q}”', { q: c.note })}</span></>}</span><br /><LicenseTag license={c.license} state={c.licenseState} tr={tr} company={c.company} className="lic-tag xs" /></span>
              {isOwner && <Press action={unrecommendPro} className="coll-x"><input type="hidden" name="colleague" value={c.id} /><input type="hidden" name="path" value={`/${pro.slug}`} /><button className="btn ghost sm" aria-label={`${tr('Remove')}: ${c.name}`}>✕</button></Press>}
            </div>))}</div>
        </div>}

        {asPro && me?.pro && me.pro.status === 'verified' && !isOwner && !myRec && !pro.unchecked && <div className="blk">
          <ActionForm action={recommendPro} className="card formcard" keep>
            <b>{tr('Do you trust {name}? Recommend them on your page.', { name: first })}</b>
            <input type="hidden" name="colleague" value={pro.id} /><input type="hidden" name="path" value={`/${pro.slug}`} />
            <input className="inp" name="note" maxLength={140} placeholder={tr('Why? E.g. “My go-to electrician, always on time.”')} aria-label={tr('Your note')} />
            <OpenText names="note" english />
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Recommend')}</button>
          </ActionForm>
        </div>}
        {asPro && me?.pro && myRec && <div className="blk"><p className="okmsg sm" role="status" style={{ margin: 0 }}>✓ {tr('You recommend {name} on your page.', { name: first })} <Link href={`/pro/${me.pro.slug}#recommends`}>{tr('See it or take it back')} →</Link></p></div>}

        {/* (not while there is no job this pro may take: their prices are set, only not offered, and the note above says why) */}
        {!barred && <div className="blk" id="prices">
          <h2>{tr('Services and prices')}</h2>
          <p className="mu sm" style={{ margin: '4px 0 6px' }}>{tr(priced.length ? 'Prices on this page are the pro’s own. The exact price is agreed in a quote before work starts; sales tax on materials may be added.'
            : '{name} has not set prices yet. The exact price is agreed in a quote before work starts; sales tax on materials may be added.', { name: first })}{(priced.length > 0 || pro.tripFee != null) && ` ${feeLine}`}</p>
          {/* The jobs of the site's list (and the pro's own ones without a category), then the pro's own categories. In each:
              first the jobs with a price, a row for each; then the names of the others together, so "Price on request" is
              said once and not down a long column. */}
          {[...new Set(['', ...jobs.map((j) => j.cat)])].map((cat) => {
            const here = jobs.filter((j) => j.cat === cat), ask = here.filter((j) => j.v == null);
            // A job of the list becomes the client's task on this page; an own one opens the booking form (not while the pro is paused).
            const to = (j: (typeof jobs)[number]) => (j.id ? { href: q({ svc: j.id }), scroll: false, 'aria-current': j.id === svcId } : { href: jobHref(j) });
            return here.length > 0 && <div key={`cat:${cat}`}>
              {cat && <h3 className="own-cat" lang="en">{cat}</h3>}
              {here.filter((j) => j.v != null).map((j) => {
                const inner = <><span lang={j.id ? undefined : 'en'}>{j.name}{showJobs && j.done > 0 && <small className="mu"> · {tr('{n} done', { n: j.done })}</small>}</span><b>{usd(j.v!)}{j.per && <small className="mu">{j.per}</small>}{j.raised && <small className="mu prow-note">{tr('the pro’s smallest job')}</small>}</b></>;
                return j.id || takes ? <Link key={j.key} className="prow" {...to(j)}>{inner}</Link> : <div key={j.key} className="prow">{inner}</div>;
              })}
              {ask.length > 0 && <p className="askjobs">{priced.length > 0 && <b>{tr('Price on request')}: </b>}{ask.map((j, i) => <span key={j.key} lang={j.id ? undefined : 'en'}>{i > 0 && ' · '}
                {j.id || takes ? <Link {...to(j)}>{j.name}</Link> : j.name}{showJobs && j.done > 0 && <small className="mu" lang={lang}> ({tr('{n} done', { n: j.done })})</small>}</span>)}</p>}
            </div>;
          })}
        </div>}

        {hiring && <div className="blk">
          {/* None this week: the next one is shown. Two a day at most, the others are in the booking form. */}
          <h2>{tr('Available times')} {(slots.length > 0 || (takesVisits(pro) && !pro.busyUnknown)) && <small>{tr(week.length ? 'next 7 days' : 'next 14 days')}</small>}</h2>
          {slots.length > 0 ? <><div className="slots">
              {slots.map((t) => { const [d, h] = slotLabel(t, tr); return <Link key={t} className="slot" href={bookHref(t)} style={{ textDecoration: 'none' }}><b>{h}</b>{d}</Link>; })}
            </div>{free.length > slots.length && <Link className="sm tap" href={bookHref()}>{tr('More times')} →</Link>}</>
            : <p className="mu" style={{ marginTop: 0 }}>{pro.isDemo ? tr('This is an example profile: it has no open times.')
              : barred ? tr(isOwner ? minOwn(pro) : 'No open times: {name} cannot be booked right now.', { name: first, sum: usd(pro.minJob!) })
              : !pro.accepting ? <>{tr('{name} is not taking new jobs right now, so there are no free times to book.', { name: first })}{!isOwner && <> <Link href={`/search?${selSvc ? `svc=${selSvc.id}` : `trade=${pro.trade}`}${where}${selSvc ? room : ''}`}>{tr('Find another pro')} →</Link></>}</>
              : pro.busyUnknown ? tr('Open times could not be checked: ask the pro')
              : <>{tr('No open times in the next 14 days. Ask for an estimate: {name} can offer a time in the chat.', { name: first })} <Link href={estHref}>{tr('Ask for estimate')} →</Link></>}</p>}
        </div>}

        {/* Scores by skill from the reviews. The rating, the jobs and the level are said once, in the figures at the top
            (Part 8: one precision, 4.4, and a shorter page); each row opens with a tap. */}
        {stats && rows.length > 0 && <div className="blk">
          <h2>{tr('NovaFides record')} <small>{tr('from client reviews')}</small></h2>
          <SkillPassport rows={rows} closed />
        </div>}

        {/* What neighbors say of this pro (0101): a number and their cities, never a name; it is not a review and does not
            move the pro in the lists. */}
        {(nb.people > 0 || mayRec || votes.length > 0) && <div className="blk nb-rec" id="neighbors" style={{ scrollMarginTop: 90 }}>
          {nb.people > 0 ? <p><b>👍 {nForm(nb.people, lang, FORMS.nbFor).replace('{who}', first)}</b><br />
            <span className="mu sm">{nb.cities.map((c) => (nb.cities.length > 1 ? `${c.city} (${c.people})` : c.city)).join(', ')}{nb.jobs > 0 && ` · ${tr('With a finished job here: {n}', { n: nb.jobs })}`}</span></p>
            : mayRec && <p className="mu">{tr('Did {name} do good work for you? Tell your neighbors.', { name: first })}</p>}
          {mayRec && (iRec !== null ? <div className="chips"><span className="sm">✓ {tr('You recommend {name} to neighbors.', { name: first })}</span>
              {iRec > 0 ? <PressStep act={takeBack} fields={{ pro: pro.id, back: `/pro/${pro.slug}` }} label={tr('Take back')} ask={tr('Take back your recommendation of {name}?', { name: first })} note={tr('Your answers to neighbors about this pro go with it, the words too.')} yes={tr('Yes, take it back')} className="btn ghost sm" />
                : <Press action={takeBack}><input type="hidden" name="pro" value={pro.id} /><input type="hidden" name="back" value={`/pro/${pro.slug}`} /><button className="btn ghost sm">{tr('Take back')}</button></Press>}</div>
            : <Press action={recommendHere}><input type="hidden" name="pro" value={pro.id} /><input type="hidden" name="back" value={`/pro/${pro.slug}`} /><button className="btn ghost sm">👍 {tr('Recommend to neighbors')}</button>
              <span className="mu xs">{tr('Your name is not shown here: only the number of neighbors, your city and how many of them had a finished job here. A pro with few jobs may guess who it was.')}</span></Press>)}
          {votes.length > 0 && <Fold label={tr('Who recommends (only you see this)')} className="ghost" open={Boolean(sp.nb)}><ul className="nb-votes" id="votes">{votes.map((v) => (
            <li key={v.id}><b>{v.name || '—'}</b> <span className="mu xs">{v.city && `${v.city} · `}{dateLabel(v.createdAt, lang)}{!v.counted && ` · ${tr('not counted now')}`}{v.asked && <> · <Link className="tap" href={`/neighbors/${v.asked}`}>{tr('Question')}</Link></>} · <Link className="tap" href={`/report/rec/${v.id}`}>{tr('Remove')}</Link></span>{v.note && <span className="user-text sm" lang={textLang(v.note)}>{v.note}</span>}</li>))}</ul><MoreLink href={moreHref(`/pro/${pro.slug}`, {}, nv, 'nb')} more={moreVotes} n={votes.length} list="votes" /></Fold>}
        </div>}

        <div className="blk" id="reviews" style={{ scrollMarginTop: 90 }}>
          {/* The site's two lines about reputation stand here, by the reviews (Part 8: below the facts, not above them). */}
          <div className="eyerow"><i />{tr('Your pro. Their reputation.')}</div>
          <h2 className="h-ic"><Ic3d name="reviews" size={40} />{tr('Reviews')} <small>{pro.reviewCount}</small></h2>
          <p className="ptag">{tr('Behind every rating is a job.')} {tr('Behind every job is a person.')}</p>
          {/* The average with how many reviews it comes from, on one line, and how many reviews have each number of stars
              (a bar opens only those reviews). Only from three reviews that count, like the stars everywhere else. */}
          {showStars(pro) && <div className="rsum">
            <p className="rsum-t"><b className="num">{pro.rating!.toFixed(1)}</b> {tr('out of 5')} · {tr(pro.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: pro.reviewCount })}{newest && <span className="rsum-new">{tr('newest review {date}', { date: monthLabel(newest, lang) })}</span>}</p>
            <div className="rbars">{[5, 4, 3, 2, 1].map((k) => { const c = starCounts[5 - k] ?? 0; return (
              <Link key={k} className={`rbar${rstars === k ? ' on' : ''}`} href={rq({ rstars: rstars === k ? '' : String(k) })} scroll={false}
                aria-label={tr(c === 1 ? 'Rated {k} of 5: {n} review' : 'Rated {k} of 5: {n} reviews', { k, n: c })} aria-current={rstars === k ? 'true' : undefined}>
                <span className="rbar-k">{k} ★</span><span className="rbar-l"><i style={{ width: `${pro.reviewCount ? Math.round((c / pro.reviewCount) * 100) : 0}%` }} /></span><span className="num rbar-n">{c}</span>
              </Link>); })}</div>
          </div>}
          {!pro.isDemo && <div className="chips"><Link className="btn ghost sm" href={`/pro/${pro.slug}/jobs`}>📒 {tr('Job history')} →</Link><Link className="btn ghost sm" href={`/pro/${pro.slug}/passport`}>🪪 {tr('Pro passport')} →</Link></div>}
          <p className="mu xs" style={{ marginTop: pro.isDemo ? -6 : 10 }}>{tr('No review is removed for being negative. A review counts less only when its author rates in an unusual way (a moderator checks it) or when the problem was resolved with the pro.')} <Link href="/rules#rating">{tr('How the rating works')}</Link></p>
          {pro.reviews.length > 1 && <div className="chips rsort" role="group" aria-label={tr('Sort reviews')}>
            {(['new', 'low', 'high'] as const).map((k) => <Link key={k} className={`chip${rsort === k ? ' on' : ''}`} href={rq({ rsort: k === 'new' ? '' : k })} scroll={false} aria-current={rsort === k ? 'true' : undefined}>{tr(k === 'new' ? 'Newest' : k === 'low' ? 'Lowest rated' : 'Highest rated')}</Link>)}
            {rstars > 0 && <Link className="chip on" href={rq({ rstars: '' })} scroll={false}>{tr(rstars === 1 ? 'Only 1 star' : 'Only {k} stars', { k: rstars })} ✕</Link>}
          </div>}
          <div className="list">
            {firstRv.map((r) => reviewCard(r))}
          </div>
          {pinRv && <div className="rv-pin"><p className="mu xs">{tr('The newest review with 3 stars or fewer')}</p>{reviewCard(pinRv)}</div>}
          {restRv.length > 0 && <details className="rv-more">
            <summary className="btn ghost"><span className="rv-open">{nForm(fullRv.length, lang, FORMS.allReviews)}</span><span className="rv-close">{tr('Show fewer reviews')}</span></summary>
            <div className="list">{restRv.map((r) => reviewCard(r))}</div>
          </details>}
          {rstars > 0 && !fullRv.length && !lessRv.length && <p className="mu">{tr('No reviews with this number of stars.')}</p>}
          {lessRv.length > 0 && <details className="rv-less">
            <summary>{tr('Reviews that count less in the rating ({n})', { n: lessRv.length })}</summary>
            <div className="list" style={{ marginTop: 10 }}>{lessRv.map((r) => reviewCard(r))}</div>
          </details>}
          {/* No reviews yet: why, what is already checked (with dates), and the next step (Part 8). */}
          {!pro.reviews.length && <div className="card rv-empty">
            <b>{tr('No reviews yet')}</b>
            <p className="mu sm">{tr('Reviews in the rating come only from clients who booked here and whose job is finished, so every pro starts with none.')}</p>
            <ul className="sm">
              {pro.unchecked && <li>{tr('New profile: NovaFides has not checked it yet.')}</li>}
              {!pro.isDemo && <li>{pro.license
                ? pro.licenseFrom === 'company' ? tr('Works under the company license CSLB #{n}', { n: pro.license })
                  : pro.checkedAt.license ? tr('CSLB license #{n} checked {date}', { n: pro.license, date: dateLabel(pro.checkedAt.license, lang) }) : tr('CSLB license #{n} checked', { n: pro.license })
                : tr(pro.licenseState === 'pending' ? 'License not checked yet · jobs under $1,000' : pro.licenseState === 'expired' ? 'License expired · jobs under $1,000' : 'No contractor license · jobs under $1,000')}</li>}
              <li>{pro.verified.id ? (pro.checkedAt.id ? tr('ID checked {date}', { date: dateLabel(pro.checkedAt.id, lang) }) : tr('ID checked')) : tr('ID not checked yet')}</li>
              {ins && <li>{tr(ins.chip)}{pro.checkedAt.insured ? ` · ${dateLabel(pro.checkedAt.insured, lang)}` : ''}</li>}
            </ul>
            {(outside ?? []).length > 0 && <a className="sm" href="#outside">{tr('Reviews of jobs outside NovaFides')} ↓</a>}
            {takes && <div className="chips"><Link className="btn sm" href={bookHref()}>{tr('Request a time')}</Link><Link className="btn ghost sm" href={estHref}>{tr('Ask for estimate')}</Link></div>}
          </div>}
          {/* Progress to detailed scores is the owner's business (audit p9): clients see the reviews and jobs that exist now. */}
          {!stats && isOwner && <p className="mu xs" style={{ marginTop: 14 }}>{tr('Only you see this: on this page your level and skill marks appear after {jobs} jobs and {reviews} reviews on NovaFides. Your passport shows skill marks from {few} reviews.', { jobs: STATS_MIN_JOBS, reviews: STATS_MIN_REVIEWS, few: STARS_MIN })}</p>}
        </div>
        {/* Reviews on other sites come after our own record and reviews (Part 8): links only, never their stars. */}
        {sites.length > 0 ? (
          <div className="blk">
            <div className="card ext-box pf-sites">
              <b>{tr('Reviews on other sites')}</b>
              <div className="pf-links">
                {sites.map(({ key, name, url }) => (
                  <a key={key} href={url} target="_blank" rel="ugc nofollow noopener noreferrer">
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
          </div>
        ) : isOwner && (
          <Link className="pf-add" href="/account/work">{tr('Add your Yelp, Google or Thumbtack links so clients can read your reviews')}</Link>
        )}
        {(outside ?? []).length > 0 && <div className="blk" id="outside" style={{ scrollMarginTop: 90 }}>
          <h2>{tr('Work outside NovaFides')} <small>{(outside ?? []).length}</small></h2>
          <p className="mu xs" style={{ marginTop: -6 }}>{tr('Written by people who got a personal link from {name}. These jobs were not booked here and NovaFides did not check them, so they stand apart and do not count in the rating.', { name: first })}</p>
          <div className="list">{(outside ?? []).map((o: any) => (
            <div key={o.id} className="card rv"><div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{shownName(o.author_name, tr)}</b><Stars n={o.rating} label={tr('{n} of 5 stars', { n: o.rating })} /></div>
              <div className="mu xs">{o.job}{o.job_year ? ` · ${o.job_year}` : ''}</div>{o.body && <div lang={textLang(o.body)}>{o.body}</div>}</div>))}</div>
        </div>}
        {alsoPros.length > 0 && <div className="blk"><PeerPicks pros={alsoPros} counts={alsoMap} title={tr('Clients who chose {name} also choose', { name: first })} note={tr('Counted from finished jobs, saves and high ratings. Shown only when at least 3 clients agree.')} /></div>}
      </div></div>
      {sticky && <StickyBar>
        {/* The license state stays whole at the end of the line (California asks the ad to say it): on a phone held sideways the label under the name is below this bar. */}
        <span className="mu xs s3-line"><span className="s3-who">{pro.name}{selSvc ? ` · ${svcName(selSvc, lang)}` : ''}{selSvc && selPrice == null ? ` · ${tr('Price on request')}` : ''}</span>{selSvc ? selPrice != null && <span className="s3-keep">{'\u00a0· '}<b className="num">{usd(selPrice)}</b>{selPer}</span> : <span className="s3-more">{'\u00a0· '}{showStars(pro) ? `★ ${pro.rating!.toFixed(1)}` : pro.reviewCount > 0 ? tr(pro.reviewCount > 1 ? '{n} reviews' : '{n} review', { n: pro.reviewCount }) : tr('New to NovaFides')}</span>}{!pro.isDemo && pro.license && <span className="s3-lic s3-desk">{'\u00a0· '}CSLB #{pro.license}{pro.licenseFrom === 'company' ? ` · ${tr('company license')}` : ''}</span>}{!pro.isDemo && !pro.license && <span className={`s3-lic ${pro.licenseState === 'pending' ? 'wait' : 'none'}`}>{'\u00a0· '}{tr(pro.licenseState === 'pending' ? 'License not checked yet' : pro.licenseState === 'expired' ? 'License expired' : 'No contractor license')}</span>}</span>
        <div className="s3-btns">
          {threadHref ? <Link className="btn ghost" href={threadHref}>{tr('Message')}</Link> : needsRequest ? clientAction
            : !pro.isDemo && !noMates && <Press action={openChat} nav className="s3-chat"><input type="hidden" name="pro" value={pro.slug} /><ConfirmButton data-again="message" ask={pausedAsk} className={pro.accepting ? 'btn ghost' : 'btn'}>{tr('Message')}</ConfirmButton></Press>}
          {takes && <Link className="btn" href={bookHref()}>{tr('Request a time')}</Link>}
        </div>
      </StickyBar>}
    </div>
  );
}
