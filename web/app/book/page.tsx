import StepHint from '@/components/guide/StepHint';
/* eslint-disable @next/next/no-img-element */
import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import Ic3d from '@/components/Ic3d';
import { notFound, redirect } from 'next/navigation';
import { randomUUID } from 'crypto';
import Figure from '@/components/Figure';
import GuidePhotos from '@/components/guide/GuidePhotos';
import GuideDraft from '@/components/guide/GuideDraft';
import { guideKey } from '@/lib/guide-context';
import { atLeast, mayTake, ownOffered, priceFor, proPrice } from '@/components/ProCard';
import { minBars, minWhy } from '@/lib/pro-price';
import { CITIES } from '@/lib/areas';
import { canTakeJob, licenseNeeded, marketMid, photoNeedsLicense, priceUnit, SERVICES, serviceById, usd, type Service } from '@/lib/catalog';
import { JOB_DANGER } from '@/lib/job-danger';
import DangerNote from '@/components/DangerNote';
import GasAlert from '@/components/GasAlert';
import AddressInput from '@/components/AddressInput';
import AskText from '@/components/AskText';
import BlockPerson from '@/components/BlockPerson';
import DangerWatch from '@/components/DangerWatch';
import TopDanger from '@/components/TopDanger';
import SlotPicker from '@/components/SlotPicker';
import SvcQuestions from '@/components/SvcQuestions';
import { getMe } from '@/lib/auth';
import { dayViews, getCompany, getPro, listPros } from '@/lib/data';
import { callName } from '@/lib/display-name';
import { inlineSlot, pacificParts, prefLabel, slotLabel } from '@/lib/time';
import BookForm, { OTHER } from './BookForm';
import CarryDraft, { CarrySaid } from '@/components/CarryDraft';
import { getLang } from '@/lib/i18n';
import { makeT, svcName } from '@/lib/i18n-core';
import { officeBookable } from '@/lib/office';
import { openChat } from '@/app/messages/actions';
import Press from '@/components/Press';
import Icon from '@/components/Icon';
import { ourFile, ownPhotoUrl } from '@/lib/photos';
import { read } from '@/lib/read';
import { postById } from '@/lib/social';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { getLoc, placeForLink } from '@/lib/loc';
import { bookKey, picsKey } from '@/lib/drafts';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { ownPriceWords } from '@/lib/order-price';
import { orderPhrase } from '@/lib/orders';
import { ownWords } from '@/lib/request-frame';
import { showStars } from '@/lib/levels';

type SP = Promise<Record<string, string | undefined>>;

// The tab and the history say whom the request is for ("Book Max Solo"), in the page's language.
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const tr = makeT(await getLang());
  const pro = sp.pro ? await getPro(sp.pro) : null;
  const company = !pro && sp.company ? await getCompany(sp.company) : null;
  const name = pro?.name ?? company?.name;
  if (!name) return { title: tr('Booking') };
  return { title: sp.estimate && pro ? tr('Ask {name} for an estimate', { name }) : pro ? tr('Book {name}', { name }) : tr('{name}: the office assigns a technician', { name }) };
}

