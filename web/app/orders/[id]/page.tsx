/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import Disclaimer from '@/components/Disclaimer';
import { notFound, redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import CancelOrder from '@/components/CancelOrder';
import DropKept from '@/components/DropKept';
import QuoteCard from '@/components/QuoteCard';
import NextSteps from '@/components/NextSteps';
import QuickReview, { SkillSelects, StarRadios } from '@/components/QuickReview';
import RateClientForm from '@/components/RateClientForm';
import JobWork from '@/components/JobWork';
import StepButton, { LateButton } from '@/components/StepButton';
import Stars from '@/components/Stars';
import Figure from '@/components/Figure';
import LicenseTag from '@/components/LicenseTag';
import PrintButton from '@/components/PrintButton';
import SaveButton from '@/components/SaveButton';
import { ratedSkills, reviewIsPublic, reviewStars, SKILL_NAMES, starText } from '@/lib/reviews';
import { askOtherTech, cantMakeIt, closeOfficeRequest, confirmDone, openJobChat, orderStatus, pickTime, reportProblem, reschedule, setWarranty, updateReview } from '../actions';
import VisitHistory from '@/components/VisitHistory';
import { answerSwap, hideJobPhotos } from '@/app/account/actions';
import { startChat } from '@/app/messages/actions';
import { cslbNo } from '@/lib/claims';
import { showStars } from '@/lib/levels';
import { mySaves } from '@/lib/social';
import { invitesOfVisit, mayInvite, visitHelpers } from '@/lib/job-invites';
import { InviteLine } from '@/app/friends/JobInvites';
import { getMe } from '@/lib/auth';
import { serviceById, tradeLabel, type Trade } from '@/lib/catalog';
import AddressInput from '@/components/AddressInput';
import SlotPicker from '@/components/SlotPicker';
import { dayViews, getPro } from '@/lib/data';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { bookAgainHref, orderPhrase, orderSteps, PROBLEM_KINDS, requestClosing, swapNote, tooEarly } from '@/lib/orders';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel, dayWords, inlineSlot, momentDayWords, pacificDayPlus, pacificToday, slotLabel } from '@/lib/time';
import { quoteViews } from '@/lib/quote-views';
import { phoneOfNotes } from '@/lib/today-offline';
import { usd, usdShort } from '@/lib/money';
import { beforeWork, namedPrice, noPriceWords, priceFrom, priceKind, quoteWaits } from '@/lib/order-price';
import { invoiceStatus, invoiceWords } from '@/lib/invoices';

