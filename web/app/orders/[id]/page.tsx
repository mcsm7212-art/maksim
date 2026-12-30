/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import Disclaimer from '@/components/Disclaimer';
import { notFound, redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import AnswerProblem from '@/components/AnswerProblem';
import AutoRefresh from '@/components/AutoRefresh';
import CancelOrder from '@/components/CancelOrder';
import ConfirmStep from '@/components/ConfirmStep';
import DangerNote from '@/components/DangerNote';
import DropKept from '@/components/DropKept';
import GasAlert from '@/components/GasAlert';
import QuoteCard from '@/components/QuoteCard';
import NextSteps from '@/components/NextSteps';
import QuickReview, { SkillSelects, StarRadios } from '@/components/QuickReview';
import RateClientForm from '@/components/RateClientForm';
import JobWork, { EarlierPhotos } from '@/components/JobWork';
import StepButton, { LateButton } from '@/components/StepButton';
import Stars from '@/components/Stars';
import Figure from '@/components/Figure';
import FoldAt from '@/components/FoldAt';
import LaterWords from '@/components/LaterWords';
import LicenseTag from '@/components/LicenseTag';
import Press from '@/components/Press';
import PrintButton from '@/components/PrintButton';
import SaveButton from '@/components/SaveButton';
import { HIDDEN_WHY, ratedSkills, reviewIsPublic, reviewStars, SKILL_NAMES, starText } from '@/lib/reviews';
import { answerJobPhotos, askOtherTech, cantMakeIt, closeOfficeRequest, confirmDone, openJobChat, orderStatus, pickTime, reportProblem, reschedule, setWarranty, updateReview } from '../actions';
import VisitHistory from '@/components/VisitHistory';
import VisitLength from '@/components/VisitLength';
import { answerSwap } from '@/app/account/actions';
import { openChat } from '@/app/messages/actions';
import { saveSearch } from '@/app/social/actions';
import { anybodyElse } from '@/lib/ask-reach';
import { cslbNo } from '@/lib/claims';
import { showStars } from '@/lib/levels';
import { mySaves } from '@/lib/social';
import { invitesOfVisit, mayInvite, visitHelpers } from '@/lib/job-invites';
import { InviteLine } from '@/app/friends/JobInvites';
import { getMe } from '@/lib/auth';
import { serviceById, tradeLabel, TRADES, type Trade } from '@/lib/catalog';
import AddressInput from '@/components/AddressInput';
import SlotPicker from '@/components/SlotPicker';
import { requestDanger } from '@/lib/request-danger';
import { dayViews, getPro, jobGaps } from '@/lib/data';
import { restDays } from '@/lib/office-free';
import { getLang, getT } from '@/lib/i18n';
import { FORMS, makeT, nForm, svcName } from '@/lib/i18n-core';
import { ANSWER_HOURS, bookAgainHref, cancelStep, clientGone, clientResultDue, inviteDayOpen, lately, orderEnd, orderPhrase, orderSteps, PROBLEM_KINDS, problemKinds, requestClosing, tooEarly, doneUntil, swapWaiting, visitPassed, visitUnclosed, worksAtCompany } from '@/lib/orders';
import { jobWords } from '@/lib/job-name';
import { getLoc } from '@/lib/loc';
import RolePrompt from '@/components/RolePrompt';
import { available, navKind } from '@/lib/mode';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel, dayWords, inlineDay, inlineSlot, momentDayWords, pacificDayPlus, pacificToday, prefLabel, slotLabel } from '@/lib/time';
import { callName } from '@/lib/display-name';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { extra, read } from '@/lib/read';
import { QUOTE_COLS, quoteViews } from '@/lib/quote-views';
import { wishedDay } from '@/lib/office';
import { phoneOfNotes } from '@/lib/today-offline';
import { usd, usdShort } from '@/lib/money';
import { beforeWork, namedPrice, noPriceWords, ownUnit, priceFrom, priceKind, quoteWaits, stepAsk } from '@/lib/order-price';
import { clientBill, invoiceStatus, invoiceWords, mayBill } from '@/lib/invoices';
import { notesText } from '@/lib/request-frame';
import { shownName } from '@/lib/shown-name';
import { visionEnabled } from '@/lib/vision';
import NotesOff from '@/components/NotesOff';
import { notesOff } from '@/lib/notes-off';
import { agreedLength, lengthWords, visitDays, visitEndMs } from '@/lib/visit-length';
import { ourFile, ourPhotos, ourShots } from '@/lib/photos';
import { textLang } from '@/lib/text-lang';
import Spoken from '@/components/Spoken';