export default async function Book({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const lang = await getLang(); const tr = makeT(lang);
  // Opening the form without a recipient starts with choosing one.
  if (!sp.pro && !sp.company) {
    const svc = serviceById(sp.svc ?? ''), loc = placeForLink(sp.loc);
    const q = new URLSearchParams({ ...(svc ? { svc: svc.id } : {}), ...(loc ? { loc } : {}) });
    const key = sp.h && guideKey(svc?.id, sp.h);
    if (key) q.set('h', key);
    redirect(q.size ? `/search?${q}` : '/search');
  }
  const pro = sp.pro ? await getPro(sp.pro) : null;
  const company = !pro && sp.company ? await getCompany(sp.company) : null;
  if (!pro && !company) notFound();
  const estimate = Boolean(sp.estimate) && Boolean(pro);
  const mode = estimate ? 'estimate' : pro ? 'book' : 'company';
  const trade = (pro ?? company)!.trade;
  // "I have the same problem": the work example the client started from.
  const [refKind, refId] = (sp.ref ?? '').split(':');
  const refPost = refKind === 'post' && refId ? await postById(refId) : null;
  const refRow = refKind === 'photo' && refId && isLive() ? read(await (await supabaseServer()).from('pro_photos').select('id, url, kind, service_id, title, price, permit, pro_id').eq('id', refId).maybeSingle()) : null;
  // Only a photo of this same pro counts, and not one of a job the pro turned off (the database drops it too): the page
  // then says the job is off and the request carries no photo.
  const refMine = refRow && pro && refRow.pro_id === pro.id ? refRow : null;
  const refPhoto = refMine?.service_id && pro?.servicesOff?.includes(refMine.service_id) ? null : refMine; const refPic = refPost?.photos[0] ?? ourFile(refPhoto?.url);
  // The job is picked for the client: from the link, or from the job type the pro set on the photo.
  const tradeSvcs = SERVICES.filter((s) => s.trade === trade);
  // One of the pro's own jobs (/book?own=): by its number in the list as the page showed it, or by its name ("Book again").
  const ownJobs = pro ? ownOffered(pro) : []; const ownKey = (c: { name: string }) => `own:${c.name}`; // by its name: the numbers change each time the pro saves the list
  const ownAsked = sp.own ?? (sp.svc?.startsWith('own:') ? sp.svc.slice(4) : undefined);
  const own = ownAsked ? ownJobs.find((c) => String(c.id) === ownAsked) ?? ownJobs.find((c) => c.name.trim().toLowerCase() === ownAsked.trim().toLowerCase()) : undefined;
  const svcId = ownAsked ? undefined : sp.svc ?? refMine?.service_id ?? undefined;
  const asked = svcId ? serviceById(svcId) : undefined;
  const houseKey = asked && sp.h && !sp.from && !sp.after && !sp.ref ? guideKey(asked.id, sp.h) : undefined;
  const room: Record<string, string> = houseKey ? { h: houseKey } : {};
  // A job the pro turned off in their list is not offered from an old link or an old photo of it (the database refuses it too).
  const offNow = Boolean(pro && asked && pro.servicesOff?.includes(asked.id));
  const wanted = offNow ? undefined : asked;
  // California: without a CSLB license a pro takes only jobs under $1,000 with no permit (the same rule as search).
  const licensed = !pro || (pro.trade !== 'handyman' && Boolean(pro.license));
  const refSvc = refPhoto?.service_id ? serviceById(refPhoto.service_id) : undefined;
  const photoLic = Boolean(refPhoto && !licensed && photoNeedsLicense(refPhoto, refSvc));
  const wantedPrice = wanted && pro ? (refPhoto?.service_id === wanted.id && refPhoto.price != null ? refPhoto.price : priceFor(pro, wanted.id)) : null;
  // The pro's smallest job counts too: a $250 job with a $1,200 minimum is a $1,200 job.
  const wantedLic = Boolean(wanted && pro && !licensed && licenseNeeded(wanted, Math.max(wantedPrice ?? marketMid(wanted), pro.minJob ?? 0)));
  // A smallest job of $1,000 or more: every job with this pro needs a license (such a minimum cannot be saved without
  // one, but a license can lapse later).
  const minLic = Boolean(pro && !pro.isDemo && minBars(pro));
  const blocked = photoLic || wantedLic || minLic;
  const svc = blocked ? undefined : wanted;
  const lookFor = wanted ?? refSvc, risk = JOB_DANGER[svc?.id ?? '']; // (an emergency by the job itself: what to do first stands on top)
  // The reason said to the client. "This job costs $1,000 or more" only by the pro's own price (on the photo or in the
  // list); when the pro set none it is "this kind of job usually costs", so the usual price never reads as this pro's.
  const ownWanted = wanted && pro ? (refPhoto?.service_id === wanted.id && refPhoto.price != null ? refPhoto.price : proPrice(pro, wanted.id)) : null;
  const blockWhy = !blocked ? null : minLic ? 'min' : refPhoto?.permit || lookFor?.permit ? 'permit' : Number(photoLic ? refPhoto?.price : ownWanted) > 0 ? 'price' : 'usual';
  // The list offers only jobs they may take: one that needs a license stays out when there is none, also a job the pro has in
  // their own list (the database refuses such a request). A company without a license offers what its people may take, as on
  // its own page: the office could give the rest to nobody.
  const crew = company && !company.license ? await listPros({ companySlug: company.slug }) : [];
  const proSvcs = pro ? pro.services.filter((s) => mayTake(pro, s.id)).map((s) => serviceById(s.id)!)
    : tradeSvcs.filter((s) => company!.license || (crew.length ? crew.some((p) => mayTake(p, s.id)) : canTakeJob(company!, s)));
  // A job from the pro's own photo is offered even if it is missing from the pro's price list.
  // The job from the photo is shown the way the pro named and priced it, first in the list and already chosen.
  const photoJob = refPhoto && svc && refPhoto.service_id === svc.id && (refPhoto.title || refPhoto.price != null) ? { id: svc.id, title: refPhoto.title || svcName(svc, lang), price: refPhoto.price as number | null } : null;
  const svcOptions = svc && (photoJob || !proSvcs.some((s) => s.id === svc.id)) ? [svc, ...proSvcs.filter((s) => s.id !== svc.id)] : proSvcs;
  const days = pro ? dayViews(pro, tr) : [];
  const slots = days.flatMap((d) => d.slots.map((x) => x.iso));
  if (await otherRole('client')) return <RolePrompt kind="client" back="/book" />;
  const meNow = isLive() ? await getMe() : null;
  const guest = isLive() && !meNow;
  // "Book again": the address of that job comes back, read only from the client's own job (an admin's session reads
  // every address, so the client is checked here too). A draft typed in this tab still wins (the field is marked).
  const follows = mode !== 'estimate' && sp.from && /^[0-9a-f-]{36}$/i.test(sp.from) ? sp.from : ''; // (also before the sign-in: the draft has its name from it)
  const fromId = meNow && follows ? follows : null;
  // "Pick another time" of a request that came to nothing: what the client wrote in it comes back too (their words, the quick
  // answers, the photos), for the same job. A finished job is another story each time: only its address.
  let againAddr = '', againPhone = '', before = { words: '', qa: '', photos: [] as string[] };
  if (meNow && fromId) {
    const sb = await supabaseServer();
    const [at, b] = await Promise.all([sb.from('booking_address').select('address, phone, booking:bookings!inner(client_id)').eq('booking_id', fromId).eq('booking.client_id', meNow.id).maybeSingle(),
      sb.from('bookings').select('address, status, notes, photos').eq('id', fromId).eq('client_id', meNow.id).maybeSingle()]).then(([a, c]) => [read(a) as { address?: string; phone?: string | null } | null, read(c)] as const);
    // (a job from before the addresses were kept apart, 0074, still has its address on the job itself)
    againAddr = at?.address ?? b?.address ?? ''; againPhone = String(at?.phone ?? '').trim();
    if (b?.status === 'cancelled') before = { ...ownWords(b.notes ?? ''), photos: ((b.photos ?? []) as string[]).filter((u) => ownPhotoUrl(u, meNow.id)).slice(0, 6) };
  }
  // The phone the client gave with that request, else with their last visit, comes back the same way (only from their own orders), else the
  // one of their account: that one the pro reads after the yes also when this field is left empty.
  const [lastPhone, accPhone] = meNow && mode !== 'estimate' ? await (async (sb) => {
    const [{ data: v }, { data: p }] = await Promise.all([
      sb.from('booking_address').select('phone, booking:bookings!inner(client_id)').eq('booking.client_id', meNow.id).not('phone', 'is', null).neq('phone', '').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
      sb.from('profiles').select('phone').eq('id', meNow.id).maybeSingle(),
    ]);
    const own = String((p as { phone?: string | null } | null)?.phone ?? '').trim();
    return [againPhone || String((v as { phone?: string } | null)?.phone ?? '') || own, own];
  })(await supabaseServer()) : ['', ''];
  // Sign-in asks only for the email: a signed-in client without a name gives it with the first request.
  const askName = Boolean(meNow && !meNow.pro && !meNow.name.trim());
  const accent = pro?.accent ?? company!.accent;
  const name = pro?.name ?? company!.name;
  const first = pro ? callName(name) : name; // "Tom", but a business name whole ("Bay Test Plumbing", never "Bay"), and a company always
  // The price of a job here is only the pro's own (the owner's rule, 24 Dec 2026): the one on their photo of this job or in
  // their list, as the request will carry it ($150 with a $500 smallest job is $500). None set: the job is just its name
  // and the summary says the price comes in the quote. A company: never a number, nobody of its team has named one yet.
  // The price of the job on the pro's photo is the whole job's. A price per hour or per piece says so (`per`).
  const onPhoto = (id: string) => photoJob?.id === id && photoJob.price != null;
  const ownOf = (id: string) => (id.startsWith('own:') ? ownJobs.find((c) => ownKey(c) === id) : undefined);
  const price = (id: string) => (!pro ? null : ownOf(id) ? atLeast(pro, ownOf(id)!.price, null) : onPhoto(id) ? atLeast(pro, photoJob!.price, null) : atLeast(pro, proPrice(pro, id), id));
  const unit = (id: string) => (onPhoto(id) ? '' : priceUnit(serviceById(id)) ?? ''), per = (id: string) => (unit(id) ? ` ${tr(unit(id))}` : '');
  const priced = svcOptions.filter((s) => price(s.id) != null).map((s) => s.id);
  // Under the client's words: "it needs a contractor license, so {name} can't take it" (components/LicenseNote), by the
  // prices the pro set, also for the jobs left out of the list (it is their $1,200 that asks for a license). Not when the
  // page has already said above that a job cannot be booked with this pro.
  const notePro = pro && !licensed && !blocked ? { name: first, trade: pro.trade, license: pro.license, minJob: pro.minJob, prices: Object.fromEntries([...new Set([...pro.services.map((s) => s.id), ...priced])].flatMap((id) => (price(id) != null ? [[id, price(id)!]] : []))) } : null;
  const optName = (s: Service) => photoJob?.id === s.id ? `📷 ${photoJob.title}` : svcName(s, lang);
  // The jobs to choose from: the site's list and the pro's own ones, each with the pro's price when they set one.
  const options = [...svcOptions.map((s) => ({ id: s.id, name: optName(s) })), ...ownJobs.map((c) => ({ id: ownKey(c), name: c.name }))].map((o) => ({ ...o, price: price(o.id), per: per(o.id) }));
  const chosen = own ? ownKey(own) : svc?.id;
  const demo = pro?.isDemo || company?.isDemo;
  // No visit can be asked for now: the pro is paused, or there is no job they may take (`minLic`). An estimate can.
  const paused = Boolean(pro && !pro.isDemo && !pro.accepting && !estimate), noVisit = paused || (minLic && !estimate);
  // What would be refused after the whole form is said before it: a pro this client blocked, the client's own page or
  // company, a company nobody of which can come now (the rule of its page: lib/office.ts). Then there is no form.
  const db = isLive() ? await supabaseServer() : null;
  const iBlocked = Boolean(db && meNow && pro && read(await db.from('user_blocks').select('blocked_id').eq('user_id', meNow.id).eq('blocked_id', pro.id).maybeSingle()));
  const mine = Boolean(meNow && (pro ? meNow.id === pro.id || meNow.companies.some((c) => c.id === pro.company?.id) : meNow.companies.some((c) => c.id === company!.id)));
  const nobody = Boolean(db && company && !(await officeBookable(db, company.id)));
  const noForm = noVisit || iBlocked || mine || nobody;
  const here = `/book?${new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === 'string'))}`;
  // What the client has with this pro or company already stands above the form: the answer to a send can get lost, and the tab with
  // it, and nobody should ask for a second visit without knowing of the first one.
  const already = db && meNow && !mine && !estimate ? ((read(await db.from('bookings').select(`id, status, quote_id, client_confirmed_at, starts_at, hours, job_hours, day_pref, created_at, ${JOB_NAME_COLS}`).eq('client_id', meNow.id)
    .eq(pro ? 'pro_id' : 'company_id', pro ? pro.id : company!.id).in('status', ['assigning', 'needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress']).order('created_at', { ascending: false }).limit(3)) ?? []) as any[]) : [];

  // The city or ZIP typed in the search comes along (in the link of the pro's card, else as remembered); a town outside the
  // short list is added to it.
  const loc = await getLoc(sp.loc ?? null);
  // Keep only a resolved city or ZIP and catalog job, never an address or another client's order.
  const area = loc.city ? loc.zip ?? loc.city : '';
  const place: Record<string, string> = area ? { loc: area } : {};
  const profile = new URLSearchParams({ ...(asked ? { svc: asked.id } : {}), ...room, ...place });
  const findAnother = (id?: string) => `/search?${new URLSearchParams({ ...(id ? { svc: id } : { trade }), ...(id === asked?.id ? room : {}), ...place })}`;
  const cityNames = [...(loc.city && !CITIES.some((c) => c.name === loc.city) ? [loc.city] : []), ...CITIES.map((c) => c.name)];
  // The steps below have keys although they are not a list: on a long page (a company with all jobs of its trade) they reach
  // the browser in pieces, and React then takes them for a list without keys and warns.
  const cityStep = (n: number) => (
    <div key="city" className="card step">
      <h2><i>{n}</i>{tr('Where')}</h2>
      <div className="chips">
        <select className="inp" name="city" defaultValue={loc.city ?? ''} data-base={loc.city ?? ''} style={{ width: 'auto' }} aria-label={tr('City')}><option value="">{tr('City')}…</option>{cityNames.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        <input className="inp" name="zip" inputMode="numeric" maxLength={5} placeholder="ZIP" aria-label="ZIP" style={{ width: 110 }} defaultValue={loc.zip ?? ''} data-base={loc.zip ?? ''} />
        <span className="mu xs" style={{ flexBasis: '100%' }}>{tr('City or ZIP is enough for an estimate. The full address is needed only when you pick a visit time.')}</span>
      </div>
    </div>);
  // A company is asked for a day, not an hour; nothing is ticked for the client, except the day the list just offered (`day`).
  // Late in the evening "Today" is over.
  const askDays = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'This week']].filter(([v]) => v !== 'today' || pacificParts(new Date()).h < 20);
  const whenStep = mode === 'estimate' ? null : (
    <div key="when" className="card step">
      <h2><i>2</i>{tr('When')} <Ic3d name="calendar" size={30} className="h3-ic" /></h2>
      {pro ? <SlotPicker days={days} picked={sp.t} /> : (
        <div className="tbtn">
          {askDays.map(([v, l]) => <label key={v}><input type="radio" name="day" value={v} data-base={sp.day ?? ''} defaultChecked={v === sp.day} />{tr(l)}</label>)}
        </div>)}
      {pro && <Link className="xs tap" href={`/book?${new URLSearchParams({ pro: pro.slug, estimate: '1', ...room, ...(own ? { own: String(own.id) } : svc ? { svc: svc.id } : {}), ...(sp.ref ? { ref: sp.ref } : {}), ...place, ...(follows ? { after: follows } : {}) })}`}>{tr('Need to discuss first? Ask for an estimate instead')} →</Link>}
    </div>);
  const whereStep = mode === 'estimate' ? cityStep(2) : (
    <div key="where" className="card step">
      <h2><i>3</i>{tr('Address')}</h2>
      <AddressInput required placeholder={tr('Street, city')} initial={againAddr || undefined} filled={againAddr ? tr('The address of your last visit is filled in. Change it if the job is somewhere else.') : undefined} />
      <span className="mu xs">{tr(pro ? 'Pick it from the list as you type. Until the pro confirms the visit, they see only the city and ZIP.' : 'Pick it from the list as you type. Until the office confirms the visit, it sees only the city and ZIP.')}</span>
    </div>);

  return (
    <section className="sec pad" style={{ ['--acc' as string]: accent }}><div className="in" style={{ maxWidth: 720 }}>
      <div className="eyebrow">{estimate ? tr('Estimate request') : pro ? tr('Booking') : tr('Request a visit')}</div>
      <h1 className="pt">{estimate ? tr('Ask {name} for an estimate', { name }) : pro ? tr('Book {name}', { name }) : tr('{name}: the office assigns a technician', { name })}</h1>
      {risk && <TopDanger key={here} kind={risk}>{risk === 'gas' ? <GasAlert t={tr} more="book" /> : <DangerNote t={tr} kind={risk} />}</TopDanger>}
      {/* The title above names the pro: here only the face, whom they work for and the way back to the page. */}
      {pro && <div className="card book-who">
        <span className="bw-fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
        <span className="sm">{pro.company?.name ?? (pro.inCompany ? tr('Technician at a company') : pro.businessName ?? tr('Independent pro'))}{showStars(pro) ? <span className="nobr"> · ★ {pro.rating!.toFixed(1)}</span> : ''}</span>
        <Link href={`/pro/${pro.slug}${profile.size ? `?${profile}` : ''}`} className="btn ghost sm">{tr('Profile')}</Link>
      </div>}
      {/* California: before a client books a pro without a checked license, say plainly what that pro may take. */}
      {pro && !pro.license && !blocked && !pro.isDemo && <div className="note lic-note" role="note" style={{ marginBottom: 16 }}>{pro.unchecked ? `${tr('New on NovaFides, not checked yet.')} ` : ''}{tr(pro.licenseState === 'pending'
        ? '{name} sent a CSLB license number that NovaFides has not checked yet. Until then: only jobs under $1,000 total (labor and materials), with no permit, done by {name} alone.'
        : '{name} has no contractor license: only jobs under $1,000 total (labor and materials), with no permit, done by {name} alone.', { name: first })}</div>}
      {(refPost || refPhoto) && <div className="card refwork" style={{ marginBottom: 16 }}>
        {refPic && <img src={refPic} alt="" />}
        <span><span className="mu xs">{tr('Like this job of {name}', { name: first })}</span><br />{refPost?.body ? <span className="sm">{refPost.body.slice(0, 160)}</span> : refPhoto?.title ? <b>{refPhoto.title}</b> : svc && <b>{svcName(svc, lang)}</b>}
          {refPhoto?.price != null && <><br /><b className="num refprice">{usd(refPhoto.price)}</b> <span className="mu xs">{tr('job price')}</span></>}</span>
      </div>}
      {blocked && !(minLic && noVisit) && <div className="note lic-block" role="note" style={{ marginBottom: 16 }}>⚠ {tr(blockWhy === 'min' ? minWhy(pro!) : blockWhy === 'permit' ? 'This job needs a city permit, and with a permit California requires a CSLB contractor license. {name} has no license, so it cannot be booked with them. You can still ask them for a smaller job.' : blockWhy === 'usual' ? 'This kind of job usually costs $1,000 or more (labor and materials), and in California that needs a CSLB contractor license. {name} has no license, so it cannot be booked with them. You can still ask them for a smaller job.' : 'This job costs $1,000 or more (labor and materials), and in California that needs a CSLB contractor license. {name} has no license, so it cannot be booked with them. You can still ask them for a smaller job.', { name: first, sum: usd(pro?.minJob ?? 0) })}
        {lookFor ? <> <Link href={findAnother(lookFor.id)}>{tr(blockWhy === 'permit' ? 'Find a licensed pro for this job' : 'Find another pro for this job')} →</Link></> : pro && <> <Link href={findAnother()}>{tr('Find another pro for this job')} →</Link></>}</div>}
      {/* No visit with this pro now (bots: "no free day to pick"): say why instead of an empty calendar, and offer the ways that still work. */}
      {noVisit && <div className="card formcard paused-book" role="status" style={{ marginBottom: 16 }}>
        <b>{minLic ? `⚠ ${tr(minWhy(pro!), { name: first, sum: usd(pro!.minJob!) })}` : `⏸ ${tr('{name} is not taking new jobs right now, so there are no free times to book.', { name: first })}`}</b>
        <div className="chips">
          <Link className="btn sm wrapbtn" href={findAnother(lookFor?.id)}>{tr('Find another pro for this job')} →</Link>
          <Link className="btn ghost sm wrapbtn" href={`/book?${new URLSearchParams({ pro: pro!.slug, estimate: '1', ...room, ...(own ? { own: String(own.id) } : lookFor ? { svc: lookFor.id } : {}), ...place, ...(sp.ref ? { ref: sp.ref } : {}), ...(follows ? { after: follows } : {}) })}`}>{tr(paused ? 'Ask for an estimate: they answer when they are back' : 'Ask for estimate')}</Link>
        </div>
        <CarrySaid from={bookKey({ pro: pro!.slug }, false, follows)} to={bookKey({ pro: pro!.slug }, true)} />
      </div>}
      {offNow && asked && <div className="note" role="note" style={{ marginBottom: 16 }}>{tr('{name} does not offer “{job}” right now. Choose another job below, or find another pro for it.', { name: first, job: svcName(asked, lang) })} <Link href={findAnother(asked.id)}>{tr('Find another pro for this job')} →</Link></div>}
      {ownAsked && !own && <div className="note" role="note" style={{ marginBottom: 16 }}>{tr('That job is not in the list of {name} any more. Choose another one below, or describe yours.', { name: first })}</div>}
      {mine && <div className="note" role="note" style={{ marginBottom: 16 }}>{tr(pro ? 'This is how clients book you or your company. You cannot send a request to yourself.' : 'This is how clients ask your company for a visit. You cannot send a request to yourself.')}</div>}
      {iBlocked && !mine && <BlockPerson id={pro!.id} name={name} blocked back={here} tr={tr} />}
      {nobody && !mine && <div className="card formcard" role="status" style={{ marginBottom: 16 }}>
        <b>⏸ {tr('Nobody of {name} can come right now, so there is no visit to ask for.', { name })}</b>
        <div className="chips">
          <Press action={openChat} nav><input type="hidden" name="company" value={company!.slug} /><button className="btn sm" data-again="office"><Icon name="chat" /> {tr('Chat with the office')}</button></Press>
          <Link className="btn ghost sm wrapbtn" href={findAnother(svc?.id)}>{tr('Find another pro for this job')} →</Link>
        </div>
      </div>}
      {demo && <div className="note" style={{ marginBottom: 16 }}>🧪 {tr('This is an example profile: the form shows how it works, but sending is turned off. With a real pro, your request goes to them.')}</div>}

      {already.length > 0 && <div className="note" role="note" style={{ marginBottom: 16 }}>📌 {tr('You already have an open order with {name}:', { name: first })}
        <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{already.map((b) => <li key={b.id}><Link href={`/orders/${b.id}`}>{jobName(b, lang, tr('Estimate visit'))}</Link>{b.starts_at ? ` · ${inlineSlot(b.starts_at, tr, lang)}` : b.status === 'assigning' && b.day_pref ? ` · ${prefLabel(b.day_pref, b.created_at, tr)}` : ''} · <span className="mu">{tr(orderPhrase(b, 'client').text)}</span></li>)}</ul></div>}
      {!noForm && !demo && !risk && !blocked && !offNow && !already.length &&
        <StepHint lang={lang} step={estimate ? 'estimate' : !pro ? 'office' : slots.length ? 'visit' : 'noTimes'} />}
      {!noForm && estimate && <CarryDraft key={`carry ${here}`} from={bookKey({ pro: pro!.slug }, false, /^[0-9a-f-]{36}$/i.test(sp.after ?? '') ? sp.after : '')} to={bookKey({ pro: pro!.slug }, true, follows)} link={chosen ?? ''} jobs={options.map((o) => o.id)} />}
      {/* (`key`: another address is another form. The browser's Back from "an estimate instead" showed the time and the address of before in the summary, over empty fields.) */}
      {!noForm && <BookForm key={here} off={Boolean(demo)} cta={estimate ? tr('Send to {name}', { name: first }) : pro ? tr('Send booking request') : tr('Request a visit')}
        hidden={{ ...(pro ? { pro: pro.slug } : { company: company!.slug }), ...(estimate ? { estimate: '1' } : pro ? { office: pro.company?.id ?? '' } : {}), ...(follows ? { from: follows } : {}), ...(sp.ref && !blocked && (refPost || refPhoto) ? { ref: sp.ref } : {}), ...(meNow ? { as: meNow.id } : {}), key: randomUUID() }}
        summary={{ mode, to: name, office: pro?.company?.name, own: tr(ownPriceWords('client', Boolean(pro?.company))), svc: chosen, t: sp.t, trip: !pro ? tr('Not named here: ask the office before the visit') : pro.tripFee == null ? tr('Not set: ask before the visit') : pro.tripFee > 0 ? tr('{fee}, credited if you hire', { fee: usd(pro.tripFee) }) : tr('No visit fee.'),
          costs: pro && !estimate ? { fee: pro.tripFee ?? null, least: pro.minJob ?? null } : undefined,
          urgent: pro?.urgent && pro.urgentFee ? { fee: `+${usd(pro.urgentFee)}`, sum: pro.urgentFee, slots: days[0]?.slots.map((x) => x.iso) ?? [] } : undefined,
          services: Object.fromEntries(options.map((o) => [o.id, { name: o.name, price: o.price, per: o.per, unit: unit(o.id) }])),
          slots: Object.fromEntries(slots.map((x) => [x, slotLabel(x, tr).join(' · ')])), ...(pro ? {} : { days: Object.fromEntries(askDays.map(([v]) => [v, prefLabel(v, new Date().toISOString(), tr)])) }) }}
        guest={guest} askName={askName} lastPhone={lastPhone} lastAddress={againAddr} lastWords={before.words} keepsPhone={Boolean(accPhone)} live={isLive()} ctaOther={tr('Send to {name}', { name: first })}
        when={whenStep} where={whereStep} whereOther={cityStep(2)}>
        <div key="what" className="card step">
          <h2><i>1</i>{tr('What needs doing')}</h2>
          {/* no job to choose from (the pro ticked none yet): only the box for the client's own words */}
          {options.length > 0 && <select className="inp" name="svc" defaultValue={chosen ?? ''} data-link={chosen ?? ''} aria-label={tr('What needs doing')}>
            <option value="">{estimate ? tr('Not sure / not in the list') : tr('Choose a service')}</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.price != null ? ` · ${usd(o.price)}${o.per}` : ''}</option>)}
            {mode === 'book' && <option value={OTHER}>✍ {tr('My job is not in the list: I will describe it')}</option>}
          </select>}
          {pro?.minJob ? <span className="mu xs">{tr('Takes jobs from {sum}', { sum: usd(pro.minJob) })}</span> : null}
          {/* "The price above is for one": not said of a number that is only the pro's smallest job. */}
          <SvcQuestions initial={svc?.id} given={before.qa} priced={priced.filter((id) => price(id) !== pro?.minJob && !onPhoto(id))} />
          {houseKey && svc && <GuideDraft svc={svc.id} houseKey={houseKey} field="notes" limit={2000} />}
          <AskText pro={notePro} className="inp" name="notes" maxLength={2000} aria-label={tr('Describe the problem')} placeholder={tr('What happened, where in the house, since when. E.g. “Water drips under the kitchen sink when the dishwasher runs.”')} style={{ minHeight: 80 }} {...(before.words ? { defaultValue: before.words, 'data-prefill': '1' } : {})} />
          {(before.words || before.photos.length > 0) && <span className="mu xs">{tr('What you wrote in that request is filled in. Change what is different now.')}</span>}
          {/* "I smell gas" typed here: what to do first comes up at once, before a visit is asked for. */}
          <DangerWatch names="notes" shown={risk} />
          <GuidePhotos name="photo_url" prefix="request" max={6} label={tr('Add photos of the problem')} lazy={guest} given={before.photos} tabKey={picsKey(bookKey({ pro: pro?.slug, company: company?.slug }, estimate, follows))} />
          <span className="mu xs">{tr('Best: the whole place, the problem up close, and the label with the brand. No faces or house numbers, please.')}</span>
        </div>

      </BookForm>}
    </div></section>
  );
}