export const dynamic = 'force-dynamic';
export async function generateMetadata() { return { title: makeT(await getLang())('Order details') }; }
/** Before the visit is confirmed the pro sees only the area of the job: the database keeps the street from them. */
const PRE = ['assigning', 'needs_time', 'requested'];

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Order({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string; swap?: string; q?: string }> }) {
  const { id } = await params; const { sent, swap, q: qErr } = await searchParams;
  if (!isLive()) redirect('/orders');
  const me = await getMe(); if (!me) redirect(`/login?next=/orders/${id}`);
  const tr = await getT(); const lang = await getLang(); const sb = await supabaseServer();
  if (isLive()) await sb.rpc('auto_confirm_done'); // jobs the client left unanswered for 5 days
  // Opening the order reads its notifications ("#rate" and other parts of this page too), as opening a chat does.
  await sb.rpc('mark_notes_read', { p_link: `/orders/${id}` });
  const { data: b } = await sb.from('bookings').select('*, pro:pros!bookings_pro_id_fkey(id, slug, display_name, photo_url, accent, license_no, license_status), proposed:pros!bookings_swap_proposed_pro_fkey(id, slug, display_name), company:companies(name, slug, license_no, status), client:profiles!bookings_client_id_fkey(full_name, phone)').eq('id', id).maybeSingle();
  if (!b) notFound();
  const o = b as any;
  const role = o.client_id === me.id ? 'client' : 'pro';
  // A company's owner or manager on the visit's page (the office): it decides about the technician's and the client's
  // asks below, and sees the visit's history.
  const staff = o.company_id && role === 'pro' ? Boolean((await sb.from('company_members').select('role').eq('company_id', o.company_id)
    .eq('profile_id', me.id).in('role', ['owner', 'manager']).maybeSingle()).data) : false;
  // The company's technician on its visit: the office cancels it; they tell the office "I can't make it" (0088).
  const coTech = role === 'pro' && Boolean(o.company_id) && o.pro_id === me.id && !staff;
  // Open asks to the office about this visit (the office reads all, the one who asked their own; 0088).
  const { data: reqRows } = o.company_id ? await sb.from('office_requests').select('id, kind, note, author_id, created_at')
    .eq('booking_id', id).is('closed_at', null).order('created_at') : { data: [] as any[] };
  const reqs = (reqRows ?? []) as { id: string; kind: 'cant_make' | 'other_tech'; note: string; author_id: string | null; created_at: string }[];
  const myReq = (k: string) => reqs.find((r) => r.kind === k && r.author_id === me.id);
  // The technician opened a visit given to them: the office sees "seen" (once; 0088).
  if (role === 'pro' && o.pro_id === me.id && !o.tech_seen_at && !['done', 'cancelled'].includes(o.status)) await sb.rpc('visit_seen', { b_id: id });
  // The phone the client gave with the request: a Call button for the pro and the office (it is in the request too).
  // Else the phone on the client's profile, the one the office sees on its day board (lib/office clientPhone).
  const phone = role === 'pro' && ['requested', 'confirmed', 'on_the_way', 'in_progress'].includes(o.status) ? (() => {
    const p = phoneOfNotes(o.notes); if (p.tel) return p;
    const raw = String(o.client?.phone ?? '').trim(); const d = raw.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
    return /^\+?\d{7,15}$/.test(d) ? { ...p, tel: d, telText: raw } : p;
  })() : null;
  // "On my way" opens on the day of the visit (the database refuses it days early, 0088).
  const early = o.status === 'confirmed' && tooEarly(o.starts_at);
  const [{ data: qs }, { data: problems }, { data: conv }, { data: photos }, { data: evs }, { data: addr }, { data: invs }] = await Promise.all([
    sb.from('quotes').select('*').eq('booking_id', id).order('created_at'),
    sb.from('problems').select('*').eq('booking_id', id).order('created_at'),
    o.pro_id ? sb.from('conversations').select('id').eq('client_id', o.client_id).eq('pro_id', o.pro_id).is('peer_id', null).maybeSingle() : Promise.resolve({ data: null }),
    sb.from('pro_photos').select('id, url, kind, public, client_hidden').eq('booking_id', id),
    sb.from('booking_events').select('type, created_at, payload').eq('booking_id', id).order('created_at'),
    // The client's own full address (kept apart from the order until the visit is confirmed).
    role === 'client' ? sb.from('booking_address').select('address').eq('booking_id', id).maybeSingle() : Promise.resolve({ data: null }),
    // the job's invoices (a client sees the sent ones): the bill is found from the order
    sb.from('invoices').select('id, number, status, total, due_days, issued_at, client_paid_at').eq('booking_id', id).order('created_at'),
  ]);
  // earlier versions of the job's first quote (replaced before it was accepted, so not linked to the job): what changed
  const missing = [...new Set((qs ?? []).map((q: any) => q.replaces).filter((r: any) => r && !(qs ?? []).some((q: any) => q.id === r)))];
  const earlier = missing.length ? ((await sb.from('quotes').select('*').in('id', missing)).data ?? []) : [];
  const events = (evs ?? []) as { type: string; created_at: string; payload?: any }[];
  const expired = o.status === 'cancelled' && events.some((e) => e.type === 'expired');
  // When the pro was last asked for an answer (sent, moved, or the time picked): a day without one gets a way out.
  const asked = events.filter((e) => ['created', 'rescheduled', 'time_set'].includes(e.type)).pop()?.created_at;
  const silent = o.status === 'requested' && asked && Date.now() - new Date(asked).getTime() > 864e5;
  const fullAddr: string = (addr as any)?.address || o.address || '';
  const who = o.pro?.display_name ?? o.company?.name ?? '';
  // The client as the pro sees them on the job ("Ken T."), and the name the client's notes give the pro or the office.
  const cn = String(o.client?.full_name ?? '').trim().split(/\s+/);
  const clientName = cn[0] ? `${cn[0]}${cn[1] ? ` ${cn[1][0]}.` : ''}` : '';
  const meName = o.pro_id === me.id ? (o.pro?.display_name ?? '') : (o.company?.name ?? o.pro?.display_name ?? '');
  // A free maps link to the address (it opens the phone's maps app), once the visit is confirmed.
  const maps = role === 'pro' && o.address && ['confirmed', 'on_the_way', 'in_progress'].includes(o.status)
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(o.address)}` : null;
  // The arrival time the pro gave ("On my way", "Running late"), until the work starts.
  const eta = o.eta_at && ['confirmed', 'on_the_way'].includes(o.status) && new Date(o.eta_at).getTime() > Date.now() - 3 * 36e5 ? o.eta_at : null;
  // The work photo the client started from ("Ask for a job like this").
  const refPhoto: any = o.ref_photo_id ? (await sb.from('pro_photos').select('id, url, title, price').eq('id', o.ref_photo_id).maybeSingle()).data : null;
  const ph = expired ? { text: 'Not confirmed in time', tone: 'off' as const } : orderPhrase(o, role);
  // The job's review: the client always sees their own; the pro and the office see it once it is public (the database decides).
  const REVIEW = 'id, overall, punctuality, workmanship, cleanliness, communication, pricing, body, updated_once, resolved, publish_at, hidden, created_at, review_replies(body, created_at, publish_at)';
  const jobReview: any = o.status === 'done' ? (await sb.from('reviews').select(REVIEW).eq('booking_id', id).maybeSingle()).data : null;
  const myReview: any = role === 'client' ? jobReview : null;
  const reviewed = Boolean(myReview);
  const reply: any = jobReview ? (Array.isArray(jobReview.review_replies) ? jobReview.review_replies[0] : jobReview.review_replies) ?? null : null;
  // The pro of a finished job rates the client here too (the note about the client's review leads to this page).
  const rateHere = role === 'pro' && o.status === 'done' && o.pro_id === me.id && o.client_id
    && !(await sb.from('client_ratings').select('booking_id').eq('booking_id', id).maybeSingle()).data;
  const proFirst = String(o.pro?.display_name ?? '').split(' ')[0];
  const canMove = role === 'client' && ['requested', 'confirmed'].includes(o.status) && Boolean(o.pro?.slug) && Boolean(o.starts_at);
  // The times for a job the pro already has: a pause of new requests does not close them.
  const pp = role === 'client' && (o.status === 'needs_time' || canMove) && o.pro?.slug ? await getPro(o.pro.slug) : null;
  const slots = pp ? dayViews(pp, tr, 14, { existing: true }) : [];
  const WARRANTY: [number, string][] = [[0, 'No warranty'], [30, '30 days'], [90, '90 days'], [180, '6 months'], [365, '1 year'], [730, '2 years']];
  // the warranty's last day (Bay Area calendar days from the day the work was done, as on My home)
  const warUntil = o.warranty_days && o.done_at ? pacificDayPlus(Number(o.warranty_days), new Date(o.done_at)) : null;
  const accepted = (qs ?? []).filter((q: any) => q.status === 'accepted').pop() as any;
  const { steps, at: step } = orderSteps(o, Boolean(accepted));
  const again = o.pro?.slug ? `/book?${new URLSearchParams({ pro: o.pro.slug, ...(o.service_id ? { svc: o.service_id } : {}) })}` : null;
  const elsewhere = `/search${o.service_id ? `?svc=${encodeURIComponent(o.service_id)}` : ''}`;
  const svc = accepted?.title || refPhoto?.title || svcName(serviceById(o.service_id ?? ''), lang) || tr('Estimate visit');
  // The pro of this job without a valid CSLB license for it (the one the database checks, 0078): the $1,000 rule
  // stands next to the price, with a warning when the price comes near it.
  const unlic = role === 'pro' && o.pro_id === me.id && o.status !== 'cancelled'
    ? await sb.rpc('my_job_licensed', { bid: id }).then((r) => !r.error && r.data === false) : false;
  // The job's price only when somebody named it: an accepted quote, or the pro's own price (their list or their photo). The
  // usual price of the area, kept with a request for the license rule, is nobody's price and is not shown (0090).
  const est = namedPrice(o); const kind = accepted ? 'agreed' : priceKind(o); const mineAsPro = role === 'pro' && o.pro_id === me.id;
  const priceLabel = kind === 'agreed' ? 'Agreed price' : mineAsPro ? 'Your price' : o.company_id ? 'Technician’s price' : 'Pro’s price';
  const waits = quoteWaits(qs as any[], pacificToday()); const noPrice = noPriceWords(o, role === 'client' ? 'client' : mineAsPro ? 'pro' : 'office', waits);
  // The pro's own work on the job (photos, parts): it lives here, on the job's page, from the confirmed visit on.
  const myWork = role === 'pro' && o.pro_id === me.id && ['confirmed', 'on_the_way', 'in_progress', 'done'].includes(o.status);
  const { data: parts } = myWork ? await sb.from('job_parts').select('id, brand, part_no, name, photo_url').eq('pro_id', me.id).eq('booking_id', id).order('id') : { data: [] as any[] };
  // The client's side of the job: the pro as a small card (photo, full name, rating, license, ♥ Save), what was installed,
  // and the chat (with the company office for a company job when there is no chat with the technician).
  const asClient = role === 'client';
  const [statRes, partsRes, coConvRes, saves] = asClient ? await Promise.all([
    o.pro_id ? sb.from('pro_stats').select('rating, reviews, counted').eq('pro_id', o.pro_id).maybeSingle() : Promise.resolve({ data: null }),
    ['in_progress', 'done'].includes(o.status) ? sb.from('job_parts').select('id, brand, part_no, name').eq('booking_id', id).order('id') : Promise.resolve({ data: [] }),
    !conv?.id && o.company_id ? sb.from('conversations').select('id').eq('client_id', o.client_id).eq('company_id', o.company_id).is('peer_id', null).maybeSingle() : Promise.resolve({ data: null }),
    o.pro ? mySaves() : Promise.resolve(new Map<string, 'saved' | 'hidden'>()),
  ]) : [{ data: null }, { data: [] }, { data: null }, new Map<string, 'saved' | 'hidden'>()];
  // A colleague who comes along (0097): the client sees who, once they said yes; the pro of an own visit sees every invite
  // of it, and may ask one while the visit is ahead (with a contractor license; a company's visit is its office's to staff).
  const ownVisit = mineAsPro && !o.company_id && ['confirmed', 'on_the_way', 'in_progress'].includes(o.status);
  const [helpers, invites, bring] = await Promise.all([asClient && o.pro_id && !['cancelled', 'assigning', 'needs_time'].includes(o.status) ? visitHelpers(id) : Promise.resolve([]),
    mineAsPro && !o.company_id ? invitesOfVisit(id) : Promise.resolve([]), ownVisit ? mayInvite(me.id) : Promise.resolve(null)]);
  const stat = statRes.data as any; const clientParts = (partsRes.data ?? []) as any[];
  const chatId: string | null = conv?.id ?? (coConvRes.data as any)?.id ?? null;
  // No chat yet (a booking made straight from the form opens none): the client can still write from here.
  const chatTo: Record<string, string> | null = chatId || !asClient ? null
    : o.company_id ? (o.company?.slug ? { company: o.company.slug } : null) : o.pro?.slug ? { pro: o.pro.slug } : null;
  const chatName = chatTo?.company ? o.company?.name ?? who : who;
  // The license the job is done under: a company job's checked company license, else the pro's own checked one.
  const coLic = o.company_id && o.company?.status === 'verified' ? cslbNo(o.company.license_no) : null;
  const proLic = coLic ?? (o.pro?.license_status === 'verified' ? cslbNo(o.pro.license_no) : null);
  const rep = stat ? { rating: stat.rating != null ? Number(stat.rating) : null, reviewCount: Number(stat.reviews ?? 0), counted: stat.counted != null ? Number(stat.counted) : undefined } : null;
  const openProblem = (problems ?? []).some((p: any) => p.status === 'open');
  const bookAgain = asClient && o.status === 'done' ? bookAgainHref(o) : null;
  // When each step was reached (from the job's record), shown under the steps that are done.
  const lastEv = (t: string, st?: string) => events.filter((e) => e.type === t && (!st || e.payload?.status === st)).pop()?.created_at ?? null;
  const stepAt: Record<string, string | null> = { 'Request sent': o.created_at ?? null, 'Price agreed': accepted?.decided_at ?? lastEv('quote_accepted'), 'Time picked': lastEv('time_set'),
    'Visit confirmed': lastEv('status', 'confirmed'), 'Work done': o.done_at ?? lastEv('status', 'done'), 'Client confirmed': o.client_confirmed_at ?? null };
  const clientLine = [!o.pro && o.company?.name ? `${tr('Your pro')}: ${o.company.name}` : '', o.starts_at ? slotLabel(o.starts_at, tr).join(' · ') : '', fullAddr].filter(Boolean).join(' · ');
  const next: Record<string, [string, string]> = { requested: ['confirmed', 'Confirm visit'], confirmed: ['on_the_way', 'On my way'], on_the_way: ['in_progress', 'Start work'], in_progress: ['done', 'Job done'] };
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/orders">{tr('Orders')}</Link></div>
      {o.status === 'cancelled' && role === 'pro' && <DropKept id={id} />}
      {sent && o.status === 'assigning' && <NextSteps tr={tr} now={1} steps={['Request sent', 'The office picks a technician', 'The technician comes; the price is in the quote before work']} />}
      {sent && o.status === 'requested' && <NextSteps tr={tr} now={1} steps={['Request sent', 'The pro confirms the time', 'The pro comes; the price is in the quote before work']} />}
      {sent && ['requested', 'assigning'].includes(o.status) && <div className="note" style={{ marginBottom: 12 }}>✓ {tr(o.status === 'assigning' ? 'Request sent. The office picks a technician; you will see who is coming here.' : 'Request sent. This is not a confirmed visit yet: the pro confirms the time and you get a notification.')}</div>}
      <h1 className="pt" style={{ marginBottom: 4 }}>{svc}</h1>
      {asClient && o.pro && <div className="card opro">
        <Link href={`/pro/${o.pro.slug}`} className="opro-ava" aria-hidden tabIndex={-1}><Figure name={o.pro.display_name} accent={o.pro.accent ?? '#B57A50'} photo={o.pro.photo_url} /></Link>
        <span className="opro-t"><span className="mu xs">{tr(o.company_id ? 'Your technician' : 'Your pro')}{o.company_id && o.company?.name ? ` · ${o.company.name}` : ''}{o.chosen_by === 'office' ? ` · ${tr('assigned by the office')}` : ''}</span>
          <Link href={`/pro/${o.pro.slug}`}><b>{o.pro.display_name}</b></Link>
          <span className="opro-meta">{rep && showStars(rep) ? <span className="sm">★ {rep.rating!.toFixed(1)} <span className="mu xs">· {nForm(rep.reviewCount, lang, FORMS.reviewsN)}</span></span>
            : <span className="mu xs">{rep && rep.reviewCount > 0 ? nForm(rep.reviewCount, lang, FORMS.reviewsN) : tr('No reviews yet')}</span>}
            <LicenseTag license={proLic} state={proLic ? 'verified' : ((o.pro.license_status ?? 'none') as 'verified' | 'pending' | 'expired' | 'none')} company={Boolean(coLic)} tr={tr} className="lic-tag xs" /></span></span>
        {o.status === 'done' && <span className="opro-save noprint"><SaveButton proId={o.pro.id} initial={saves.get(o.pro.id) ?? null} count={0} compact /></span>}
      </div>}
      {helpers.length > 0 && <div className="card opro-also">
        <b className="sm">🤝 {tr(helpers.length > 1 ? 'Colleagues come along' : 'A colleague comes along')}</b>
        {helpers.map(({ f }) => <span key={f.id} className="sm"><Link href={`/pro/${f.slug}`}><b>{f.name}</b></Link> · {tr(tradeLabel({ trade: f.trade as Trade, customTrade: f.customTrade }))} <LicenseTag license={f.license} state={f.state} company={f.company} tr={tr} className="lic-tag xs" /></span>)}
        <span className="mu xs">{tr('Your pro asked for this help. The helper knows the day, the address and the job.')}</span>
      </div>}
      {/* a company's order before the office picks the technician: who is coming shows here later */}
      {asClient && !o.pro && o.company_id && ['assigning', 'requested'].includes(o.status) && <div className="card opro opro-wait">
        <span className="opro-t"><span className="mu xs">{tr('Your technician')}{o.company?.name ? ` · ${o.company.name}` : ''}</span>
          <span className="sm">{tr('The office will assign a technician. You will see who is coming here.')}</span></span>
      </div>}
      <div className="mu sm">{asClient ? clientLine : <>{tr('Client')}{clientName && <>: <b>{clientName}</b></>}
        {o.starts_at && ` · ${slotLabel(o.starts_at, tr).join(' · ')}`}
        {o.address && o.status !== 'cancelled' ? ` · ${o.address}${PRE.includes(o.status) ? ` (${tr('area: the exact address after you confirm')})` : ''}` : ''}
        {o.company_id && o.pro_id && o.chosen_by === 'office' ? ` · ${tr('assigned by the office')}` : ''}</>}</div>

      <div className="card" style={{ padding: 18, marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span className={`ostatus ${ph.tone}`}>{tr(ph.text)}</span>
        {qErr && <p className="err" role="alert" style={{ margin: 0 }}>{tr(qErr)}</p>}
        {role === 'client' && swap && <div className="note" role="alert" style={{ margin: 0 }}>⚠ {tr(swapNote(swap))}</div>}
        {staff && reqs.map((r) => <div key={r.id} className="note office-ask" role="status" style={{ margin: 0 }}>
          <b>{r.kind === 'cant_make' ? tr('{name} can’t make it to this visit', { name: o.pro?.display_name ?? tr('The technician') }) : tr('{name} asks for another technician', { name: clientName || tr('The client') })}</b>
          <span className="mu xs"> · {inlineSlot(r.created_at, tr, lang)}</span>
          {r.note && <div className="sm">“{r.note}”</div>}
          <div className="chips" style={{ marginTop: 8 }}>
            <Link className="btn sm" href={`/business#job-${id}`}>{tr('Give it to another technician')}</Link>
            <ActionForm action={closeOfficeRequest}><input type="hidden" name="req" value={r.id} /><input type="hidden" name="back" value={`/orders/${id}`} />
              <button className="btn ghost sm">{tr('Keep the technician')}</button></ActionForm>
          </div>
          <span className="mu xs">{tr(r.kind === 'cant_make' ? 'Or cancel the visit below. The client does not see this note.' : 'Or cancel the visit below. The technician does not see this note.')}</span>
        </div>)}
        {/* the office asks to change the technician the client chose: the note about it opens this page (also by email) */}
        {role === 'client' && o.proposed && !['done', 'cancelled', 'on_the_way', 'in_progress'].includes(o.status) && !requestClosing(o) && <div className="note" style={{ margin: 0 }}>
          {tr('{company} asks to change your technician to', { company: o.company?.name ?? '' })} <Link href={`/pro/${o.proposed.slug}`}><b>{o.proposed.display_name}</b></Link>.
          <div className="chips" style={{ marginTop: 8 }}>
            {/* the technician shown here goes along: if the office proposed someone else meanwhile, the answer is not theirs */}
            <form action={answerSwap}><input type="hidden" name="id" value={id} /><input type="hidden" name="shown" value={o.proposed.id} /><input type="hidden" name="back" value={`/orders/${id}`} /><input type="hidden" name="accept" value="1" /><button className="btn sm">{tr('Accept')}</button></form>
            <form action={answerSwap}><input type="hidden" name="id" value={id} /><input type="hidden" name="shown" value={o.proposed.id} /><input type="hidden" name="back" value={`/orders/${id}`} /><input type="hidden" name="accept" value="0" /><button className="btn ghost sm">{tr('Keep my pro')}</button></form>
          </div></div>}
        {/* the steps in words, the current one marked for screen readers too */}
        {o.status !== 'cancelled' && o.status !== 'assigning' && <ol className="steps" aria-label={tr('Job steps')}>{steps.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
          {i < step ? '✓ ' : ''}{tr(s)}{i === step && <span className="sr-only"> ({tr('current step')})</span>}{i < step && stepAt[s] && <span className="step-at">{slotLabel(stepAt[s]!, tr).join(' ')}</span>}</li>)}</ol>}
        {eta && <div className="note eta-line" role="status" style={{ margin: 0 }}>🚗 {role === 'client'
          ? tr('{name} arrives around {time}.', { name: who, time: inlineSlot(eta, tr, lang) })
          : tr('The client was told you arrive around {time}.', { time: inlineSlot(eta, tr, lang) })}</div>}
        {role === 'pro' && o.status === 'requested' && o.pro_id === me.id && <div className="mu sm">✓ {tr('This request was sent only to you, not to other pros. It is free: there is no fee for it.')}</div>}
        {est != null && !expired && <div className="sm">{tr(priceLabel)}: <b className="num" style={{ fontSize: 22 }}>{kind === 'own' && priceFrom(o) && <small className="mu sm">{tr('from')} </small>}{kind === 'own' ? usdShort(est) : usd(est)}</b>{kind === 'own' && beforeWork(o.status) && <span className="mu xs"> · {tr('the final price is in the quote before work starts')}</span>}</div>}
        {/* nobody named a price: the client reads where it comes from, the pro that a quote is due. It goes out in the chat with
            the client: the one they have, or the pro opens it here (0091). A company's client writes to the office from here, to
            the technician only from the technician's page, so a company job without that chat says how to get one. */}
        {noPrice && <div className="sm">{tr(noPrice)}{mineAsPro && !waits && (conv?.id ? <> <Link href={`/messages/${conv.id}?job=${id}`}>{tr('Open the chat')} →</Link></>
          : o.company_id ? <span className="mu xs" style={{ display: 'block' }}>{tr('A quote goes out in the chat, and you have no chat with this client yet: ask them to write to you from your page.')}</span>
          : <ActionForm action={openJobChat} className="list" style={{ gap: 6, marginTop: 8 }}><input type="hidden" name="id" value={id} />
              <button className="btn ghost sm" style={{ alignSelf: 'flex-start', minHeight: 44 }}>{tr('Open the chat')}</button></ActionForm>)}</div>}
        {unlic && <div className="note lic-rule" style={{ margin: 0 }}>{tr('No valid CSLB license for this job: it must stay under $1,000 total (labor and materials), with no permit, and you work alone.')}
          {est != null && est >= 800 && <> <b>{tr(est >= 1000 ? 'This price is $1,000 or more: the job needs a license.' : 'This price is close to $1,000: if labor and materials reach $1,000, the job needs a license.')}</b></>}</div>}
        {o.status === 'requested' && o.starts_at && !(role === 'pro' && requestClosing(o)) && <span className="mu xs">{tr(role === 'client' ? 'If {name} does not confirm by {time}, the request closes by itself and you get a notification.' : 'Confirm by {time}, or the request closes by itself and the client gets a notification.', { name: who, time: inlineSlot(new Date(new Date(o.starts_at).getTime() - 36e5).toISOString(), tr, lang) })}</span>}
        {role === 'client' && silent && <div className="note" style={{ margin: 0 }}>{tr('{name} has not answered for a day. You can wait, write in the chat, or cancel this request and book another pro.', { name: who })} <Link href={elsewhere}>{tr('Find another pro')} →</Link></div>}
        {expired && <div className="note" style={{ margin: 0 }}>{tr(role === 'client' ? '{name} did not confirm in time, so the request closed. Nothing is booked.' : 'This request closed: it was not confirmed in time. The time is free again.', { name: who })}
          {role === 'client' && <div className="chips" style={{ marginTop: 8 }}>{again && <Link className="btn sm" href={again}>{tr('Pick another time')}</Link>}<Link className="btn ghost sm" href={elsewhere}>{tr('Find another pro')}</Link></div>}</div>}

        {role === 'client' && o.status === 'needs_time' && <ActionForm action={pickTime} className="list" style={{ gap: 8 }}>
          <input type="hidden" name="id" value={id} />
          <b className="sm">{tr('Pick a time')}</b>
          <SlotPicker days={slots} />
          <AddressInput required placeholder={tr('Job address')} />
          <span className="mu xs">{tr('The pro sees the address only after confirming the visit.')}</span>
          <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send time to the pro')}</button>
        </ActionForm>}

        {role === 'pro' && o.status === 'requested' && requestClosing(o) && <div className="note" style={{ margin: 0 }}>{tr('Too late to confirm: less than an hour is left. Write to the client to agree on a new time.')}</div>}
        {/* the one next step, big; "On my way" asks the minutes and shows the client's note, steps wait for Undo */}
        {role === 'pro' && next[o.status] && !(o.status === 'requested' && requestClosing(o)) && <div className="job-step">
          {o.status === 'requested'
            ? <ActionForm action={orderStatus} className="now-step"><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="confirmed" />{o.starts_at && <input type="hidden" name="seen" value={o.starts_at} />}{o.pro_id && <input type="hidden" name="seen_pro" value={o.pro_id} />}
                <button className="btn big-step">{o.starts_at ? `${tr('Confirm visit')} · ${slotLabel(o.starts_at, tr).join(' · ')}` : tr('Confirm visit')}</button></ActionForm>
            : early ? <p className="mu sm" style={{ margin: 0 }}>🗓 {tr('“On my way” opens on the day of the visit.')}</p>
            : <StepButton key={o.status} id={id} to={next[o.status][0] as 'on_the_way' | 'in_progress' | 'done'} label={tr(next[o.status][1])} me={meName}
                seenPro={o.pro_id ?? null} />}
        </div>}
        {(maps || phone?.tel || (role === 'pro' && ['confirmed', 'on_the_way'].includes(o.status) && !early)) && <div className="chips job-tools">
          {maps && <a className="btn ghost sm" href={maps} target="_blank" rel="noopener noreferrer">🗺 {tr('Directions')}</a>}
          {phone?.tel && <a className="btn ghost sm" href={`tel:${phone.tel}`}>📞 {tr('Call the client')} <span className="num">{phone.telText}</span></a>}
          {role === 'pro' && ['confirmed', 'on_the_way'].includes(o.status) && !early && <LateButton key={`${id}-${o.starts_at}`} id={id} base={o.eta_at ?? o.starts_at} me={meName} />}
        </div>}
        {(invites.length > 0 || bring === 'yes') && <div className="list" id="help" style={{ gap: 8, scrollMarginTop: 90 }}>
          {invites.map((v) => <InviteLine key={v.id} v={v} tr={tr} />)}
          {bring === 'yes' && <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} href={`/friends/invite?job=${id}`}>🗓 {tr(invites.length ? 'Invite one more colleague' : 'Invite a colleague to this visit')}</Link>}
        </div>}
        {coTech && ['needs_time', 'requested', 'confirmed', 'on_the_way'].includes(o.status) && (myReq('cant_make')
          ? <div className="note" role="status" style={{ margin: 0 }}>✓ {tr('You told the office you can’t make it ({time}). The visit stays yours until the office decides: another technician, another time, or a cancel.', { time: inlineSlot(myReq('cant_make')!.created_at, tr, lang) })}</div>
          : <details className="notes-box">
            <summary className="sm">🙋 {tr('I can’t make it: tell the office')}</summary>
            <ActionForm action={cantMakeIt} className="list" style={{ gap: 8, marginTop: 8 }} okText>
              <input type="hidden" name="id" value={id} />
              <label className="f">{tr('Why? (optional: only the office sees it)')}<textarea className="inp" name="note" maxLength={500} style={{ minHeight: 60 }} /></label>
              <span className="mu xs">{tr('The visit is your company’s, so its office decides: it gives the visit to another technician, changes the time or cancels it. The client is not told until then.')}</span>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Tell the office')}</button>
            </ActionForm>
          </details>)}
        {asClient && o.company_id && o.pro && ['needs_time', 'requested', 'confirmed'].includes(o.status) && !o.proposed && (myReq('other_tech')
          ? <div className="note" role="status" style={{ margin: 0 }}>✓ {tr('You asked {company} for another technician ({time}). The office answers with a notification.', { company: o.company?.name ?? tr('the office'), time: inlineSlot(myReq('other_tech')!.created_at, tr, lang) })}</div>
          : <details className="notes-box">
            <summary className="sm">🔄 {tr('I want another technician')}</summary>
            <ActionForm action={askOtherTech} className="list" style={{ gap: 8, marginTop: 8 }} okText>
              <input type="hidden" name="id" value={id} />
              {o.pro_id && <input type="hidden" name="seen_pro" value={o.pro_id} />}
              <label className="f">{tr('Why? (optional: only the office sees it)')}<textarea className="inp" name="note" maxLength={500} style={{ minHeight: 60 }} /></label>
              <span className="mu xs">{tr('{company} gets your request and picks another technician for this visit. {name} does not see your request.', { company: o.company?.name ?? tr('The office'), name: proFirst || tr('The technician') })}</span>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Ask the office')}</button>
            </ActionForm>
          </details>)}
        {canMove && <details className="notes-box">
          <summary className="sm">🗓 {tr('Move the visit to another time')}</summary>
          <ActionForm action={reschedule} className="list" style={{ gap: 8, marginTop: 8 }} okText>
            <input type="hidden" name="id" value={id} />
            <SlotPicker days={slots} />
            <span className="mu xs">{tr('The pro gets the new time and confirms it again. If nothing fits, write in the chat.')}</span>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send the new time')}</button>
          </ActionForm>
        </details>}
        {['in_progress', 'done'].includes(o.status) && (role === 'pro'
          ? <ActionForm action={setWarranty} okText keep className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={id} />
              {/* once the client confirmed the job, the warranty can only be made longer (the database refuses less, 0087) */}
              <label className="sm">🛡 {tr('Warranty on my work')} <select className="inp" name="days" defaultValue={String(o.warranty_days ?? 0)} style={{ width: 'auto', padding: '6px 8px' }}>{WARRANTY.filter(([d]) => !o.client_confirmed_at || d >= (o.warranty_days ?? 0)).map(([d, l]) => <option key={d} value={d}>{tr(l)}</option>)}
                {!WARRANTY.some(([d]) => d === (o.warranty_days ?? 0)) && <option value={o.warranty_days}>{nForm(o.warranty_days, lang, FORMS.days)}</option>}</select></label>
              <button className="btn ghost sm">{tr('Save')}</button>{warUntil && <span className="mu xs">{tr('until {date}', { date: dayWords(warUntil, lang) })}</span>}
              {o.client_confirmed_at && <span className="mu xs" style={{ flexBasis: '100%' }}>{tr('The client confirmed the job: the warranty can now only be made longer.')}</span>}</ActionForm>
          : o.warranty_days ? <div className="sm">🛡 {tr('Warranty on the work from the pro')}: <b>{tr(WARRANTY.find(([d]) => d === o.warranty_days)?.[1] ?? '') || nForm(o.warranty_days, lang, FORMS.days)}</b>{warUntil && <span className="mu"> · {tr('until {date}', { date: dayWords(warUntil, lang) })}</span>}</div> : null)}
        {o.auto_confirmed && <span className="mu xs">✓ {tr('Confirmed by itself: the client did not answer for 5 days and no problem was reported.')}</span>}
        {/* The client rates the work after confirming it (a review of a job still in question would be early); the note
            "Confirm it and rate your pro" leads here (#rate), to this form first and to the stars after it. */}
        {role === 'client' && o.status === 'done' && !o.client_confirmed_at && <div id="rate" style={{ scrollMarginTop: 90 }}><ActionForm action={confirmDone} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={id} />
          <button className="btn sm">✓ {tr('Confirm the job is complete')}</button><span className="mu xs">{tr('Then you can rate the work.')} {openProblem
            ? tr('You reported a problem, so the job is not confirmed by itself while the NovaFides team looks at it.')
            : tr('If something is wrong, report a problem below instead. Without an answer, the job counts as confirmed in 5 days.')}</span></ActionForm></div>}
        {role === 'client' && o.status === 'done' && o.client_confirmed_at && o.pro && !reviewed && <QuickReview id={id} name={proFirst} office={o.company?.name ?? undefined} />}
        {jobReview && (role === 'client' || reviewIsPublic(jobReview)) && <div className="card myrev" id="review">
          <div className="myrev-h"><b>{tr(role === 'client' ? 'Your review' : 'The client’s review')}</b>
            <Stars n={reviewStars(jobReview)} label={tr('{n} of 5 stars', { n: starText(reviewStars(jobReview)) })} />
            {jobReview.resolved && <span className="badge ok">{tr('Resolved with the pro')}</span>}</div>
          {ratedSkills(jobReview).length > 0 && <span className="mu xs">{ratedSkills(jobReview).map(([k, v]) => `${tr(SKILL_NAMES[k])} ${v}`).join(' · ')}</span>}
          {jobReview.body && <p className="myrev-t">{jobReview.body}</p>}
          {role === 'client' && (jobReview.hidden ? <span className="mu xs">{tr('A moderator hid this review. It does not show on the pro’s page.')}</span>
            : reviewIsPublic(jobReview) ? <span className="mu xs">✓ {tr('Public on the page of {name} since {date}.', { name: o.pro?.display_name ?? who, date: momentDayWords(jobReview.publish_at, lang) })}</span>
            : <span className="okmsg sm">★ {tr('Thank you: your review is saved.')} {tr('It becomes public on {date}, or earlier when {name} rates you too.', { date: momentDayWords(jobReview.publish_at, lang), name: proFirst })}</span>)}
          {myReview?.updated_once && <span className="okmsg xs">✓ {tr('You updated your review after the problem was solved.')}</span>}
          {reply?.body && <div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{tr('Reply from {name}', { name: proFirst || who })} · {dateLabel(reply.created_at, lang)}</b>{reply.body}</div>}
          {role === 'pro' && o.pro_id === me.id && !reply && <Link className="xs" href="/account/reviews">{tr('Reply once, on your Reviews page')} →</Link>}
        </div>}
        {role === 'client' && myReview && !myReview.updated_once && (problems ?? []).some((p: any) => p.status === 'resolved') && <details className="card formcard"><summary style={{ cursor: 'pointer' }}><b>★ {tr('The problem was solved? Update your review')}</b> <span className="mu xs">{tr('Once. The review gets a note that the problem was solved.')}</span></summary>
          <ActionForm action={updateReview} className="list" style={{ gap: 8, marginTop: 10 }} okText><input type="hidden" name="id" value={id} />
            <StarRadios name="overall" label={tr('Overall rating')} initial={Math.round(reviewStars(myReview))} />
            <details className="qr-more"><summary>{tr('Rate each skill (optional)')}</summary><SkillSelects values={myReview} /></details>
            <label className="f">{tr('What went well or wrong? (optional)')}<textarea className="inp" name="body" maxLength={2000} defaultValue={myReview.body ?? ''} style={{ minHeight: 60 }} /></label>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Update review')}</button></ActionForm></details>}
        {rateHere && <div className="card formcard" id="rate-client"><RateClientForm booking={id} client={o.client_id} tr={tr} /></div>}
        <div className="chips">
          {chatId ? <Link className="btn ghost sm" href={`/messages/${chatId}${mineAsPro && !['done', 'cancelled'].includes(o.status) ? `?job=${id}` : ''}`}>💬 {tr('Chat')}</Link>
            : chatTo ? <form action={startChat}>{Object.entries(chatTo).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}<button className="btn ghost sm">💬 {tr('Write to {name}', { name: chatName })}</button></form>
            : mineAsPro && !o.company_id && !noPrice && !['done', 'cancelled'].includes(o.status) && <ActionForm action={openJobChat}><input type="hidden" name="id" value={id} /><button className="btn ghost sm">💬 {tr('Write to {name}', { name: clientName || tr('Client') })}</button></ActionForm>}
          {bookAgain && <Link className="btn sm" href={bookAgain}>{tr('Book again')}</Link>}
          {asClient && o.status === 'done' && <PrintButton className="btn ghost sm noprint" label={`🖨 ${tr('Print or save as PDF')}`} />}
          {['confirmed', 'on_the_way', 'in_progress'].includes(o.status) && o.starts_at && <a className="btn ghost sm" href={`/orders/${id}/ics`}>📅 {tr('Add to calendar')}</a>}
          {/* the office also cancels a visit the technician has set off for (the client called it off) */}
          {!coTech && (['needs_time', 'requested', 'confirmed'].includes(o.status) || (role === 'client' && o.status === 'assigning')
            || (staff && ['assigning', 'on_the_way'].includes(o.status))) && <CancelOrder action={orderStatus} id={id}
            {...(role === 'pro' && o.status === 'requested' ? {
              label: 'Decline request', yes: 'Yes, decline', no: 'Do not decline',
              question: tr('Decline the request from {name}? They get a notification right away and can book another pro.', { name: clientName || tr('the client') }),
              ...(conv?.id ? { reply: 'Sorry, I can’t take this visit at that time. You can pick another time on my page or book another pro.' } : {}),
            } : {
              question: role === 'client' ? tr(o.pro ? 'Cancel this visit? {name} gets a notification right away.' : 'Cancel this request? {name} gets a notification right away.', { name: who })
                : tr(staff && o.pro_id ? 'Cancel this visit? The client and the technician get a notification right away.' : 'Cancel this visit? The client gets a notification right away.'),
            })} />}
        </div>
      </div>

      {staff && <div style={{ marginTop: 14 }}><VisitHistory id={id} tr={tr} /></div>}

      {(qs ?? []).length > 0 && <><h2 className="h3" style={{ marginTop: 22 }}>{tr('Quote')}</h2>
        <div className="list">{quoteViews(qs ?? [], undefined, earlier).slice().reverse().map((q) => <QuoteCard key={q.id} role={role} mine={(qs ?? []).find((r: any) => r.id === q.id)?.pro_id === me.id} inOrder q={q} today={pacificToday()} back={`/orders/${id}`} />)}</div>
        {role === 'pro' && conv?.id && !['done', 'cancelled'].includes(o.status) && <p className="mu xs">{tr('Scope changed? Send a new version of the quote in the chat: the client accepts it and the agreed price updates.')}</p>}</>}

      {((invs ?? []).length > 0 || (role === 'pro' && ['in_progress', 'done'].includes(o.status))) && <><h2 className="h3" id="invoice" style={{ marginTop: 22, scrollMarginTop: 90 }}>{tr('Invoice')}</h2>
        <div className="list">
          {(invs ?? []).map((v: any) => <Link key={v.id} href={`/invoice/${v.id}`} className="card" style={{ padding: 14, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', textDecoration: 'none' }}>
            <span><b>{tr('Invoice')} {v.number}</b> · <span className="num">{usd(Number(v.total))}</span></span>
            <span className={`badge ${invoiceStatus(v, pacificToday()).tone}`}>{invoiceWords(v, pacificToday(), lang, tr)}</span>
          </Link>)}
          {role === 'pro' && ['in_progress', 'done'].includes(o.status) && ((invs ?? []).some((v: any) => v.status !== 'void')
            ? <Link className="xs" href={`/invoice/new?booking=${id}&another=1`}>{tr('Add another invoice for this job')}</Link>
            : <Link className="btn sm" style={{ alignSelf: 'flex-start' }} href={`/invoice/new?booking=${id}`}>{tr('Create invoice')}</Link>)}
        </div></>}

      {(o.notes || (o.photos ?? []).length > 0 || refPhoto) && <><h2 className="h3" style={{ marginTop: 22 }}>{tr('Request')}</h2>
        {refPhoto && <div className="card refwork" style={{ marginBottom: 12 }}>
          <a href={refPhoto.url} target="_blank" rel="noreferrer" aria-label={tr('Open the photo full size')}><img src={refPhoto.url} alt="" /></a>
          <span><span className="mu xs">{tr(role === 'pro' ? 'The client wants a job like this one from your photos' : 'You asked for a job like this one')}</span>
            {refPhoto.title && <><br /><b>{refPhoto.title}</b></>}
            {refPhoto.price != null && <><br /><b className="num refprice">${Number(refPhoto.price).toLocaleString('en-US')}</b> <span className="mu xs">{tr('job price')}</span></>}</span>
        </div>}
        {o.notes && <p className="sm" style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{o.notes}</p>}
        {(o.photos ?? []).length > 0 && <div className="jobstrip">{o.photos.map((u: string) => <a key={u} href={u} target="_blank" rel="noreferrer" aria-label={tr('Open the photo full size')}><img src={u} alt="" /></a>)}</div>}</>}
      {myWork ? <div style={{ marginTop: 22 }}><JobWork booking={id} status={o.status} photos={(photos ?? []) as any[]} parts={(parts ?? []) as any[]} tr={tr} /></div>
        : (photos ?? []).length > 0 && <><h2 className="h3" style={{ marginTop: 22 }}>{tr('Photos')}</h2>
        <div className="jobstrip">{(photos ?? []).map((p: any) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={tr(p.kind === 'after' ? 'After' : 'Before')} /></a>)}</div>
        {asClient && (photos ?? []).some((p: any) => p.public) && <ActionForm action={hideJobPhotos} className="chips noprint" style={{ alignItems: 'center', marginTop: 8 }}><input type="hidden" name="booking" value={id} />
          <span className="mu xs">{tr('Your pro shows these photos on their page (no faces or addresses).')}</span><button className="btn ghost sm">{tr('Keep them private')}</button></ActionForm>}</>}
      {clientParts.length > 0 && <><h2 className="h3" style={{ marginTop: 22 }}>🔩 {tr('Installed')}</h2>
        <ul className="parts-list sm">{clientParts.map((x: any) => <li key={x.id}>{[x.brand, x.part_no].filter(Boolean).length > 0 && <b>{[x.brand, x.part_no].filter(Boolean).join(' ')}</b>}{x.name ? `${x.brand || x.part_no ? ' · ' : ''}${x.name}` : ''}</li>)}</ul>
        <p className="mu xs" style={{ marginTop: 4 }}>{tr('Keep this for the warranty: a maker may ask who installed it and when.')}</p></>}

      <h2 className="h3" style={{ marginTop: 22 }}>{tr('Is there a problem?')}</h2>
      {(problems ?? []).map((p: any) => <div key={p.id} className="card" style={{ padding: 14, marginBottom: 8 }}>
        <b className="sm">{tr(PROBLEM_KINDS[p.kind as keyof typeof PROBLEM_KINDS] ?? p.kind)}</b> <span className={`badge ${p.status === 'open' ? 'p' : 'ok'}`}>{tr(p.status === 'open' ? 'Under review' : 'Answered')}</span>
        <div className="sm" style={{ whiteSpace: 'pre-wrap' }}>{p.body}</div><div className="mu xs">{dateLabel(p.created_at, lang)}</div>
        {p.resolution && <div className="note" style={{ margin: '8px 0 0' }}>{tr('NovaFides team')}: {p.resolution}</div>}</div>)}
      <Disclaimer short />
      <details className="card formcard noprint"><summary style={{ cursor: 'pointer' }}><b>⚠ {tr('Report a problem')}</b> <span className="mu xs">{tr('The NovaFides team sees the order, its chat and the quote.')}</span></summary>
        <ActionForm action={reportProblem} className="list" style={{ gap: 8, marginTop: 10 }} okText><input type="hidden" name="id" value={id} />
          <select className="inp" name="kind" required defaultValue="" aria-label={tr('What happened?')}><option value="" disabled>{tr('What happened?')}</option>
            {Object.entries(PROBLEM_KINDS).map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}</select>
          <label className="sm" htmlFor="problem-body">{tr('Describe what happened. Photos can be sent in the chat.')}</label>
          <textarea className="inp" id="problem-body" name="body" required maxLength={2000} style={{ minHeight: 80 }} />
          <span className="mu xs">{tr(role === 'client' ? 'Who sees the report: the NovaFides team and the pro. A report about behavior is seen only by the NovaFides team.' : 'Who sees the report: the NovaFides team and the client. A report about behavior is seen only by the NovaFides team.')}</span>
          <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send to NovaFides')}</button></ActionForm>
      </details>
    </div></section>
  );
}