export const dynamic = 'force-dynamic';
export async function generateMetadata() { return { title: makeT(await getLang())('Order details') }; }
/** Before the visit is confirmed the pro sees only the area of the job: the database keeps the street from them. */
const PRE = ['assigning', 'needs_time', 'requested'];
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Order({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string; not?: string }> }) {
  const { id } = await params; const { sent, not } = await searchParams;
  if (!isLive()) redirect('/orders');
  const me = await getMe(); if (!me) redirect(`/login?next=/orders/${id}`);
  const tr = await getT(); const lang = await getLang(); const sb = await supabaseServer();
  if (isLive()) await sb.rpc('auto_confirm_done'); // jobs the client left unanswered for 5 days
  // Every question to the database goes through read(): a page that lost one of the answers would say "no quote yet" or "no bill"
  // where there is one, and offer to send it again.
  const page = `/orders/${id}`; const unread = await notesTo(sb, me.id, page);
  const b = read<any>(await sb.from('bookings').select('*, job_hours, client_name, pro_name, company_name, license_now, pro:pros!bookings_pro_id_fkey(id, slug, display_name, photo_url, accent, trade, license_no, license_status, min_job, status, company_id), proposed:pros!bookings_swap_proposed_pro_fkey(id, slug, display_name), company:companies(name, slug, license_no, status, warranty_months), client:profiles!bookings_client_id_fkey(full_name, phone)').eq('id', id).maybeSingle());
  if (!b) { await notesSeen(sb, page, unread); notFound(); } // an order that is no longer theirs: its notes lead nowhere
  const o = b as any;
  const asClient = o.client_id === me.id; const onJob = !asClient && o.pro_id === me.id;
  // A company's owner or manager on the visit's page (the office): it decides about the technician's and the client's
  // asks below, and sees the visit's history.
  const staff = o.company_id && !asClient ? Boolean(read(await sb.from('company_members').select('role').eq('company_id', o.company_id)
    .eq('profile_id', me.id).in('role', ['owner', 'manager']).maybeSingle())) : false;
  // Nobody else may open an order but the NovaFides team (the database decides): it reads it, and does nothing here in the
  // pro's or the client's name (the buttons ended in "Something went wrong").
  const watch = !asClient && !onJob && !staff;
  const current = await navKind(me);
  const target = asClient ? 'client' : staff && (!onJob || current === 'company') ? 'company' : 'pro';
  if (!watch && current !== target && available(me, target)) return <RolePrompt kind={target} back={page} />;
  const role: 'client' | 'pro' | 'watch' = asClient ? 'client' : watch ? 'watch' : 'pro';
  // The company's technician on its visit: the office cancels it; they tell the office "I can't make it" (0088).
  const coTech = role === 'pro' && Boolean(o.company_id) && o.pro_id === me.id && !staff;
  // They left the team, or were removed, with this visit under way: it stays theirs until it is done, and its bill is the office's (0109).
  const left = coTech && !me.companies.some((c) => c.id === o.company_id);
  // The owner or a manager who does not do this visit themselves: the page speaks about the technician, not to them.
  const officeView = Boolean(staff) && !onJob; const assignHref = `/business?open=${id}#job-${id}`;
  // Open asks to the office about this visit (the office reads all, the one who asked their own; 0088).
  const reqRows = o.company_id ? read(await sb.from('office_requests').select('id, kind, note, author_id, created_at')
    .eq('booking_id', id).is('closed_at', null).order('created_at')) : [];
  const reqs = (reqRows ?? []) as { id: string; kind: 'cant_make' | 'other_tech'; note: string; author_id: string | null; created_at: string }[];
  const myReq = (k: string) => reqs.find((r) => r.kind === k && r.author_id === me.id);
  // Who told the office "I can't make it": the technician of the visit, or one who has left the team since and whose words still wait here with it (0109).
  const others = staff ? [...new Set(reqs.filter((r) => r.kind === 'cant_make' && r.author_id && r.author_id !== o.pro_id).map((r) => r.author_id!))] : [];
  const names = new Map((others.length ? ((extra(await sb.from('pros').select('id, display_name').in('id', others)) ?? []) as { id: string; display_name: string }[]) : []).map((p) => [p.id, p.display_name]));
  const whoSaid = (r: { author_id: string | null }): string => (r.author_id && r.author_id !== o.pro_id ? names.get(r.author_id) : o.pro?.display_name) ?? tr('The technician');
  // The technician opened a visit given to them: the office sees "seen" (once; 0088).
  if (role === 'pro' && o.pro_id === me.id && !o.tech_seen_at && !['done', 'cancelled'].includes(o.status)) await sb.rpc('visit_seen', { b_id: id });
  // The phone the client gave with the request: a Call button for the pro and the office, from the yes to the visit on (the client reads
  // it so, also when an earlier job of theirs has shown the phone). Else the one on the client's profile (as lib/office clientPhone).
  const phone = role === 'pro' && ['confirmed', 'on_the_way', 'in_progress'].includes(o.status) ? (() => {
    const p = phoneOfNotes(o.notes); if (p.tel) return p;
    const raw = String(o.client?.phone ?? '').trim(); const d = raw.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
    return /^\+?\d{7,15}$/.test(d) ? { ...p, tel: d, telText: raw } : p;
  })() : null;
  // "On my way" opens on the day of the visit (the database refuses it days early, 0088).
  const early = o.status === 'confirmed' && tooEarly(o.starts_at);
  // The day of a confirmed visit is over and nobody closed it: the pro says how it went; a day later the client can too (0102).
  const unclosed = visitUnclosed(o); const dayLater = clientResultDue(o);
  const [qs, problems, conv, photos, evs, addr, invs] = (await Promise.all([
    sb.from('quotes').select(QUOTE_COLS).eq('booking_id', id).order('created_at'),
    sb.from('problems').select('*').eq('booking_id', id).order('created_at'),
    o.pro_id ? sb.from('conversations').select('id').eq('client_id', o.client_id).eq('pro_id', o.pro_id).is('peer_id', null).maybeSingle() : Promise.resolve({ data: null }),
    sb.from('pro_photos').select('id, pro_id, url, kind, public, agreed, created_at').eq('booking_id', id).in('kind', ['before', 'after']).order('created_at'),
    sb.from('booking_events').select('type, created_at, payload, actor_id').eq('booking_id', id).order('created_at'),
    // The client's own full address and phone (kept apart from the order until the visit is confirmed).
    role === 'client' ? sb.from('booking_address').select('address, phone').eq('booking_id', id).maybeSingle() : Promise.resolve({ data: null }),
    // the job's invoices (a client sees the sent ones): the bill is found from the order
    sb.from('invoices').select('id, number, status, total, due_days, issued_at, client_paid_at').eq('booking_id', id).order('created_at'),
  ])).map((r: any) => read(r)) as [any[] | null, any[] | null, { id: string } | null, any[] | null, any[] | null, { address: string | null; phone: string | null } | null, any[] | null];
  // How other pros rated this client, as an average, for the pro and the office the client asked (/rules, 0102).
  const marks = (onJob || staff) && !['done', 'cancelled'].includes(o.status) ? (read(await sb.rpc('client_marks', { b_id: id })) ?? [])[0] as { jobs: number; agreements: number | null; access: number | null; payment: number | null } | undefined : undefined;
  // earlier versions of the job's first quote (replaced before it was accepted, so not linked to the job): what changed
  const missing = [...new Set((qs ?? []).map((q: any) => q.replaces).filter((r: any) => r && !(qs ?? []).some((q: any) => q.id === r)))];
  const earlier = missing.length ? (read<any[] | null>(await sb.from('quotes').select(QUOTE_COLS).in('id', missing)) ?? []) : [];
  // A client who has asked for a new version of a quote reads that on its card, not the same button once more: the words said
  // in the quote's chat in the last three days (lib/quote-views.ts asked).
  const over = asClient ? (qs ?? []).filter((q: any) => ['declined', 'withdrawn'].includes(q.status) || (q.status === 'sent' && q.valid_until && q.valid_until < pacificToday())) : [];
  const said = over.length ? (read(await sb.from('messages').select('sender_id, body, created_at, auto').in('conversation_id', [...new Set(over.map((q: any) => q.conversation_id))])
    .gt('created_at', new Date(Date.now() - 3 * 864e5).toISOString()).order('created_at', { ascending: false }).limit(200)) ?? []) : [];
  const events = (evs ?? []) as { type: string; created_at: string; payload?: any; actor_id?: string | null }[];
  const end = orderEnd(o.status, events); const expired = end === 'expired'; const off = o.status === 'cancelled' && !expired ? cancelStep(events) : null;
  // The time ran out, and the job goes on: the price agreed on waits for a new time, or the office for a technician (0102).
  const lastAsk = events.filter((e) => ['created', 'quote_accepted', 'time_set', 'rescheduled', 'expired', 'assigned', 'tech_left'].includes(e.type)).pop();
  const late = lastAsk?.type === 'expired' ? (o.status === 'needs_time' && lastAsk.payload?.kept ? 'kept' : o.status === 'assigning' && lastAsk.payload?.nobody ? 'nobody' : null) : null;
  // When the pro was last asked for an answer (sent, moved, or the time picked): a day without one gets a way out.
  // The office of a company is asked the same way: by the request, or when its technician left the visit.
  const asked = events.filter((e) => ['created', 'rescheduled', 'time_set', ...(o.status === 'assigning' ? ['tech_left'] : [])].includes(e.type)).pop()?.created_at;
  const silent = ['requested', 'assigning'].includes(o.status) && !late && asked && Date.now() - new Date(asked).getTime() > 864e5;
  const fullAddr: string = addr?.address || o.address || '';
  // (the card of a page that was stopped or closed since is not here any more; its name stays readable on its orders, 0103)
  const office: string | null = o.company?.name ?? o.company_name ?? null;
  const who: string = o.pro?.display_name ?? o.pro_name ?? office ?? tr('Your pro');
  // The client as the pro sees them on the job ("Ken T."), and the name the client's notes give the pro or the office.
  const clientName = o.client_name ? shownName(String(o.client_name), tr) : '';
  // They closed the account: nothing here waits for them or is told to them any more.
  const shut = !asClient && clientGone(o);
  const meName = o.pro_id === me.id ? (o.pro?.display_name ?? '') : (office ?? o.pro?.display_name ?? '');
  // The request tells of a gas smell, fire, shock or a burst pipe (by its job, a quick answer or the client's words): what to do
  // first stands on the order of both sides until the work starts, not only in the search and the form (O5).
  const risk = beforeWork(o.status) ? requestDanger(o.service_id, o.notes) : null;
  // A free maps link to the address (it opens the phone's maps app), once the visit is confirmed.
  const maps = role === 'pro' && o.address && ['confirmed', 'on_the_way', 'in_progress'].includes(o.status)
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(o.address)}` : null;
  // The arrival time the pro gave ("On my way", "Running late"), until the work starts.
  const eta = o.eta_at && ['confirmed', 'on_the_way'].includes(o.status) && !unclosed ? o.eta_at : null;
  const etaOver = eta != null && new Date(eta).getTime() < Date.now() - 10 * 6e4; // (ten minutes: as the office's board counts it)
  // The technician had set off and could not make it (0109): until something new is said about the visit, that is what its client reads.
  const lastWord = events.filter((e) => ['turned_back', 'tech_kept', 'assigned', 'reassigned', 'swap_accepted', 'office_time', 'rescheduled', 'late', 'status'].includes(e.type)).pop();
  const turned = o.status === 'confirmed' && !unclosed && lastWord?.type === 'turned_back' && lastWord.payload?.told !== false;
  // The work photo the client started from ("Ask for a job like this").
  const refPhoto: any = o.ref_photo_id ? read(await sb.from('pro_photos').select('id, url, title, price').eq('id', o.ref_photo_id).maybeSingle()) : null;
  o.photo = refPhoto; // what the photo costs: tells a price per hour from the price of the job on the photo (lib/order-price)
  const ph = orderPhrase({ ...o, end }, asClient ? 'client' : onJob ? 'pro' : 'office');
  // The job's review: the client always sees their own; the pro and the office see it once it is public (the database decides).
  const REVIEW = 'id, overall, office_score, punctuality, workmanship, cleanliness, communication, pricing, body, updated_once, resolved, publish_at, hidden, hidden_reason, created_at, review_replies(body, created_at, publish_at, office_name)';
  const jobReview: any = o.status === 'done' ? read(await sb.from('reviews').select(REVIEW).eq('booking_id', id).maybeSingle()) : null;
  const myReview: any = role === 'client' ? jobReview : null;
  const reviewed = Boolean(myReview);
  // (somebody who works at the company by now gives its work no stars, 0109)
  const worksHere = asClient && worksAtCompany(me, o.company_id);
  const reply: any = jobReview ? (Array.isArray(jobReview.review_replies) ? jobReview.review_replies[0] : jobReview.review_replies) ?? null : null;
  // The pro of a finished job rates the client here too (the note about the client's review leads to this page). Not one who has closed the
  // account: the marks about them are deleted with it.
  const rated = role === 'pro' && o.status === 'done' && o.pro_id === me.id && o.client_id && !shut
    ? (read(await sb.from('client_ratings').select('payment').eq('booking_id', id).maybeSingle()) as { payment: number | null } | null) : undefined;
  const proFirst = callName(o.pro?.display_name ?? ''); // a business name stays whole
  const canMove = role === 'client' && ['requested', 'confirmed'].includes(o.status) && Boolean(o.pro?.slug) && Boolean(o.starts_at);
  const accepted = (qs ?? []).filter((q: any) => q.status === 'accepted').pop() as any;
  // How long the visit takes (0104): said by the pro, the office or the accepted quote; the calendar keeps all of it. When another visit stood in the way of
  // that, the client reads what they agreed to and is offered the times that hold it; the pro and the office read both lengths (`quoteLong`), as long as none of them has set
  // another one since that yes.
  const takes = o.job_hours === undefined ? agreedLength(o.hours, accepted?.hours, events) : o.job_hours, quoteLong = takes === (o.hours ?? null) ? null : takes, says = asClient ? takes : o.hours;
  const long = says != null ? lengthWords(Number(says), lang) : null;
  // The times for a job the pro already has: a pause of new requests does not close them.
  const pp = role === 'client' && (o.status === 'needs_time' || canMove) && o.pro?.slug ? await getPro(o.pro.slug) : null;
  const slots = pp ? dayViews(pp, tr, 14, { existing: true, hours: takes, own: { at: o.starts_at, hours: o.hours } }) : [];
  const gaps = pp ? jobGaps(pp, takes) : 'none';
  const mineAsPro = role === 'pro' && o.pro_id === me.id;
  const WARRANTY: [number, string][] = [[0, 'No warranty'], [30, '30 days'], [90, '90 days'], [180, '6 months'], [365, '1 year'], [730, '2 years']];
  // the warranty's last day (Bay Area calendar days from the day the work was done, as on My home)
  const warUntil = o.warranty_days && o.done_at ? pacificDayPlus(Number(o.warranty_days), new Date(o.done_at)) : null;
  // What the company's page promises (months), as long as nobody has said a warranty on this job: the row begins with it. It counts once it is saved: which work it is for, the one who does it says.
  const promised = role === 'pro' && o.warranty_days == null ? Number(o.company?.warranty_months) || 0 : 0;
  const war: number = o.warranty_days ?? ({ 1: 30, 3: 90, 6: 180 } as Record<number, number>)[promised] ?? Math.ceil((promised * 365) / 12);
  const fits = long && tr(gaps === 'all' ? 'The job takes about {time}, and days off of the pro fall into it. Agree in the chat on which days they work.'
    : gaps === 'some' ? 'The job takes about {time}. The times below fit all of it, with no day off of the pro in between.' : 'The job takes about {time}. The times below fit all of it.', { time: long });
  const setsLength = (mineAsPro || Boolean(staff)) && ['needs_time', 'requested', 'confirmed', 'on_the_way', 'in_progress'].includes(o.status) && !requestClosing(o) && !visitUnclosed(o);
  const nextVisit = setsLength && quoteLong && o.starts_at ? read(await sb.from('bookings').select('starts_at').eq('pro_id', o.pro_id).gt('starts_at', o.starts_at).lt('starts_at', new Date(visitEndMs(o.starts_at, quoteLong)).toISOString())
    .not('status', 'in', '(done,cancelled)').order('starts_at').limit(1).maybeSingle())?.starts_at ?? null : null;
  // When each step was reached (from the job's record). A price changed later keeps the time of the first yes.
  const lastEv = (t: string, st?: string) => events.filter((e) => e.type === t && (!st || e.payload?.status === st)).pop()?.created_at ?? null;
  const agreedAt = events.find((e) => e.type === 'quote_accepted')?.created_at ?? accepted?.decided_at ?? null, sureAt = [lastEv('status', 'confirmed'), lastEv('assigned')].filter(Boolean).sort().pop() ?? null;
  const { steps, at: step } = orderSteps(o, Boolean(accepted), Boolean(agreedAt && sureAt) && Date.parse(agreedAt!) > Date.parse(sureAt!));
  const again = worksHere ? null : bookAgainHref(o);
  const elsewhere = `/search${o.service_id ? `?svc=${encodeURIComponent(o.service_id)}` : ''}`, work = serviceById(o.service_id ?? '') ?? null;
  const svc = jobWords(accepted?.title || refPhoto?.title || o.own_job || '', lang) || svcName(serviceById(o.service_id ?? ''), lang) || tr('Estimate visit');
  // The pro of this job without a valid CSLB license for it (the one the database checks, 0078): the $1,000 rule
  // stands next to the price, with a warning when the price comes near it.
  // (work begun under a license is brought to its end and billed under it, `work_license`, 0109: a finished job asks for nothing more, and
  // one under way reads what the end of that license means for it; a handyman on a visit of a licensed company reads nothing of it: they do not work alone)
  const coLic = o.company_id && o.company?.status === 'verified' ? cslbNo(o.company.license_no) : null;
  const unlic = role === 'pro' && o.pro_id === me.id && !(coLic && o.pro?.trade === 'handyman') && o.status !== 'cancelled' && !(o.status === 'done' && o.work_license)
    ? read(await sb.rpc('my_job_licensed', { bid: id })) === false : false;
  const begunNo = ['in_progress', 'done'].includes(o.status) ? cslbNo(o.work_license) : null;
  // The license this job needs ended, or its new number is still being checked: nobody can set off for it now (0112), and all sides of the job read that.
  const noLic = !watch && Boolean(o.pro_id) && !unclosed && ['needs_time', 'requested', 'confirmed', 'on_the_way'].includes(o.status) ? read(await sb.rpc('license_missing', { b_id: id })) === true : false;
  // Where the client is sent to another pro: with nobody else who takes such jobs that list would only name the same one, and the alert about new pros stands here instead.
  const anyone = asClient && (noLic || (requestClosing(o) ? !o.quote_id : silent) || o.status === 'cancelled') ? await anybodyElse(work, { pro: o.pro_id, company: o.company_id }) : 'yes', alone = anyone !== 'yes';
  const away = alone ? null : <Link href={elsewhere}>{tr('Find another pro')} →</Link>, city = alone ? (await getLoc()).city : null, forWhat = [tr(work ? TRADES[work.trade].name : 'All trades'), city].filter(Boolean).join(' · ');
  const watching = alone && ((read(await sb.from('saved_searches').select('trade, city').eq('user_id', me.id).limit(20)) ?? []) as { trade: string | null; city: string | null }[]).some((a) => a.trade === (work?.trade ?? null) && a.city === city), mute = watching && await notesOff(me.id, 'newpros');
  // The job's price only when somebody named it: an accepted quote, or the pro's own price (their list or their photo). The
  // usual price of the area, kept with a request for the license rule, is nobody's price and is not shown (0090).
  const est = namedPrice(o); const kind = accepted ? 'agreed' : priceKind(o); 
  const priceLabel = kind === 'agreed' ? 'Agreed price' : kind === 'shown' ? (role === 'client' ? 'Price shown when you asked' : 'Price the client saw when asking') : mineAsPro ? 'Your price' : o.company_id ? 'Technician’s price' : 'Pro’s price';
  const unit = ownUnit(o);
  const waits = quoteWaits(qs as any[], pacificToday()); const noPrice = noPriceWords(o, role === 'client' ? 'client' : mineAsPro ? 'pro' : 'office', waits, unclosed);
  // "Start work" on a job whose price is not agreed yet, and "Job done" while a quote has no answer, ask the pro first (F4).
  const askBefore = (to: string) => (mineAsPro ? stepAsk(to, o, waits, est != null && kind !== 'agreed' ? `${usdShort(est)}${unit ? ` ${tr(unit)}` : ''}` : null, tr, Number(o.urgent_fee) > 0 ? `+${usdShort(Number(o.urgent_fee))}` : null) : null);
  // Photos of the client's home (0103): shown on the pro's page only after the client's yes, photo by photo: `agreed` is the yes to
  // this very one (0109); one added later waits for a new question. Those of a technician who had this visit before stand apart: nobody asks about them.
  const allPics = ourShots((photos ?? []) as { id: string; pro_id: string; url: string; kind: string; public: boolean | null; agreed: boolean; created_at: string }[]), shown = ourPhotos(o.photos);
  const pics = allPics.filter((p) => p.pro_id === o.pro_id), prior = allPics.filter((p) => p.pro_id !== o.pro_id); const okPics = pics.filter((p) => p.agreed).length;
  const consent = { asked: (o.photos_asked_at ?? null) as string | null, ok: (o.photos_ok ?? null) as boolean | null, answered: (o.photos_answered_at ?? null) as string | null };
  const photosWait = Boolean(consent.asked && (!consent.answered || new Date(consent.answered) < new Date(consent.asked)));
  const bills = role === 'pro' && mayBill(me, o) && ['in_progress', 'done'].includes(o.status); // (who may write a bill for it now)
  // The pro's own work on the job (photos, parts): it lives here, on the job's page, from the confirmed visit on.
  const myWork = role === 'pro' && o.pro_id === me.id && ['confirmed', 'on_the_way', 'in_progress', 'done'].includes(o.status);
  const parts = myWork ? read(await sb.from('job_parts').select('id, brand, part_no, name, photo_url').eq('pro_id', me.id).eq('booking_id', id).order('id')) : [];
  // The client's side of the job: the pro as a small card (photo, full name, rating, license, ♥ Save), what was installed,
  // and the chat (with the company office for a company job when there is no chat with the technician).
  // (a technician who has left the company since: the questions of the client about this job go to its office)
  const techGone = asClient && Boolean(o.company_id && o.pro) && o.pro.company_id !== o.company_id && !['on_the_way', 'in_progress'].includes(o.status);
  const [statRes, partsRes, coConvRes, saves] = asClient ? await Promise.all([
    o.pro_id ? sb.from('pro_stats').select('rating, reviews, counted').eq('pro_id', o.pro_id).maybeSingle() : Promise.resolve({ data: null }),
    ['in_progress', 'done'].includes(o.status) ? sb.from('job_parts').select('id, brand, part_no, name').eq('booking_id', id).order('id') : Promise.resolve({ data: [] }),
    (!conv?.id || techGone) && o.company_id ? sb.from('conversations').select('id').eq('client_id', o.client_id).eq('company_id', o.company_id).is('pro_id', null).is('peer_id', null).maybeSingle() : Promise.resolve({ data: null }),
    o.pro ? mySaves() : Promise.resolve(new Map<string, 'saved' | 'hidden'>()),
  ]) : [{ data: null }, { data: [] }, { data: null }, new Map<string, 'saved' | 'hidden'>()];
  // (an owner who takes no visits any more is still of the company, and may show the photos)
  const picsOver = techGone && pics.length > 0 && !extra(await sb.from('company_members').select('profile_id').eq('company_id', o.company_id).eq('profile_id', o.pro_id).limit(1))?.length, picsAsked = photosWait && !picsOver;
  // A colleague who comes along (0097): the client sees who, once they said yes; the pro of an own visit sees every invite
  // of it, and may ask one while the visit is ahead (with a contractor license; a company's visit is its office's to staff).
  const ownVisit = mineAsPro && !o.company_id && ['confirmed', 'on_the_way', 'in_progress'].includes(o.status) && inviteDayOpen(o.starts_at);
  const [helpers, invites, bring] = await Promise.all([asClient && o.pro_id && !['cancelled', 'assigning', 'needs_time'].includes(o.status) ? visitHelpers(id) : Promise.resolve([]),
    mineAsPro && !o.company_id ? invitesOfVisit(id) : Promise.resolve([]), ownVisit ? mayInvite(me.id) : Promise.resolve(null)]);
  const stat = read<any>(statRes); const clientParts = read<any[] | null>(partsRes) ?? [];
  const officeChat: string | null = staff && !conv?.id ? read(await sb.from('conversations').select('id').eq('client_id', o.client_id).eq('company_id', o.company_id).is('pro_id', null).is('peer_id', null).maybeSingle())?.id ?? null : null;
  const chatId: string | null = (techGone ? null : conv?.id) ?? read<any>(coConvRes)?.id ?? officeChat;
  // No chat yet (a booking made straight from the form opens none): the client can still write from here.
  // (work under way of a company whose page was stopped meanwhile: its office is not to be reached, the technician at the job is)
  const chatTo: Record<string, string> | null = chatId || !asClient ? null
    : o.company_id && o.company?.slug ? { company: o.company.slug } : o.pro?.slug && (!o.company_id || ['on_the_way', 'in_progress'].includes(o.status)) ? { pro: o.pro.slug } : null;
  const chatName = chatTo?.company ? office ?? who : who, toOffice = Boolean(o.company_id) && !['on_the_way', 'in_progress'].includes(o.status); // (whose chat the job's client opens, open_job_chat)
  // The license the job is done under, the one its bill names: the one the work was begun under (kept with the job, 0109), else today's
  // (license_now: a company job's checked company license, or the pro's own checked one, and none for a handyman, 0078). Nobody is on the job
  // yet: the company's. Nothing is said when a licensed company sent its handyman, nor of a company that cannot be read here any more (NovaFides
  // stopped its page): that is not one without a license.
  const proLic = begunNo ?? (o.pro_id ? cslbNo(o.license_now) : coLic), licOfCo = begunNo && o.pro ? Boolean(o.company_id) && begunNo !== cslbNo(o.pro.license_no) : Boolean(coLic) && proLic === coLic;
  const licKnown = Boolean(proLic) || (!coLic && (!o.company_id || ['verified', 'pending'].includes(o.company?.status)));
  const licState = (proLic ? 'verified' : o.company_id && o.company?.status === 'pending' ? 'pending' : ['pending', 'expired'].includes(o.pro?.license_status) ? o.pro.license_status : 'none') as 'verified' | 'pending' | 'expired' | 'none';
  const rep = stat ? { rating: stat.rating != null ? Number(stat.rating) : null, reviewCount: Number(stat.reviews ?? 0), counted: stat.counted != null ? Number(stat.counted) : undefined } : null;
  // What holds the job open (as auto_confirm_done counts it): the client's own report, or the pro's, but not the pro's private
  // one about behavior, which the client is not shown.
  const openMine = (problems ?? []).some((p: any) => p.status === 'open' && p.reporter_id === o.client_id);
  const openTheirs = (problems ?? []).some((p: any) => p.status === 'open' && p.reporter_id !== o.client_id && p.kind !== 'behavior');
  const bookAgain = asClient && o.status === 'done' ? again : null;
  // The time of each step, shown under the ones that are done.
  const stepAt: Record<string, string | null> = { 'Request sent': o.created_at ?? null, 'Price agreed': agreedAt, 'Time picked': lastEv('time_set'),
    'Visit confirmed': sureAt, 'Work done': o.done_at ?? lastEv('status', 'done'), 'Client confirmed': o.client_confirmed_at ?? null };
  // How a cancelled order ended, in one sentence: who did it (read from the order's record), and when.
  const offBy = !off?.actor_id ? null : off.actor_id === me.id ? 'me' : off.actor_id === o.client_id ? 'client' : o.company_id && off.actor_id !== o.pro_id ? 'office' : 'pro';
  const offName = offBy === 'office' ? office ?? tr('The office') : who; const offAt = off ? dateLabel(off.created_at, lang) : '';
  const endWords = off && end === 'stopped' ? tr(asClient ? 'NovaFides closed this visit on {date}: {name} could not take jobs then. Nothing is booked.' : 'NovaFides closed this visit on {date}: the page of {name} was stopped. The client was told.', { name: (o.company_id ? office : null) ?? who, date: offAt })
    : !off || !offBy ? tr('This order was cancelled.')
    : end === 'undone' ? tr(offBy === 'me' ? 'You closed this job on {date}: the work was not done.' : '{name} closed this job on {date}: the work was not done.', { name: offName, date: offAt })
    : end === 'missed' ? tr(offBy === 'me' ? 'You closed this visit on {date}: it did not take place.' : offBy === 'client' ? 'The client closed this visit on {date}: it did not take place.' : '{name} closed this visit on {date}: it did not take place.', { name: offName, date: offAt })
    : end === 'declined' ? tr(offBy === 'me' ? 'You declined this request on {date}.' : '{name} declined this request on {date}. Nothing is booked.', { name: offName, date: offAt })
    : tr(offBy === 'me' ? 'You cancelled this order on {date}.' : offBy === 'client' ? 'The client cancelled this order on {date}.' : '{name} cancelled this order on {date}.', { name: offName, date: offAt });
  // Closed by the pro or the office as not done, as a visit that did not take place, or after its hour: the client has the last word for 30 days (O3, 0109).
  const sayUntil = shut ? null : doneUntil(o, end, off);
  // A started job with a sent or paid bill is not closed as "not done" (0109): the reason stands where the button would be.
  const billed = (invs ?? []).filter((v: any) => ['sent', 'paid'].includes(v.status) && Number(v.total) > 0).sort((a: any, b: any) => Number(b.status === 'paid') - Number(a.status === 'paid'))[0];
  // Who runs the office reads what is asked of it, also when they are the technician of this very visit: nobody is told otherwise.
  const proInOffice = o.company_id && o.pro_id && (asClient || reqs.length > 0) ? Boolean(read(await sb.from('company_members').select('role').eq('company_id', o.company_id)
    .eq('profile_id', o.pro_id).in('role', ['owner', 'manager']).limit(1).maybeSingle())) : false;
  // The chat of a job that is over: its pro or its office can still open one for 30 days (0109), unless the page was stopped or nobody would read it.
  const over30 = ['done', 'cancelled'].includes(o.status); const closedAt = o.status === 'done' ? o.done_at ?? o.created_at : events.filter((e) => ['status', 'expired'].includes(e.type)).pop()?.created_at ?? o.created_at;
  const mayWrite = !over30 || (lately(closedAt) && o.client_name !== 'Former client' && !(o.status === 'cancelled' && (o.company_id ? o.company : o.pro)?.status === 'suspended'));
  // The technician of a company opens the job's own chat while the visit is confirmed and under way; the client of its other visits writes to the office.
  const proChat = mineAsPro && !noPrice && mayWrite && (o.company_id ? ['confirmed', 'on_the_way', 'in_progress'].includes(o.status) : true);
  const chatHere = !shut && Boolean(chatId || chatTo || proChat || (staff && mayWrite)); // (a chat of this job that this side can write in, or open)
  // A time taken in the pro's own calendar meets this request: said before the yes, and theirs to decide (P-S23).
  const busy = (mineAsPro || Boolean(staff)) && o.status === 'requested' && o.starts_at && o.pro_id && !requestClosing(o) ? read(await sb.from('pro_busy').select('starts_at, ends_at').eq('pro_id', o.pro_id).eq('from_invite', false)
    .lt('starts_at', new Date(visitEndMs(o.starts_at, o.hours)).toISOString()).gt('ends_at', o.starts_at).order('starts_at').limit(1).maybeSingle()) : null;
  // A job of several days over a day off of the weekly hours: said before the yes too. (The client is offered such a start only when no other fits, or wrote it from an old page.)
  const rest = (mineAsPro || Boolean(staff)) && o.status === 'requested' && o.starts_at && o.pro_id && !requestClosing(o) && visitDays(takes) > 1
    ? restDays(o.starts_at, takes, (read(await sb.from('availability_rules').select('weekday').eq('pro_id', o.pro_id)) ?? []).map((x: any) => Number(x.weekday))) : [];
  // What the 5 days without an answer were counted from (auto_confirm_done, O18): the client reads it about themselves.
  const told = (problems ?? []).filter((p: any) => p.kind !== 'behavior' || p.reporter_id === o.client_id), teamLast = told.some((p: any) => p.resolved_at && o.done_at && new Date(p.resolved_at) > new Date(o.done_at));
  const itself = teamLast ? 'Confirmed by itself: 5 days passed after the NovaFides team answered the problem report.'
    : asClient ? (told.length ? 'Confirmed by itself: 5 days passed without your answer.' : 'Confirmed by itself: 5 days passed without your answer, and no problem was reported.')
    : told.length ? 'Confirmed by itself: the client did not answer for 5 days.' : 'Confirmed by itself: the client did not answer for 5 days and no problem was reported.';
  const listName = current === 'company' ? 'Jobs' : current === 'pro' ? 'Requests' : 'Orders'; // the list behind the first link is called so in the menu too
  // The client's own phone, given with the request: the pro reads it once the visit is confirmed (then it is in the request).
  // None given: the one of their account, which the pro reads in its place.
  const inNotes = phoneOfNotes(o.notes), phoneShown = asClient && Boolean(inNotes.tel), theirWords = phoneShown ? inNotes.text : String(o.notes ?? ''); // (the client's own phone is a line of its own, which says whose it is)
  const myPhone = phoneShown ? inNotes.telText : asClient && !['done', 'cancelled'].includes(o.status) ? String(addr?.phone || o.client?.phone || '').trim() : '';
  const clientLine = [o.pro || (o.pro_name && o.company_id) ? '' : o.pro_name ? `${tr('Your pro')}: ${o.pro_name}` : office && !['assigning', 'requested'].includes(o.status) ? `${tr('Company')}: ${office}` : '', o.starts_at ? slotLabel(o.starts_at, tr).join(' · ') : '', long && o.status !== 'cancelled' ? tr('about {time}', { time: long }) : '', fullAddr].filter(Boolean).join(' · ');
  // beside a price for an hour or a piece: the pro's smallest job, as it was at the request (0109; an older order did not keep it)
  const least = Number((o.price_whole == null ? o.pro?.min_job : o.least_job) ?? 0);
  // what this page shows about the visit, sent along with a "no": an old page never cancels what has gone on meanwhile (0109)
  const seen = { status: o.status as string, start: o.starts_at as string | null, pro: o.pro_id as string | null };
  const next: Record<string, [string, string]> = { requested: ['confirmed', 'Confirm visit'], confirmed: ['on_the_way', 'On my way'], on_the_way: ['in_progress', 'Start work'], in_progress: ['done', 'Job done'] };
  // Opening the order reads its notifications ("#rate" and other parts of this page too), as opening a chat does, once all of it is here.
  await notesSeen(sb, page, unread);
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href={current === 'company' ? '/business' : '/orders'}>{tr(listName)}</Link></div>
      {o.status === 'cancelled' && role === 'pro' && <DropKept id={id} />}
      {sent && o.status === 'assigning' && <NextSteps tr={tr} now={1} steps={['Request sent', 'The office picks a technician', 'The technician comes; you agree on the price in a quote before work']} />}
      {sent && o.status === 'requested' && <NextSteps tr={tr} now={1} steps={['Request sent', 'The pro confirms the time', 'The pro comes; you agree on the price in a quote before work']} />}
      {/* The first send had arrived, only its answer had not; what the client changed before the next one is not in this order. */}
      {sent === 'was' && asClient && <div className="note" role="status" style={{ marginBottom: 12 }}>⚠ {tr('This request had already arrived the first time you pressed Send. What you changed in the form after that was not sent: check the time, the address, your words and the photos here. If something has to be different, write in the chat, or cancel this request and send a new one.')}</div>}
      {sent === 'was' && asClient && not && <LaterWords order={id} not={String(not).split('.')} photos={(o.photos ?? []) as string[]} told={!['requested', 'assigning', 'needs_time', 'cancelled'].includes(o.status)} />}
      {sent && sent !== 'was' && ['requested', 'assigning'].includes(o.status) && <div className="note" style={{ marginBottom: 12 }}>✓ {tr(o.status === 'assigning' ? 'Request sent. The office picks a technician; you will see who is coming here.' : 'Request sent. This is not a confirmed visit yet: the pro confirms the time and you get a notification.')}</div>}
      {sent && sent !== 'was' && asClient && o.status === 'confirmed' && <div className="note" role="status" style={{ marginBottom: 12 }}>✓ {tr('Your request has arrived, and the visit is confirmed already.')}</div>}
      <h1 className="pt" style={{ marginBottom: 4 }}>{svc}</h1>
      {risk && asClient && (risk === 'gas' ? <GasAlert t={tr} compact more="book" /> : <DangerNote t={tr} kind={risk} compact />)}
      {risk && (onJob || staff) && <div className="note danger-pro" role="note" style={{ marginBottom: 12 }}>⚠ {tr(risk === 'gas' ? 'This request sounds like a possible gas leak. Tell the client first: leave the house, call 911, then PG&E at 1-800-743-5000. The repair comes after that.'
        : risk === 'elec' ? 'This request sounds like a fire or shock risk. Tell the client first: with smoke or flames leave the house and call 911; if it is safe, switch off that circuit.'
        : 'This request sounds like spreading water. Tell the client first: close the main water valve and keep away from wet outlets.')}</div>}
      {asClient && o.pro && <div className="card opro">
        <Link href={`/pro/${o.pro.slug}`} className="opro-ava" aria-hidden tabIndex={-1}><Figure name={o.pro.display_name} accent={o.pro.accent ?? '#B57A50'} photo={o.pro.photo_url} /></Link>
        <span className="opro-t"><span className="mu xs">{tr(o.company_id ? 'Your technician' : 'Your pro')}{o.company_id && office ? ` · ${office}` : ''}{o.chosen_by === 'office' ? ` · ${tr('assigned by the office')}` : ''}</span>
          <Link href={`/pro/${o.pro.slug}`}><b>{o.pro.display_name}</b></Link>
          <span className="opro-meta">{rep && showStars(rep) ? <span className="sm">★ {rep.rating!.toFixed(1)} <span className="mu xs">· {nForm(rep.reviewCount, lang, FORMS.reviewsN)}</span></span>
            : <span className="mu xs">{rep && rep.reviewCount > 0 ? nForm(rep.reviewCount, lang, FORMS.reviewsN) : tr('No reviews yet')}</span>}
            {licKnown && <LicenseTag license={proLic} state={licState} company={licOfCo} tr={tr} className="lic-tag xs" />}</span></span>
        {o.status === 'done' && <span className="opro-save noprint"><SaveButton proId={o.pro.id} initial={saves.get(o.pro.id) ?? null} count={0} compact /></span>}
      </div>}
      {helpers.length > 0 && <div className="card opro-also">
        <b className="sm">🤝 {tr(o.status === 'done' ? (helpers.length > 1 ? 'Colleagues came along' : 'A colleague came along') : helpers.length > 1 ? 'Colleagues come along' : 'A colleague comes along')}</b>
        {helpers.map(({ f }) => <span key={f.id} className="sm"><Link href={`/pro/${f.slug}`}><b>{f.name}</b></Link> · {tr(tradeLabel({ trade: f.trade as Trade, customTrade: f.customTrade }))} <LicenseTag license={f.license} state={f.state} company={f.company} tr={tr} className="lic-tag xs" /></span>)}
        <span className="mu xs">{tr(o.status === 'done' ? 'Your pro asked for this help.' : o.status === 'requested' ? 'Your pro asked for this help. The helper knows the day and the job, and gets the address when the pro confirms the visit.' : 'Your pro asked for this help. The helper knows the day, the address and the job.')}</span>
      </div>}
      {/* only the page of the technician was stopped: the company does the job, under the license the work was begun under */}
      {asClient && !o.pro && o.pro_name && o.company_id && <div className="card opro opro-wait">
        <span className="opro-t"><span className="mu xs">{tr('Your technician')}{office ? ` · ${office}` : ''}{o.chosen_by === 'office' ? ` · ${tr('assigned by the office')}` : ''}</span><b>{o.pro_name}</b>
          {proLic && <span className="opro-meta"><LicenseTag license={proLic} company={licOfCo} tr={tr} className="lic-tag xs" /></span>}</span>
      </div>}
      {/* a company's order before the office picks the technician: who is coming shows here later */}
      {asClient && !o.pro && o.company_id && ['assigning', 'requested'].includes(o.status) && <div className="card opro opro-wait">
        <span className="opro-t"><span className="mu xs">{tr('Your technician')}{office ? ` · ${office}` : ''}</span>
          <span className="sm">{tr('The office will assign a technician. You will see who is coming here.')}</span></span>
      </div>}
      <div className="mu sm">{asClient ? clientLine : <>{tr('Client')}{clientName && <>: <b>{clientName}</b></>}
        {o.starts_at && ` · ${slotLabel(o.starts_at, tr).join(' · ')}`}{long && o.status !== 'cancelled' && ` · ${tr('about {time}', { time: long })}`}
        {o.address && o.status !== 'cancelled' ? ` · ${o.address}${PRE.includes(o.status) ? ` (${tr('area: the exact address after you confirm')})` : ''}` : ''}
        {onJob && o.company_id && o.chosen_by === 'office' ? ` · ${tr('assigned by the office')}` : ''}</>}
        {!o.starts_at && o.day_pref && o.status === 'assigning' && <> · {tr('Preferred')}: {staff ? wishedDay(o, tr, lang) : prefLabel(o.day_pref, o.created_at, tr)}</>}</div>
      {officeView && (o.pro || o.pro_name) && <div className="mu sm">{tr('Technician')}: {o.pro ? <Link href={`/pro/${o.pro.slug}`}><b>{o.pro.display_name}</b></Link> : <b>{o.pro_name}</b>} · {tr(o.chosen_by === 'client' ? 'chosen by the client: a change needs their OK' : 'assigned by the office')}</div>}
      {marks && marks.jobs > 0 && <div className="mu sm" id="client-marks">⭐ {tr('Marks from other pros')} ({nForm(marks.jobs, lang, FORMS.ratings)}): {[[marks.agreements, 'Kept agreements'], [marks.access, 'Access to the job'], [marks.payment, 'Paid on time']].filter(([v]) => v != null)
        .map(([v, l]) => `${tr(String(l))} ${Number(v).toFixed(1)}`).join(' · ')}</div>}
      {watch && <div className="note" style={{ marginTop: 10 }}>👁 {tr('You see this order as the NovaFides team. Only the client and the pro change it.')} <Link href="/admin#problems">{tr('Problems on orders')}</Link></div>}

      <div className="card" style={{ padding: 18, marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* (said when a step has changed it: the button of that step is gone then) */}
        <span className={`ostatus ${ph.tone}`} role="status">{tr(ph.text)}</span>
        {shut && !watch && <div className="note" role="note" style={{ margin: 0 }}>{tr('This client closed the account, so nobody reads this order on NovaFides any more. It stays here for your records.')}</div>}
        {staff && reqs.map((r) => <div key={r.id} className="note office-ask" role="status" style={{ margin: 0 }}>
          <b>{r.kind === 'cant_make' ? tr(visitPassed(o, 0, new Date(r.created_at).getTime()) ? '{name} says this visit did not take place' : '{name} can’t make it to this visit', { name: whoSaid(r) }) : tr('{name} asks for another technician', { name: clientName || tr('The client') })}</b>
          <span className="mu xs"> · {inlineSlot(r.created_at, tr, lang)}</span>
          {r.note && <div className="sm" lang={textLang(r.note)}>{tr('“{q}”', { q: r.note })}</div>}
          {r.kind === 'cant_make' && (turned || (!o.pro_id && events.some((e) => e.type === 'turned_back' && e.payload?.told !== false && Date.parse(e.created_at) >= Date.parse(r.created_at)))) && <div className="sm">{tr('The client knows that {name} turned back, and waits for word from your office.', { name: whoSaid(r) })}</div>}
          <div className="chips" style={{ marginTop: 8 }}>
            <Link className="btn sm" href={assignHref}>{tr(['on_the_way', 'in_progress'].includes(o.status) || requestClosing(o) ? 'Open the office' : 'Give it to another technician')}</Link>
            {/* (somebody who is not on this visit any more cannot be kept on it) */}
            {o.pro_id && (r.kind === 'other_tech' || r.author_id === o.pro_id) && <ActionForm action={closeOfficeRequest}><input type="hidden" name="req" value={r.id} /><input type="hidden" name="back" value={`/orders/${id}`} />
              <button className="btn ghost sm">{tr('Keep the technician')}</button></ActionForm>}
          </div>
          <span className="mu xs">{tr(['on_the_way', 'in_progress'].includes(o.status) ? 'The visit is under way: the technician cannot be changed now.' : r.kind === 'cant_make' ? 'Or cancel the visit below. The client does not see this note.' : proInOffice ? 'Or cancel the visit below.' : 'Or cancel the visit below. The technician does not see this note.')}</span>
        </div>)}
        {left && <div className="note" role="note" style={{ margin: 0 }}>{tr('You are no longer on the {company} team. This visit stays yours until it is done: after “Job done” its page closes for you, and the office makes the bill.', { company: office ?? tr('the company') })}</div>}
        {asClient && turned && <div className="note" role="status" style={{ margin: 0 }}>{tr('{a} is not on the way to you any more. The office of {b} will write to you about the visit.', { a: who, b: office ?? tr('the company') })}</div>}
        {/* the office asks to change the technician the client chose: the note about it opens this page (also by email) */}
        {role === 'client' && o.proposed && swapWaiting(o) && <div id="technician-change" className="note" style={{ margin: 0, scrollMarginTop: 90 }}>
          {tr('{company} asks to change your technician to', { company: office ?? tr('The office') })} <Link href={`/pro/${o.proposed.slug}`}><b>{o.proposed.display_name}</b></Link>.
          {/* every technician has prices of their own: the number the client saw is not the new one's */}
          {est != null && kind !== 'agreed' && <div className="mu sm">{tr('Every technician sets their own prices: you agree on this one’s price in a quote before work starts.')}</div>}
          <div className="chips" style={{ marginTop: 8 }}>
            {/* the technician shown here goes along: if the office proposed someone else meanwhile, the answer is not theirs */}
            <Press action={answerSwap}><input type="hidden" name="id" value={id} /><input type="hidden" name="shown" value={o.proposed.id} /><input type="hidden" name="back" value={`/orders/${id}`} /><input type="hidden" name="stays" value={o.pro_id ?? ''} /><input type="hidden" name="accept" value="1" /><button className="btn sm">{tr('Accept')}</button></Press>
            <Press action={answerSwap}><input type="hidden" name="id" value={id} /><input type="hidden" name="shown" value={o.proposed.id} /><input type="hidden" name="back" value={`/orders/${id}`} /><input type="hidden" name="stays" value={o.pro_id ?? ''} /><input type="hidden" name="accept" value="0" /><button className="btn ghost sm">{tr('Keep my pro')}</button></Press>
          </div></div>}
        {/* the steps in words, the current one marked for screen readers too */}
        {o.status !== 'cancelled' && o.status !== 'assigning' && <ol className="steps" aria-label={tr('Job steps')}>{steps.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
          {i < step ? '✓ ' : ''}{tr(s)}{i === step && <span className="sr-only"> ({tr('next: not done yet')})</span>}{i < step && stepAt[s] && <span className="step-at">{slotLabel(stepAt[s]!, tr).join(' ')}</span>}</li>)}</ol>}
        {eta && <div className="note eta-line" role="status" style={{ margin: 0 }}>🚗 {role === 'client'
          ? tr(etaOver ? '{name} was expected around {time}, and that time has passed. If nobody is there yet, call or write in the chat.' : '{name} arrives around {time}.', { name: who, time: inlineSlot(eta, tr, lang) })
          : officeView ? tr('The client was told that {name} arrives around {time}.', { name: who, time: inlineSlot(eta, tr, lang) })
          : tr('The client was told you arrive around {time}.', { time: inlineSlot(eta, tr, lang) })}{etaOver && role !== 'client' ? ` ${tr(officeView ? 'That time has passed.' : 'That time has passed: tell the client a new one with “Running late”.')}` : ''}</div>}
        {onJob && !o.company_id && o.status === 'requested' && !o.quote_id && <div className="mu sm">✓ {tr('This request was sent only to you, not to other pros. It is free: there is no fee for it.')}</div>}
        {est != null && !expired && <div className="sm">{tr(priceLabel)}: <b className="num" style={{ fontSize: 22 }}>{kind !== 'agreed' && priceFrom(o) && !unit && <small className="mu sm">{tr('from')} </small>}{kind === 'agreed' ? usd(est) : usdShort(est)}{kind !== 'agreed' && unit && <small className="mu sm"> {tr(unit)}</small>}</b>{kind !== 'agreed' && unit && least > est && <span className="mu xs"> · {tr('smallest job {sum}', { sum: usdShort(least) })}</span>}{kind === 'own' && beforeWork(o.status) && !unclosed && <span className="mu xs"> · {tr('agree on the final price in a quote before work starts')}</span>}{kind === 'own' && asClient && o.status === 'in_progress' && !waits && <span className="mu xs"> · {tr('no quote is agreed yet: ask the pro for one')}</span>}
          {accepted && o.status !== 'cancelled' && (Number(o.trip_fee) > 0 || Number(o.urgent_fee) > 0) && <span className="mu xs" style={{ display: 'block' }}>{[Number(o.trip_fee) > 0 && tr('The visit fee ({fee}) is part of this price, not on top of it.', { fee: usdShort(Number(o.trip_fee)) }),
            Number(o.urgent_fee) > 0 && tr(Number(o.trip_fee) > 0 ? 'The urgent visit fee ({fee}) is part of the agreed price too, not on top of it.' : 'The urgent visit fee ({fee}) is part of this price, not on top of it.', { fee: `+${usdShort(Number(o.urgent_fee))}` })].filter(Boolean).join(' ')}</span>}</div>}
        {/* what the booking page named beside the price, kept with the job (0102); a quote has its own total */}
        {!accepted && o.status !== 'cancelled' && (o.trip_fee != null || o.urgent_fee != null) && <div className="sm fees">
          {o.trip_fee != null && <span>{Number(o.trip_fee) > 0 ? <>{tr('Visit fee')}: <b className="num">{usdShort(Number(o.trip_fee))}</b> <span className="mu xs">· {tr(role === 'client' ? 'credited if you hire' : 'credited if the client hires')}</span></> : tr('No visit fee.')}</span>}
          {o.urgent_fee != null && <span>{o.trip_fee != null ? ' · ' : ''}{tr('Urgent visit')}: <b className="num">+{usdShort(Number(o.urgent_fee))}</b></span>}</div>}
        {/* a company is asked without a fee named anywhere: said to both, before anybody comes */}
        {!accepted && o.company_id && o.chosen_by === 'office' && o.trip_fee == null && beforeWork(o.status) && !unclosed && (asClient || staff) && <div className="mu xs fee-none">{tr(asClient ? 'Visit fee: the company has not named one. Ask the office before the visit.'
          : 'Visit fee: the client was not told one. If you charge it, write to the client before the visit.')}</div>}
        {/* nobody named a price: the client reads where it comes from, the pro that a quote is due. It goes out in the chat with
            the client: the one they have, or the pro opens it here (0091). The technician of a company opens it once the visit is
            confirmed (0103); until then the client writes to the office. */}
        {noPrice && <div className="sm">{tr(noPrice)}{waits && <> <a href="#quote">{tr('See the quote')} ↓</a></>}{mineAsPro && !waits && (conv?.id ? <> <Link href={`/messages/${conv.id}?job=${id}`}>{tr('Open the chat')} →</Link></>
          : o.company_id && PRE.includes(o.status) ? <span className="mu xs" style={{ display: 'block' }}>{tr('A quote goes out in the chat with the client. The chat opens here once the visit is confirmed; until then the client writes to {office}.', { office: office ?? tr('the office') })}</span>
          : <div style={{ marginTop: 8 }}><Press action={openJobChat} nav><input type="hidden" name="id" value={id} />
              <button className="btn ghost sm" style={{ minHeight: 44 }}>{tr('Open the chat')}</button></Press></div>)}</div>}
        {noLic && <div className="note lic-miss" role="note" style={{ margin: 0 }}>{asClient
          ? <>{tr(alone ? 'This job needs a contractor license, and {name} has no confirmed one now, so the work cannot start. Ask them about it.' : 'This job needs a contractor license, and {name} has no confirmed one now, so the work cannot start. Ask them about it, or pick another pro.', { name: o.company_id ? office ?? who : who })} {away}</>
          : o.company_id ? <>{tr('This job needs a contractor license, and {company} has no confirmed one now, so the visit cannot start.', { company: office ?? tr('the company') })}{staff && <> <Link href="/business/profile">{tr('Check the license number')} →</Link></>}</>
          : o.pro?.trade === 'handyman' ? tr('This job needs a contractor license, and handyman work goes without one, so the visit cannot start. Write to the client, or cancel the job.')
          : <>{tr(o.pro?.company_id ? 'This job is your own, so the license of your company does not cover it. It needs a contractor license, and you have no confirmed one of your own now, so the visit cannot start. Send your own number, or write to the client.'
            : 'This job needs a contractor license, and you have no confirmed one now, so the visit cannot start. Send an active number, or write to the client.')} <Link href="/account/profile#license">{tr('Check the license number')} →</Link></>}</div>}
        {unlic && !noLic && <div className="note lic-rule" style={{ margin: 0 }}>{begunNo
          ? tr('The license this work began under (CSLB #{no}) is not active now. What was agreed before can still be billed. A new price of $1,000 or more needs an active license.', { no: begunNo })
          : <>{tr('No valid CSLB license for this job: it must stay under $1,000 total (labor and materials), with no permit, and you work alone.')}
          {est != null && est >= 800 && <> <b>{tr(est >= 1000 ? 'This price is $1,000 or more: the job needs a license.' : 'This price is close to $1,000: if labor and materials reach $1,000, the job needs a license.')}</b></>}</>}</div>}
        {o.status === 'requested' && o.starts_at && !watch && !requestClosing(o) && <span className="mu xs">{tr(o.quote_id ? (role === 'client' ? 'If {name} does not confirm by {time}, the price you agreed on stays and you pick another time.' : 'Confirm by {time}, or the client picks another time. The agreed price stays.')
          : role === 'client' ? 'If {name} does not confirm by {time}, the request closes by itself and you get a notification.' : 'Confirm by {time}, or the request closes by itself and the client gets a notification.', { name: who, time: inlineSlot(new Date(new Date(o.starts_at).getTime() - 36e5).toISOString(), tr, lang) })}</span>}
        {/* the last hour before a visit nobody confirmed: it can no longer be confirmed, and the client reads what comes next */}
        {role === 'client' && requestClosing(o) && <div className="note" style={{ margin: 0 }}>{tr(o.quote_id ? 'Less than an hour is left, and {name} has not confirmed the visit. The price you agreed on stays: in a few minutes you can pick another time here.'
          : 'Less than an hour is left, and {name} has not confirmed the visit. In a few minutes the request closes by itself and you get a notification.', { name: who })} {!o.quote_id && away}</div>}
        {role === 'client' && silent && !requestClosing(o) && <div className="note" style={{ margin: 0 }}>{tr(alone ? '{name} has not answered for a day. You can wait, write in the chat, or cancel this request.' : '{name} has not answered for a day. You can wait, write in the chat, or cancel this request and book another pro.', { name: o.status === 'assigning' ? office ?? who : who })} {away}</div>}
        {late && <div className="note" role="status" style={{ margin: 0 }}>{late === 'kept'
          ? tr(role === 'client' ? '{name} did not confirm the visit in time. The price you agreed on stays: pick another time below.' : 'This visit was not confirmed in time. The agreed price stays, and the client picks another time.', { name: who })
          : role === 'client' ? tr('{name} did not find a technician for your time. The office will offer another time. You can also cancel the visit.', { name: office ?? tr('The office') })
          : <>{tr('No technician was assigned in time.')} {staff && <Link href={assignHref}>{tr('Offer another time or close the request')} →</Link>}</>}</div>}
        {/* how it ended: who said no and when, and where to go from here */}
        {o.status === 'cancelled' && <div className="note" id="ended" style={{ margin: 0 }}>{expired
          ? tr(role === 'client' ? '{name} did not confirm in time, so the request closed. Nothing is booked.' : 'This request closed: it was not confirmed in time. The time is free again.', { name: who }) : endWords}
          {sayUntil && !asClient && !watch && <> {tr('Until {date} the client can say that it was done.', { date: dateLabel(sayUntil, lang) })}</>}
          {sayUntil && asClient && <div className="list" style={{ gap: 6, marginTop: 8 }}><span className="sm">{tr('If the work was done after all, say so here until {date}.', { date: dateLabel(sayUntil, lang) })} <a href="#problem">{tr('Report a problem')} ↓</a></span>
            <span className="chips"><ConfirmStep act={confirmDone} fields={{ id }} className="btn sm" label={tr('The work was done')} ask={tr('Was the work done?')} yes={tr('Yes, it was done')} note={tr('The job then counts as finished: you can rate it, and {name} gets a notification.', { name: who })} /></span></div>}
          {role === 'client' && (again || !alone) && <div className="chips" style={{ marginTop: 8 }}>{again && <Link className={sayUntil ? 'btn ghost sm' : 'btn sm'} href={again}>{tr('Pick another time')}</Link>}{!alone && <Link className="btn ghost sm" href={elsewhere}>{tr('Find another pro')}</Link>}</div>}</div>}
        {alone && <div className="alert-box sm"><span>{anyone === 'hidden' ? <>{tr('You hid or blocked the other pros who take such jobs.')} <Link href="/my-pros">{tr('My pros')} →</Link></> : tr('Nobody else here takes such jobs yet.')}</span>
          {watching ? <><span>🔔 {tr('The alert is on: {what}.', { what: forWhat })}</span>{mute && <NotesOff tr={tr} />}</> : <Press action={saveSearch} nav className="savesearch"><input type="hidden" name="trade" value={work?.trade ?? ''} /><input type="hidden" name="city" value={city ?? ''} /><input type="hidden" name="back" value={elsewhere} />
            <button className="btn ghost sm wrapbtn">🔔 {tr('Tell me when a new pro joins here')}</button><span className="mu xs">{forWhat}</span></Press>}</div>}
        {/* the day of the visit is over and nobody said how it went (0102): the pro or the office closes it; a day later the client can */}
        {unclosed && !watch && <div className="note unclosed" id="how" role="status" style={{ margin: 0 }}>
          <b>{tr(role === 'client' ? 'The day of this visit has passed.' : 'The day of this visit has passed. How did it go?')}</b>
          {role === 'client' && <div className="sm">{dayLater ? tr('{name} has not said how it went. If the work is finished, you can say so yourself and rate it.', { name: who })
            : tr('If the work is finished, {name} marks it here. If that does not happen, you can do it yourself from tomorrow.', { name: who })}</div>}
          <div className="how-acts">
            {role === 'pro' ? <StepButton id={id} to="done" label={tr('The work is done')} me={meName} start={o.starts_at} seenPro={o.pro_id ?? null} priceAsk={askBefore('done')} />
              : dayLater && <ActionForm action={confirmDone}><input type="hidden" name="id" value={id} /><button className="btn sm">✓ {tr('The work is done')}</button></ActionForm>}
            {!coTech && <CancelOrder action={orderStatus} id={id} seen={seen} label="The visit did not take place" yes="Yes, close it" no="Go back"
              question={role === 'client' ? tr('Close this visit as one that did not take place? {name} gets a notification.', { name: who }) : tr('Close this visit as one that did not take place? The client gets a notification.')} />}
          </div>
          {coTech ? <span className="mu xs">{tr('It did not take place? Tell the office below: it closes the visit or sets a new time.')}</span>
            : o.status === 'confirmed' && (role === 'pro' || canMove) && <span className="mu xs">{tr(role === 'client' ? 'You agreed on another day? Move the visit to it below.'
              : staff ? 'You agreed on another day? Set the new time in the office, or the client moves the visit on this page.' : 'You agreed on another day? The client can move the visit to it on this page.')}</span>}
        </div>}

        {role === 'client' && o.status === 'needs_time' && <ActionForm action={pickTime} className="list" style={{ gap: 8 }}>
          <input type="hidden" name="id" value={id} />
          <b className="sm">{tr('Pick a time')}</b>
          {fits && <span className="mu xs">{fits}</span>}
          <SlotPicker days={slots} onOrder />
          <AddressInput required placeholder={tr('Street, city, ZIP')} initial={fullAddr} />
          <span className="mu xs">{tr('The pro sees the address only after confirming the visit.')}</span>
          <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send time to the pro')}</button>
        </ActionForm>}

        {role === 'pro' && o.status === 'requested' && requestClosing(o) && <div className="note" style={{ margin: 0 }}>{tr(o.quote_id ? 'Too late to confirm: less than an hour is left. The agreed price stays, and the client picks another time.' : 'Too late to confirm: less than an hour is left. The request closes by itself, and the client gets a notification.')}</div>}
        {busy && <div className="note" style={{ margin: 0 }}>⚠ {mineAsPro ? tr('Busy in your own calendar') : tr('{name} is busy at that time in their own calendar.', { name: who })}{mineAsPro ? ': ' : ' '}{inlineSlot(busy.starts_at, tr, lang)} – {inlineSlot(busy.ends_at, tr, lang)}</div>}
        {rest.length > 0 && <div className="note" style={{ margin: 0 }}>⚠ {mineAsPro ? tr('By your weekly hours you are off on {days}, inside this job. If you do not work then, agree on another start in the chat before you confirm.', { days: rest.map((x) => inlineDay(x, tr, lang)).join(', ') })
          : tr('By the weekly hours {name} is off on {days}, inside this job.', { name: who, days: rest.map((x) => inlineDay(x, tr, lang)).join(', ') })}</div>}
        {/* the one next step, big; "On my way" asks the minutes and shows the client's note, steps wait for Undo */}
        {officeView && o.status === 'assigning' && !late && <Link className="btn big-step" href={assignHref}>{tr('Choose a technician')} →</Link>}
        {role === 'pro' && !unclosed && next[o.status] && !(o.status === 'requested' && requestClosing(o)) && (!officeView || o.status === 'requested') && <div className="job-step" id="step" style={{ scrollMarginTop: 90 }}>
          {o.status === 'requested'
            ? <ActionForm action={orderStatus} className="now-step"><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="confirmed" />{o.starts_at && <input type="hidden" name="seen" value={o.starts_at} />}{o.pro_id && <input type="hidden" name="seen_pro" value={o.pro_id} />}
                <button className="btn big-step">{o.starts_at ? `${tr('Confirm visit')} · ${slotLabel(o.starts_at, tr).join(' · ')}` : tr('Confirm visit')}</button></ActionForm>
            : early ? <p className="mu sm" style={{ margin: 0 }}>🗓 {tr('“On my way” opens on the day of the visit.')}</p>
            : <><StepButton key={o.status} id={id} to={next[o.status][0] as 'on_the_way' | 'in_progress' | 'done'} label={tr(next[o.status][1])} me={meName} start={o.starts_at}
                seenPro={o.pro_id ?? null} priceAsk={askBefore(next[o.status][0])} />
              {/* already at the door: the client is not told "arriving in 15 min" first */}
              {o.status === 'confirmed' && <StepButton key="there" small id={id} to="in_progress" label={tr('Already there: start work')} me={meName} start={o.starts_at} seenPro={o.pro_id ?? null} priceAsk={askBefore('in_progress')} />}</>}
        </div>}
        {/* the technician marks the steps on their own phone; the office can do it for one who has no signal or forgot */}
        {officeView && !unclosed && !early && ['confirmed', 'on_the_way', 'in_progress'].includes(o.status) && <FoldAt id="step" className="office-steps">
          <summary className="sm">🚗 {tr('Mark a step for {name}', { name: who })}</summary>
          <span className="mu xs">{tr('{name} marks the steps on their own phone. Do it here when they cannot: the client gets the same notes.', { name: who })}</span>
          <StepButton key={o.status} small office id={id} to={next[o.status][0] as 'on_the_way' | 'in_progress' | 'done'} label={tr({ confirmed: '{name}: on the way', on_the_way: '{name}: work started', in_progress: '{name}: job done' }[o.status as 'confirmed'], { name: who })} me={meName} start={o.starts_at} seenPro={o.pro_id ?? null} />
          {o.status === 'confirmed' && <StepButton key="there" small office id={id} to="in_progress" label={tr('{name}: work started', { name: who })} me={meName} start={o.starts_at} seenPro={o.pro_id ?? null} />}
          {o.status !== 'in_progress' && <LateButton key={`${id}-${o.starts_at}`} id={id} base={o.eta_at ?? o.starts_at} start={o.starts_at} pro={o.pro_id} me={meName} label={tr('{name}: running late', { name: who })} />}
        </FoldAt>}
        {setsLength && <VisitLength id={id} hours={o.hours ?? null} tr={tr} lang={lang} ask={o.status === 'requested'} quote={quoteLong} next={nextVisit ? inlineSlot(nextVisit, tr, lang) : null} office={officeView} />}
        {role === 'client' && o.status === 'in_progress' && dayLater && <div className="note" id="how" style={{ margin: 0, scrollMarginTop: 90 }}>{tr('Is the work finished? If {name} forgot to mark it, you can say so yourself and rate it.', { name: who })}
          <ActionForm action={confirmDone} style={{ marginTop: 8 }}><input type="hidden" name="id" value={id} /><button className="btn ghost sm">✓ {tr('The work is done')}</button></ActionForm>
          <span className="mu xs">{tr('Not finished? Write in the chat, or report a problem.')} <a href="#problem">{tr('Report a problem')} ↓</a></span></div>}
        {(maps || phone?.tel || (mineAsPro && ['confirmed', 'on_the_way'].includes(o.status) && !early && !unclosed)) && <div className="chips job-tools">
          {maps && <a className="btn ghost sm" href={maps} target="_blank" rel="noopener noreferrer">🗺 {tr('Directions')}</a>}
          {phone?.tel && <a className="btn ghost sm" href={`tel:${phone.tel}`}>📞 {tr('Call the client')} <span className="num">{phone.telText}</span></a>}
          {mineAsPro && ['confirmed', 'on_the_way'].includes(o.status) && !early && !unclosed && <LateButton key={`${id}-${o.starts_at}`} id={id} base={o.eta_at ?? o.starts_at} start={o.starts_at} pro={o.pro_id} me={meName} />}
        </div>}
        {(invites.length > 0 || (bring === 'yes' && !unclosed)) && <div className="list" id="help" style={{ gap: 8, scrollMarginTop: 90 }}>
          {invites.map((v) => <InviteLine key={v.id} v={v} tr={tr} />)}
          {bring === 'yes' && !unclosed && <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} href={`/friends/invite?job=${id}`}>🗓 {tr(invites.length ? 'Invite one more colleague' : 'Invite a colleague to this visit')}</Link>}
        </div>}
        {coTech && ['needs_time', 'requested', 'confirmed', 'on_the_way'].includes(o.status) && (myReq('cant_make')
          ? <div className="note" role="status" style={{ margin: 0 }}>✓ {tr(visitPassed(o, 0, new Date(myReq('cant_make')!.created_at).getTime()) ? 'You told the office that the visit did not take place ({time}). It stays yours until the office decides: another time, or closing it.' : 'You told the office you can’t make it ({time}). The visit stays yours until the office decides: another technician, another time, or a cancel.', { time: inlineSlot(myReq('cant_make')!.created_at, tr, lang) })}{turned && ` ${tr('The client knows that you are not on the way any more.')}`}</div>
          : <details className="notes-box">
            <summary className="sm">🙋 {tr(unclosed ? 'The visit did not take place: tell the office' : 'I can’t make it: tell the office')}</summary>
            <ActionForm action={cantMakeIt} draft={`cant_${id}`} className="list" style={{ gap: 8, marginTop: 8 }} okText>
              <input type="hidden" name="id" value={id} />{o.starts_at && <input type="hidden" name="seen" value={o.starts_at} />}<input type="hidden" name="seen_status" value={o.status} />
              <label className="f">{tr('Why? (optional: only the office sees it)')}<textarea className="inp" name="note" maxLength={500} style={{ minHeight: 60 }} /></label>
              <span className="mu xs">{o.status === 'on_the_way' && !unclosed && <input type="hidden" name="told" value="1" />}{left && o.status === 'on_the_way' && !unclosed ? tr('The visit goes back to the office of {company}, and this page closes for you. The client hears at once that you are not on the way any more.', { company: office ?? tr('the company') })
                : tr(o.status === 'on_the_way' && !unclosed ? 'The visit is your company’s, so its office decides: it gives the visit to another technician, changes the time or cancels it. The client hears at once that you are not on the way any more.'
                : 'The visit is your company’s, so its office decides: it gives the visit to another technician, changes the time or cancels it. The client is not told until then.')}</span>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Tell the office')}</button>
            </ActionForm>
          </details>)}
        {asClient && o.company_id && o.pro && ['needs_time', 'requested', 'confirmed'].includes(o.status) && !o.proposed && (myReq('other_tech')
          ? <div className="note" role="status" style={{ margin: 0 }}>✓ {tr('You asked {company} for another technician ({time}). The office answers with a notification.', { company: office ?? tr('the office'), time: inlineSlot(myReq('other_tech')!.created_at, tr, lang) })}</div>
          : <details className="notes-box">
            <summary className="sm">🔄 {tr('I want another technician')}</summary>
            <ActionForm action={askOtherTech} draft={`other_${id}`} className="list" style={{ gap: 8, marginTop: 8 }} okText>
              <input type="hidden" name="id" value={id} />
              {o.pro_id && <input type="hidden" name="seen_pro" value={o.pro_id} />}
              <label className="f">{tr('Why? (optional: only the office sees it)')}<textarea className="inp" name="note" maxLength={500} style={{ minHeight: 60 }} /></label>
              <span className="mu xs">{tr(proInOffice ? '{company} gets your request and decides: another technician, or the same one with an answer to you. {name} works in the office too and can read it. Is it about their behavior? Report a problem below: only the NovaFides team reads that.'
                : '{company} gets your request and decides: another technician, or the same one with an answer to you. {name} does not see your request.', { company: office ?? tr('The office'), name: proFirst || tr('The technician') })}</span>
              <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Ask the office')}</button>
            </ActionForm>
          </details>)}
        {canMove && <details className="notes-box">
          <summary className="sm">🗓 {tr('Move the visit to another time')}</summary>
          <ActionForm action={reschedule} className="list" style={{ gap: 8, marginTop: 8 }} okText>
            {/* the visit as it stands here goes along: one that was confirmed or changed meanwhile is not given up unseen */}
            <input type="hidden" name="id" value={id} /><input type="hidden" name="seen" value={o.starts_at} /><input type="hidden" name="seen_pro" value={o.pro_id} /><input type="hidden" name="seen_status" value={o.status} />
            {/* a confirmed time is given up: said before, not after */}
            {o.status === 'confirmed' && !unclosed && <b className="sm">⚠ {tr('This visit is confirmed. A new time waits for a new answer from {name}, and the time you have now opens for others.', { name: who })}</b>}
            {fits && <span className="mu xs">{fits}</span>}
            <SlotPicker days={slots} onOrder />
            <span className="mu xs">{tr('The pro gets the new time and confirms it again. If nothing fits, write in the chat.')}</span>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send the new time')}</button>
          </ActionForm>
        </details>}
        {['in_progress', 'done'].includes(o.status) && (role === 'pro'
          ? <ActionForm action={setWarranty} okText keep className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={id} />
              {/* once the client confirmed the job, the warranty can only be made longer (the database refuses less, 0087) */}
              <label className="sm">🛡 {tr('Warranty on my work')} <select className="inp" name="days" defaultValue={String(war)} style={{ width: 'auto', padding: '6px 8px' }}>{WARRANTY.filter(([d]) => !o.client_confirmed_at || d >= (o.warranty_days ?? 0)).map(([d, l]) => <option key={d} value={d}>{tr(l)}</option>)}
                {!WARRANTY.some(([d]) => d === war) && <option value={war}>{nForm(war, lang, FORMS.days)}</option>}</select></label>
              <button className="btn ghost sm">{tr('Save')}</button>{warUntil && <span className="mu xs">{tr('until {date}', { date: dayWords(warUntil, lang) })}</span>}
              {o.client_confirmed_at && <span className="mu xs" style={{ flexBasis: '100%' }}>{tr('The client confirmed the job: the warranty can now only be made longer.')}</span>}
              {promised > 0 && <span className="xs" style={{ flexBasis: '100%' }}>⚠ {tr('The company page promises a labor warranty of {time}. This job does not have it until you save it here: then the client sees it on the order and in “My home”.', { time: nForm(promised, lang, FORMS.months) })}</span>}</ActionForm>
          : o.warranty_days ? <div className="sm">🛡 {tr('Warranty on the work from the pro')}: <b>{tr(WARRANTY.find(([d]) => d === o.warranty_days)?.[1] ?? '') || nForm(o.warranty_days, lang, FORMS.days)}</b>{warUntil && <span className="mu"> · {tr('until {date}', { date: dayWords(warUntil, lang) })}</span>}</div> : null)}
        {o.auto_confirmed && <span className="mu xs">✓ {tr(itself)}</span>}
        {/* The client rates the work after confirming it (a review of a job still in question would be early); the note
            "Confirm it and rate your pro" leads here (#rate), to this form first and to the stars after it. */}
        {role === 'client' && o.status === 'done' && !o.client_confirmed_at && <div id="rate" className="noprint" style={{ scrollMarginTop: 90 }}><ActionForm action={confirmDone} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={id} />
          <button className="btn sm wrapbtn">✓ {tr('Confirm the job is complete')}</button><span className="mu xs">{worksHere ? null : <>{tr('Then you can rate the work.')} </>}{openMine
            ? tr('You reported a problem, so the job is not confirmed by itself while the NovaFides team looks at it.')
            : openTheirs ? tr('A problem was reported on this job, so it is not confirmed by itself while the NovaFides team looks at it.')
            : tr('If something is wrong, report a problem below instead. Without an answer, the job counts as confirmed in 5 days.')}</span></ActionForm></div>}
        {role === 'client' && o.status === 'done' && o.client_confirmed_at && o.pro && !reviewed && (worksHere ? <p className="mu sm noprint" id="rate" style={{ margin: 0 }}>{tr('You work at {company} now, so you cannot rate its work.', { company: office ?? o.company_name ?? '' })}</p>
          : <QuickReview id={id} name={proFirst} office={office ?? undefined} />)}
        {jobReview && (role === 'client' || reviewIsPublic(jobReview)) && <div className="card myrev" id="review">
          <div className="myrev-h"><b>{tr(role === 'client' ? 'Your review' : 'The client’s review')}</b>
            <Stars n={reviewStars(jobReview)} label={tr('{n} of 5 stars', { n: starText(reviewStars(jobReview)) })} />
            {jobReview.resolved && <span className="badge ok">{tr('Resolved with the pro')}</span>}</div>
          {ratedSkills(jobReview).length > 0 && <span className="mu xs">{ratedSkills(jobReview).map(([k, v]) => `${tr(SKILL_NAMES[k])} ${v}`).join(' · ')}</span>}
          {role === 'client' && jobReview.office_score != null && office && <span className="mu xs">{tr('Office of {company}', { company: office })}: ★ {Number(jobReview.office_score)}</span>}
          {jobReview.body && <p className="myrev-t" lang={textLang(jobReview.body)}>{jobReview.body}</p>}
          {role === 'client' && (jobReview.hidden ? <span className="mu xs">{jobReview.hidden_reason ? tr('A moderator hid this review: {why}. It does not show on the pro’s page.', { why: tr(HIDDEN_WHY[jobReview.hidden_reason] ?? HIDDEN_WHY.other) }) : tr('A moderator hid this review. It does not show on the pro’s page.')} <Link href="/rules#reviews">{tr('Rules for reviews')}</Link></span>
            : reviewIsPublic(jobReview) ? <span className="mu xs">✓ {tr('Public on the page of {name} since {date}.', { name: o.pro?.display_name ?? who, date: momentDayWords(jobReview.publish_at, lang) })}</span>
            : <span className="okmsg sm">★ {tr('Thank you: your review is saved.')} {tr('It becomes public on {date}, or earlier when {name} rates you too.', { date: momentDayWords(jobReview.publish_at, lang), name: proFirst })}</span>)}
          {myReview?.updated_once && <span className="okmsg xs">✓ {tr('You updated your review after the problem was solved.')}</span>}
          {reply?.body && <div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{reply.office_name ? tr('Reply from the office of {company}', { company: reply.office_name }) : tr('Reply from {name}', { name: proFirst || who })} · {dateLabel(reply.created_at, lang)}</b><span lang={textLang(reply.body)}>{reply.body}</span></div>}
          {role === 'pro' && o.pro_id === me.id && !reply && <Link className="xs" href="/account/reviews">{tr('Reply once, in “My reviews”')} →</Link>}
        </div>}
        {role === 'client' && myReview && !myReview.hidden && !myReview.updated_once && !worksHere && (problems ?? []).some((p: any) => p.status === 'resolved') && <details className="card formcard noprint"><summary style={{ cursor: 'pointer' }}><b>★ {tr('The problem was solved? Update your review')}</b> <span className="mu xs">{tr('Once. The review gets a note that the problem was solved.')}</span></summary>
          <ActionForm action={updateReview} draft={`review2_${id}`} className="list" style={{ gap: 8, marginTop: 10 }} okText><input type="hidden" name="id" value={id} />
            <StarRadios name="overall" label={tr('Overall rating')} initial={Math.round(reviewStars(myReview))} />
            <details className="qr-more"><summary>{tr('Rate each skill (optional)')}</summary><SkillSelects values={myReview} /></details>
            <label className="f">{tr('What went well or wrong? (optional)')}<textarea className="inp" name="body" maxLength={2000} defaultValue={myReview.body ?? ''} style={{ minHeight: 60 }} /></label>
            <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Update review')}</button></ActionForm></details>}
        {rated !== undefined && rated?.payment == null && <div className="card formcard" id="rate-client"><RateClientForm key={rated ? 'later' : 'all'} booking={id} client={o.client_id} later={Boolean(rated)} tr={tr} /></div>}
        <div className="chips noprint">
          {chatId ? <Link className="btn ghost sm" href={`/messages/${chatId}${mineAsPro && !['done', 'cancelled'].includes(o.status) ? `?job=${id}` : ''}`}>💬 {tr('Chat')}</Link>
            : chatTo ? <Press action={openChat} nav>{Object.entries(chatTo).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}<button className="btn ghost sm">💬 {tr('Write to {name}', { name: chatName })}</button></Press>
            // (no page of theirs is left to write from: NovaFides stopped it. The job's own chat opens all the same: a bill or a warranty may be open.)
            : asClient && (o.pro_id || o.company_id) && ['confirmed', 'on_the_way', 'in_progress', 'done'].includes(o.status)
            ? <Press action={openJobChat} nav><input type="hidden" name="id" value={id} /><input type="hidden" name="client" value={toOffice ? 'office' : 'pro'} /><button className="btn ghost sm">💬 {tr('Write to {name}', { name: toOffice ? office ?? who : who })}</button></Press>
            : proChat && <Press action={openJobChat} nav><input type="hidden" name="id" value={id} /><button className="btn ghost sm">💬 {tr('Write to {name}', { name: clientName || tr('Client') })}</button></Press>}
          {/* the office writes first, also before the visit is confirmed, when it has no phone of the client yet (0106) */}
          {!chatId && staff && !proChat && mayWrite && <Press action={openJobChat} nav><input type="hidden" name="id" value={id} /><input type="hidden" name="office" value="1" /><button className="btn ghost sm">💬 {tr('Write to {name}', { name: clientName || tr('Client') })}</button></Press>}
          {officeView && ['needs_time', 'requested', 'confirmed'].includes(o.status) && !unclosed && !requestClosing(o) && !reqs.length && <Link className="btn ghost sm" href={assignHref}>🔁 {tr('Change technician or time…')}</Link>}
          {bookAgain && <Link className={o.status === 'done' && !reviewed ? 'btn ghost sm' : 'btn sm'} href={bookAgain}>{tr('Book again')}</Link>}
          {asClient && o.status === 'done' && <PrintButton className="btn ghost sm noprint" label={`🖨 ${tr('Print or save as PDF')}`} />}
          {['confirmed', 'on_the_way'].includes(o.status) && !unclosed && o.starts_at && <a className="btn ghost sm" href={`/orders/${id}/ics`}>📅 {tr('Add to calendar')}</a>}
          {/* the office also cancels a visit the technician has set off for (the client called it off) */}
          {/* (a visit whose day has passed is closed in the block above) */}
          {!coTech && !watch && !unclosed && (['needs_time', 'requested', 'confirmed'].includes(o.status) || (role === 'client' && o.status === 'assigning')
            || (staff && ['assigning', 'on_the_way'].includes(o.status)) || (onJob && !o.company_id && o.status === 'on_the_way')) && <CancelOrder action={orderStatus} id={id} seen={seen}
            {...(role === 'pro' && o.status === 'requested' ? {
              label: 'Decline request', yes: 'Yes, decline', no: 'Do not decline',
              question: tr('Decline the request from {name}? They get a notification right away and can book another pro.', { name: clientName || tr('the client') }),
              ...(conv?.id ? { reply: 'Sorry, I can’t take this visit at that time. You can pick another time on my page or book another pro.' } : {}),
            } : {
              question: role === 'client' ? tr(o.pro ? 'Cancel this visit? {name} gets a notification right away.' : 'Cancel this request? {name} gets a notification right away.', { name: who })
                : tr(staff && o.pro_id ? 'Cancel this visit? The client and the technician get a notification right away.' : 'Cancel this visit? The client gets a notification right away.'),
            })} />}
          {/* started, and not done: the price was not agreed, a part is missing, "Start work" was a mistake. Who does it, or the office, closes it so (O3) */}
          {o.status === 'in_progress' && (staff || (onJob && !o.company_id)) && (billed ? <span className="mu xs" style={{ flexBasis: '100%' }}>{tr(billed.status === 'paid' ? 'The work was not done? The client has paid a bill for this job, so it can only be closed with “Job done”.'
            : 'The work was not done? A bill for this job is with the client: cancel the bill first. When they pay only for the visit, close the job with “Job done”.')} <Link href={`/invoice/${billed.id}`}>{tr('Invoice')} {billed.number} →</Link></span>
          : <CancelOrder action={orderStatus} id={id} seen={seen} label="The work was not done" yes="Yes, close the job" no="Go back" {...(mineAsPro && conv?.id ? { reply: '' } : {})}
            question={tr(staff && !onJob ? 'Close this job: the work was not done? The client and the technician get a notification right away, and the client can say within 30 days that it was done.' : 'Close this job: the work was not done? The client gets a notification right away and can say within 30 days that it was done.')} />)}
        </div>
        {coTech && o.status === 'in_progress' && <div className="chips" style={{ alignItems: 'center' }}><span className="mu xs">{tr('The work was not done? The office closes such a job: write to it.')}</span>
          {o.company?.slug && <Press action={openChat} nav><input type="hidden" name="company" value={o.company.slug} /><button className="btn ghost sm">💬 {tr('Write to the office')}</button></Press>}</div>}
      </div>

      {staff && <div style={{ marginTop: 14 }}><VisitHistory id={id} tr={tr} /></div>}

      {(qs ?? []).length > 0 && <><h2 className="h3" id="quote" style={{ marginTop: 22, scrollMarginTop: 90 }}>{tr('Quote')}</h2>
        <div className="list">{quoteViews(qs ?? [], undefined, earlier, said).slice().reverse().map((q) => <QuoteCard key={q.id} role={asClient ? 'client' : 'pro'} mine={(qs ?? []).find((r: any) => r.id === q.id)?.pro_id === me.id} inOrder q={q} today={pacificToday()} back={`/orders/${id}`} />)}</div>
        {role === 'pro' && conv?.id && !['done', 'cancelled'].includes(o.status) && <p className="mu xs">{tr((qs ?? []).some((q: any) => q.status === 'accepted') ? 'Scope changed? Send a new version of the quote in the chat: the client accepts it and the agreed price updates.' : 'Something to change? Send a new version of the quote in the chat: it takes the place of this one.')}</p>}</>}

      {((invs ?? []).length > 0 || bills) && <><h2 className="h3" id="invoice" style={{ marginTop: 22, scrollMarginTop: 90 }}>{tr('Invoice')}</h2>
        <div className="list">
          {(invs ?? []).map((v: any) => { const st = asClient ? clientBill(v, pacificToday(), lang, tr) : { text: invoiceWords(v, pacificToday(), lang, tr), tone: invoiceStatus(v, pacificToday()).tone };
            return <Link key={v.id} href={`/invoice/${v.id}`} className="card" style={{ padding: 14, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', textDecoration: 'none' }}>
            <span><b>{tr('Invoice')} {v.number}</b> · <span className="num">{usd(Number(v.total))}</span></span>
            <span className={`badge ${st.tone}`}>{st.text}</span>
          </Link>; })}
          {bills && ((invs ?? []).some((v: any) => v.status !== 'void')
            ? <Link className="xs" href={`/invoice/new?booking=${id}&another=1`}>{tr('Add another invoice for this job')}</Link>
            : <Link className="btn sm" style={{ alignSelf: 'flex-start' }} href={`/invoice/new?booking=${id}`}>{tr('Create invoice')}</Link>)}
        </div></>}

      {(theirWords || shown.length > 0 || refPhoto || myPhone) && <><h2 className="h3" style={{ marginTop: 22 }}>{tr('Request')}</h2>
        {refPhoto && <div className="card refwork" style={{ marginBottom: 12 }}>
          {ourFile(refPhoto.url) && <a href={refPhoto.url} target="_blank" rel="noreferrer" aria-label={tr('Open the photo full size')}><img src={refPhoto.url} alt="" /></a>}
          <span><span className="mu xs">{tr(asClient ? 'You asked for a job like this one' : onJob ? 'The client wants a job like this one from your photos' : 'The client wants a job like this one from the pro’s photos')}</span>
            {refPhoto.title && <><br /><b>{refPhoto.title}</b></>}
            {refPhoto.price != null && <><br /><b className="num refprice">{usdShort(Number(refPhoto.price))}</b> <span className="mu xs">{tr('job price')}</span></>}</span>
        </div>}
        {theirWords && <p className="sm" style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}><Spoken text={notesText(theirWords, tr, lang)} /></p>}
        {myPhone && <p className="sm" style={{ marginTop: 0 }}>📞 <span className="num">{myPhone}</span> <span className="mu xs">· {tr(phoneShown || ['confirmed', 'on_the_way', 'in_progress'].includes(o.status) ? 'your phone: the pro sees it' : 'your phone: the pro sees it once the visit is confirmed')}</span></p>}
        {shown.length > 0 && <div className="jobstrip">{shown.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer" aria-label={tr('Open the photo full size')}><img src={u} alt="" /></a>)}</div>}</>}
      <div id="photos" style={{ scrollMarginTop: 90 }}>{myWork ? <div style={{ marginTop: 22 }}><JobWork booking={id} status={o.status} photos={pics} earlier={prior} parts={(parts ?? []) as any[]} tr={tr} lang={lang} consent={consent} vision={visionEnabled()} gone={shut}
        open={(problems ?? []).some((p: any) => p.status === 'open' && (p.kind !== 'behavior' || p.reporter_id === me.id))} /></div>
        : allPics.length > 0 && <><h2 className="h3" style={{ marginTop: 22 }}>{tr('Photos')}</h2>
        <EarlierPhotos photos={prior} tr={tr} />
        {pics.length > 0 && <div className="jobstrip" style={prior.length ? { marginTop: 10 } : undefined}>{pics.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="" /><small>{tr(p.kind === 'after' ? 'After' : 'Before')}</small>
          {asClient && p.agreed && okPics < pics.length && <span className="pic-ok" role="img" aria-label={tr('you agreed to show this photo')}>✓</span>}</a>)}</div>}
        {/* the client decides about pictures of their home; the note about the pro's question leads here. (A technician who has left the company asks for nothing any
            more, and a yes would not count, 0109; the client still takes back the one they gave.) */}
        {asClient && pics.length > 0 && <ActionForm action={answerJobPhotos} className={picsAsked ? 'note photo-ask noprint' : 'photo-ask noprint'} style={{ marginTop: 8 }}><input type="hidden" name="booking" value={id} />
          {/* a yes is a yes to the photos that stand here now: these records with these files */}
          {pics.map((p) => <span key={p.id} hidden><input type="hidden" name="seen" value={p.id} /><input type="hidden" name="file" value={p.url} /></span>)}
          {picsAsked ? <><b className="sm">{tr('{name} asks to show the photos of this job on their page.', { name: who })}</b>
              <span className="mu xs">{tr('People see the work, never your name or address. You can change your answer here at any time.')}</span></>
            : <span className="mu xs">{consent.ok && okPics ? tr(okPics < pics.length ? picsOver ? 'You let {name} show the photos marked ✓ on their page ({date}). The others stay private.' : 'You let {name} show the photos marked ✓ on their page ({date}). The others stay private until you say yes.' : 'You let {name} show these photos on their page ({date}).', { name: who, date: consent.answered ? dateLabel(consent.answered, lang) : '' })
              : consent.ok === false ? tr('You keep these photos private: only the people of this job see them.')
              : picsOver ? tr('Only the people of this job see these photos.')
              : tr('Only the people of this job see these photos. {name} can show them to others only after you say yes.', { name: who })}</span>}
          {(picsAsked || (picsOver ? consent.ok : consent.ok !== null)) && <span className="chips">
            {!picsOver && (picsAsked || !consent.ok || okPics < pics.length) && <button className={picsAsked ? 'btn sm' : 'btn ghost sm'} name="ok" value="1">{tr(picsAsked ? 'Yes, show them' : consent.ok && okPics ? 'Let them show all of them' : 'Let them show the photos')}</button>}
            {(picsAsked || consent.ok) && <button className="btn ghost sm" name="ok" value="0">{tr(picsAsked ? 'No, keep them private' : 'Keep them private')}</button>}</span>}
        </ActionForm>}</>}</div>
      {clientParts.length > 0 && <><h2 className="h3" style={{ marginTop: 22 }}>🔩 {tr('Installed')}</h2>
        <ul className="parts-list sm">{clientParts.map((x: any) => <li key={x.id}>{[x.brand, x.part_no].filter(Boolean).length > 0 && <b>{[x.brand, x.part_no].filter(Boolean).join(' ')}</b>}{x.name ? `${x.brand || x.part_no ? ' · ' : ''}${x.name}` : ''}</li>)}</ul>
        <p className="mu xs" style={{ marginTop: 4 }}>{tr('Keep this for the warranty: a maker may ask who installed it and when.')}</p></>}

      <h2 className="h3" id="problem" style={{ marginTop: 22, scrollMarginTop: 90 }}>{tr('Is there a problem?')}</h2>
      {(problems ?? []).map((p: any) => {
        // Whose report, whose answer: the other side has 48 hours (/rules), and can write the answer again until the team closes it.
        const byClient = p.reporter_id === o.client_id; const mineRep = p.reporter_id === me.id; const open = p.status === 'open';
        const toAnswer = open && p.kind !== 'behavior' && (byClient ? onJob || staff : asClient);
        const until = new Date(new Date(p.created_at).getTime() + ANSWER_HOURS * 36e5).toISOString(); const inTime = new Date(until).getTime() > Date.now();
        return <div key={p.id} className="card problem" id={`problem-${p.id}`} style={{ padding: 14, marginBottom: 8 }}>
          <b className="sm">{tr(PROBLEM_KINDS[p.kind as keyof typeof PROBLEM_KINDS] ?? p.kind)}</b> <span className={`badge ${open ? 'p' : 'ok'}`}>{tr(open ? 'Under review' : 'Answered')}</span>
          <div className="mu xs">{tr(mineRep ? 'Your report' : byClient ? 'Report of the client' : asClient ? 'Report of the pro' : 'Report of your side')} · {dateLabel(p.created_at, lang)}</div>
          <div className="sm" lang={textLang(p.body)} style={{ whiteSpace: 'pre-wrap' }}>{p.body}</div>
          {p.answer && <div className="reply"><b className="xs acc-t" style={{ display: 'block' }}>{byClient && o.company_id && p.answered_by && p.answered_by !== o.pro_id && office ? tr('Answer of the office of {company}', { company: office }) : tr(byClient ? 'Answer of the pro' : 'Answer of the client')}{p.answered_at ? ` · ${dateLabel(p.answered_at, lang)}` : ''}</b><span lang={textLang(p.answer)} style={{ whiteSpace: 'pre-wrap' }}>{p.answer}</span></div>}
          {toAnswer && <AnswerProblem id={id} problem={p.id} answer={p.answer ?? ''} seen={p.answered_at ?? ''}
            until={tr(inTime ? 'You have until {time} to answer. The other side and the NovaFides team see your answer.' : 'The 48 hours have passed ({time}). You can still answer until the NovaFides team closes the report.', { time: inlineSlot(until, tr, lang) })} />}
          {open && !toAnswer && !p.answer && p.kind !== 'behavior' && !watch && <div className="mu xs">{shut && !byClient ? tr('The client closed the account, so nobody answers here. The NovaFides team reads your report.') : inTime ? tr('The other side has until {time} to answer here.', { time: inlineSlot(until, tr, lang) }) : tr('The other side has not answered in 48 hours.')}</div>}
          {p.resolution && <div className="note" style={{ margin: '8px 0 0' }}>{tr('NovaFides team')}: <span lang={textLang(p.resolution)}>{p.resolution}</span></div>}</div>;
      })}
      <Disclaimer short side={asClient ? 'client' : 'pro'} />
      {!watch && <details className="card formcard noprint"><summary style={{ cursor: 'pointer' }}><b>⚠ {tr('Report a problem')}</b> <span className="mu xs">{tr('The NovaFides team sees the order, its chat and the quote.')}</span></summary>
        <ActionForm action={reportProblem} draft={`problem_${id}`} className="list" style={{ gap: 8, marginTop: 10 }} okText><input type="hidden" name="id" value={id} />
          <select className="inp" name="kind" required defaultValue="" aria-label={tr('What happened?')}><option value="" disabled>{tr('What happened?')}</option>
            {problemKinds(asClient ? 'client' : 'pro').map((k) => <option key={k} value={k}>{tr(PROBLEM_KINDS[k])}</option>)}</select>
          <label className="sm" htmlFor="problem-body">{tr(chatHere ? 'Describe what happened. Photos can be sent in the chat.' : 'Describe what happened.')}</label>
          <textarea className="inp" id="problem-body" name="body" required maxLength={2000} style={{ minHeight: 80 }} />
          <span className="mu xs">{shut ? tr(o.company_id ? 'Who sees the report: the NovaFides team and the office of {company}. The client closed the account. A report about behavior is seen only by the NovaFides team.' : 'Who sees the report: only the NovaFides team. The client closed the account.', { company: office ?? tr('the company') })
            : o.company_id ? tr(techGone ? 'Who sees the report: the NovaFides team and the office of {company}. A report about behavior is seen only by the NovaFides team.' : role === 'client' ? 'Who sees the report: the NovaFides team, the technician and the office of {company}. A report about behavior is seen only by the NovaFides team.' : 'Who sees the report: the NovaFides team, the client and the office of {company}. A report about behavior is seen only by the NovaFides team.', { company: office ?? tr('the company') })
            : tr(role === 'client' ? 'Who sees the report: the NovaFides team and the pro. A report about behavior is seen only by the NovaFides team.' : 'Who sees the report: the NovaFides team and the client. A report about behavior is seen only by the NovaFides team.')}</span>
          <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Send to NovaFides')}</button></ActionForm>
      </details>}
      {/* what the other side does meanwhile: often while something is about to happen, and on a closed order only when somebody comes back to it */}
      <AutoRefresh calm seconds={['done', 'cancelled'].includes(o.status) ? 0 : ['requested', 'on_the_way'].includes(o.status) ? 30 : 60} />
    </div></section>
  );
}
