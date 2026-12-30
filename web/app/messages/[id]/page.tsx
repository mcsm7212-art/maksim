import ActionForm from '@/components/ActionForm';
import BlockPerson from '@/components/BlockPerson';
import { answerHandoff, offerHandoff, reportUser, openChat, unblockForOffice, withdrawHandoff } from '../actions';
import { callPhone, messageText, OFFICE_JOB } from '../words';
import { InviteLine } from '@/app/friends/JobInvites';
import { SITE } from '@/lib/seo';
import NextSteps from '@/components/NextSteps';
import OpenText from '@/components/OpenText';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import RolePrompt from '@/components/RolePrompt';
import { available, navKind } from '@/lib/mode';
import { getMe } from '@/lib/auth';
import { invitesWith, mayInvite } from '@/lib/job-invites';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import Thread from './Thread';
import Press from '@/components/Press';
import QuoteForm from '@/components/QuoteForm';
import type { NotePro } from '@/components/LicenseNote';
import { perPiece, priceUnit, SERVICES, serviceById, usd } from '@/lib/catalog';
import { cslbNo } from '@/lib/claims';
import { callName } from '@/lib/display-name';
import { askedBeyond } from '@/lib/license-note';
import { getLang } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import { getT } from '@/lib/i18n';
import { inlineSlot, momentDayWords, pacificToday, slotLabel, TZ } from '@/lib/time';
import { QUOTE_COLS, quoteViews } from '@/lib/quote-views';
import { JOB_NAME_COLS, jobName } from '@/lib/job-name';
import { officeBookable } from '@/lib/office';
import { noPriceWords, ownUnit, priceFrom, proPrice, quoteWaits } from '@/lib/order-price';
import { notesSeen, notesTo } from '@/lib/notes-seen';
import { orderPhrase, requestClosing, visitPassed } from '@/lib/orders';
import { minBars, minWhy } from '@/lib/pro-price';
import { extra, read } from '@/lib/read';
import { shownName } from '@/lib/shown-name';
import { cache } from 'react';
import type { Metadata, Viewport } from 'next';
import type { T } from '@/lib/i18n-core';
import { ourFile } from '@/lib/photos';
import { textLang } from '@/lib/text-lang';

/* eslint-disable @typescript-eslint/no-explicit-any */
// Android phones: the keyboard shrinks the page instead of covering the message box (iPhones ignore it; the chat moves
// the box above their keyboard itself).
export const viewport: Viewport = { interactiveWidget: 'resizes-content' };
// The chat and the other person's name, shared by the tab title and the page (one look-up per visit).
const loadChat = cache(async (id: string) => {
  const me = await getMe(); if (!me) return null;
  const sb = await supabaseServer();
  const c = read<any>(await sb.from('conversations')
    .select('id, client_id, pro_id, company_id, peer_id, between_pros, client_name, pro_name, company_name, client_gone, pro:pros(id, display_name, slug, company_id), company:companies(name, slug), client:profiles!conversations_client_id_fkey(full_name)')
    .eq('id', id).maybeSingle());
  if (!c) return null;
  const cc = c as any;
  // A chat of two pros with no work between them (between_pros, 0093: the database says which, and its rules read the same
  // answer). Who opened it does not matter: each side sees the other one's name and page, and nobody is "the client".
  if (cc.between_pros && cc.client_id !== me.id) cc.mate = read(await sb.from('pros').select('id, display_name, slug').eq('id', cc.client_id).maybeSingle());
  // The office and somebody of its own team (whoever opened it: "Write to the office", open_team_chat): no client either.
  if (cc.company_id && cc.client_id !== me.id && me.companies.some((x) => x.id === cc.company_id && x.role !== 'technician')) {
    const role = read(await sb.from('company_members').select('role').eq('company_id', cc.company_id).eq('profile_id', cc.client_id).maybeSingle())?.role as string | undefined;
    if (role) cc.team = { role, ...read(await sb.from('pros').select('display_name, slug, public_phone').eq('id', cc.client_id).maybeSingle()) };
  }
  const other = cc.client_id === me.id ? cc.peer_id : cc.client_id;
  const peerName = cc.peer_id ? (read(await sb.rpc('neighbor_name', { uid: other })) as string)
    : cc.between_pros && cc.client_id !== me.id && !cc.mate ? (read(await sb.rpc('public_name', { uid: other })) as string) : cc.mate?.display_name ?? null;
  return { me, cc, peerName };
});
/** Whom the chat is with: a neighbor's first name, the pro (a colleague, whoever opened the chat) or the company office for a
 *  client (also when that page is closed now), one's own technician for the office, the client for a pro. */
const otherOf = (cc: any, me: string, peerName: string | null, tr: T): string => (peerName ? shownName(peerName, tr) : cc.team ? shownName(cc.team.display_name || cc.client?.full_name || cc.client_name, tr, 'Team member')
  : cc.client_id === me ? (cc.pro?.display_name ?? cc.pro_name ?? (cc.company_name ? tr('{name} office', { name: cc.company_name }) : tr('Pro'))) : shownName(cc.client?.full_name || cc.client_name, tr, 'Client'));
/** What the license rule reads about the business of this chat when it has no contractor license NovaFides checked (their
 *  own or their company's, decided as in lib/data): the trade, the smallest job, the own prices by job. All of it already
 *  stands on their public page. With a license every job is open to them: null, and nothing goes to the browser. */
async function noLicense(sb: Awaited<ReturnType<typeof supabaseServer>>, cc: any): Promise<NotePro | null> {
  // An office chat: a company without a license is one person working for themselves, so that person's facts are the ones.
  const data = read<any[] | null>(await sb.from('pros').select('display_name, trade, license_status, license_no, min_job, company:companies(status, license_no), pro_services(service_id, price, active)')
    .eq(cc.pro_id ? 'id' : 'company_id', cc.pro_id ?? cc.company_id).limit(1));
  const p = data?.[0] as any; if (!p) return null;
  const firm = p.company?.status === 'verified' ? cslbNo(p.company.license_no) : null, license = firm ?? (p.license_status === 'verified' ? cslbNo(p.license_no) : null);
  // (an office with a license may take every job, also when the one read here is the handyman of its team)
  if (license && (p.trade !== 'handyman' || (firm && !cc.pro_id))) return null;
  // `talk`: most of what people write in a chat asks for no work ("the roof is fine"), unlike a request form.
  const facts = { name: cc.company?.name ?? callName(p.display_name), trade: p.trade, license, minJob: p.min_job != null ? Number(p.min_job) : null, talk: true,
    prices: Object.fromEntries((p.pro_services ?? []).filter((x: any) => x.active !== false && x.price != null).map((x: any) => [x.service_id, Number(x.price)])) };
  return facts;
}
/** The client's newest message that asks for a job beyond that ("and change the water heater too"), among their last
 *  eight. The page is read again every 5 seconds and sent words never change, so the answer is kept until a new message. */
type Asked = { id: number; svc: string } | null;
const askedBefore = new Map<string, { of: string; got: Asked }>();
function lastAsked(conv: string, msgs: any[], client: string, pro: NotePro): Asked {
  const last = msgs.filter((m) => m.sender_id === client && m.body.trim()).slice(0, 8); // newest first
  const of = JSON.stringify([last.map((m) => m.id), { ...pro, name: '' }]); const had = askedBefore.get(conv);
  if (had?.of === of) return had.got;
  let got: Asked = null;
  for (const m of last) { const s = askedBeyond(m.body, pro); if (s) { got = { id: m.id, svc: s.id }; break; } }
  if (askedBefore.size > 500) askedBefore.clear();
  askedBefore.set(conv, { of, got }); return got;
}
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const tr = await getT(); const { id } = await params;
  const x = isLive() ? await loadChat(id).catch(() => null) : null; const who = x ? otherOf(x.cc, x.me.id, x.peerName, tr) : '';
  return { title: !x ? tr('Chat') : x.cc.company_id && x.cc.client_id === x.me.id ? who : tr('Chat with {name}', { name: who }) }; // "Harbor Plumbing office" is a title by itself
}
export default async function Chat({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; sent?: string; same?: string; inv?: string; report?: string; job?: string | string[] }> }) {
  if (!isLive()) redirect('/messages');
  const me = await getMe();
  const { id } = await params;
  if (!me) redirect(`/login?next=/messages/${id}`);
  const sb = await supabaseServer();
  const [loaded, unread] = await Promise.all([loadChat(id), notesTo(sb, me.id, `/messages/${id}`)]);
  if (!loaded) notFound();
  const { cc, peerName } = loaded;
  const team = me.companies.find(c => c.id === cc.company_id);
  const chatKind = team ? (team.role === 'technician' ? 'pro' : 'company')
    : cc.between_pros || cc.pro_id === me.id ? 'pro' : 'client';
  const participant = team || [cc.client_id, cc.pro_id, cc.peer_id].includes(me.id);
  if (participant && available(me, chatKind) && await navKind(me) !== chatKind) {
    return <RolePrompt kind={chatKind} back={`/messages/${id}`} />;
  }
  const between = cc.pro_id ? `pro_id.eq.${cc.pro_id}` : `company_id.eq.${cc.company_id}`;
  const [said, agreed, offers, open] = await Promise.all([
    // The newest 300 messages (read newest first, shown oldest first): a long chat opens on its latest words.
    sb.from('messages').select('id, body, photo_url, sender_id, created_at, flagged, auto, scam').eq('conversation_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(300),
    sb.from('bookings').select('id').eq('client_id', cc.client_id).in('status', ['confirmed', 'on_the_way', 'in_progress', 'done'])
      .or(between).limit(1),
    sb.from('quotes').select(QUOTE_COLS).eq('conversation_id', id).order('created_at'),
    cc.peer_id || cc.between_pros ? Promise.resolve({ data: null }) : sb.from('bookings').select(`id, status, pro_id, company_id, starts_at, hours, job_hours, quote_id, price_estimate, price_usual, price_whole, price_by, ref_photo_id, ${JOB_NAME_COLS}`)
      .eq('client_id', cc.client_id).or(between).not('status', 'in', '(done,cancelled)').order('starts_at', { nullsFirst: false }).limit(50),
  ]);
  const msgs = read(said), qs = read(offers), bk = read(agreed), visits = read<any[] | null>(open); // a database that does not answer never looks like an empty chat
  // Opening the chat marks its notifications as read (the account page shows unread chats first), once its words are here.
  await notesSeen(sb, `/messages/${id}`, unread);
  // "When do you come?": the visit under way, else the nearest one ahead, else one that has no time yet. Not an old one that
  // nobody closed, and not a request that is closing by itself.
  const ahead = ((visits ?? []) as any[]).filter((b) => b.status === 'in_progress' || (!visitPassed(b) && !requestClosing(b)));
  const visit = ahead.find((b) => ['on_the_way', 'in_progress'].includes(b.status)) ?? ahead[0] ?? null;
  const colleagueChat = Boolean(cc.between_pros); const iAmClient = cc.client_id === me.id;
  // the pro whom a client writes to: quotes, "pass the job", ready replies (none of it between two colleagues)
  const iAmPro = Boolean(cc.pro_id && cc.pro_id === me.id && !cc.peer_id && !colleagueChat); const tr = await getT(); const lang = await getLang();
  // A chat with a company: everybody but the client speaks for its office. Its technician writes there to their own office.
  const mine = me.companies.find((c) => c.id === cc.company_id); const ownOffice = Boolean(mine && iAmClient); const iAmOffice = Boolean(mine && !iAmClient && mine.role !== 'technician');
  const teamChat = ownOffice || Boolean(cc.team); // the office and its technician: colleagues, nobody asks for a job here
  const other = otherOf(cc, me.id, peerName, tr);
  const otherId = (read(await sb.rpc('chat_other', { cid: id, me: me.id })) as string | null) ?? null;
  // One block by anyone of an office closes its chat for all of them (messages_block_guard): each of them reads it here, and may take it back.
  const byOffice = iAmOffice ? (read(await sb.rpc('chat_blocked', { conv: id })) as { who: string; name: string }[] | null) ?? [] : [], byOthers = byOffice.filter((x) => x.who !== me.id);
  const blocked = iAmOffice ? byOffice.length > 0 : otherId ? Boolean(read(await sb.from('user_blocks').select('blocked_id').eq('user_id', me.id).eq('blocked_id', otherId).maybeSingle())) : false;
  // Why nothing can be written here now: it stands in place of the message box and the quote form; the old messages stay.
  const say = (x: string) => <p className="note" role="note" style={{ margin: 0 }}>{x}</p>;
  const shut = byOffice.length ? <Press action={unblockForOffice} className="note blocked-note"><input type="hidden" name="conv" value={id} />
      <span>🚫 {byOthers.length ? tr(cc.team ? '{name} blocked your technician: they cannot write to your office, and you should not write to them.' : '{name} blocked this client: they cannot write to your office, and you should not write to them.', { name: byOthers.map((x) => shownName(x.name, tr, 'Team member')).join(', ') })
        : tr(cc.team ? 'You blocked your technician: they cannot write to your office, and nobody in your office should write to them.' : 'You blocked this client: they cannot write to your office, and nobody in your office should write to them.')}</span>
      <button className="btn ghost sm">{tr('Unblock for the office')}</button></Press>
    : blocked && otherId ? <BlockPerson id={otherId} name={other} blocked back={`/messages/${id}`} tr={tr} />
    : cc.peer_id && ((cc.client_gone && !iAmClient) || peerName === 'Former client') ? say(tr('This neighbor is no longer available for chat.'))
    : cc.client_gone && !iAmClient ? say(tr('This client closed the account, so nobody reads this chat any more. The messages stay here for you.'))
    : colleagueChat && otherId && read(await sb.rpc('pro_chat_allowed', { sender: me.id, target: otherId })) === false ? say(tr('This pro does not take messages from other pros right now.'))
    : otherId ? null : say(tr('You are not in this chat, so you cannot write here.'));
  const quotes = quoteViews(qs ?? [], id, [], msgs ?? []); const spx = await searchParams;
  let quoteForm = null; let snippets: string[] = []; let prices: Record<string, number> = {}; let licensed = false;
  if (iAmPro && !shut) {
    const pr = read(await sb.from('pros').select('trade, license_status').eq('id', me.id).maybeSingle());
    const open = read<any[] | null>(await sb.from('bookings').select(`id, pro_id, starts_at, status, hours, trip_fee, urgent_fee, quote_id, price_estimate, price_usual, price_whole, price_by, ref_photo_id, ${JOB_NAME_COLS}`).eq('pro_id', me.id).eq('client_id', cc.client_id).not('status', 'in', '(done,cancelled)').order('starts_at'));
    // The license the database checks for a quote (0078): a new job, the pro's own or current company's license for this
    // trade; a change quote, the license that covers that job (a job of a team the pro left keeps that team's license).
    const [works, jobLic] = await Promise.all([
      sb.rpc('pro_works_licensed', { p: me.id }).then((r) => read(r)),
      Promise.all((open ?? []).map(async (b: any) => [b.id, Boolean(read(await sb.rpc('my_job_licensed', { bid: b.id })))] as const)),
    ]);
    licensed = Boolean(works); const licOf = Object.fromEntries(jobLic);
    snippets = [...new Set(((extra(await sb.from('pro_snippets').select('body').order('id')) ?? []) as { body: string }[]).map((x) => x.body.trim()))]; // the same words saved twice are one button
    const myPrices = read(await sb.from('pro_services').select('service_id, price').eq('pro_id', me.id));
    prices = Object.fromEntries((myPrices ?? []).filter((x) => x.price != null).map((x) => [x.service_id, Number(x.price)]));
    // the key of the send that made each of my quotes: the form knows the quote of its own send by it (Codex Part 6 review 33)
    const keyOf = new Map(((qs ?? []) as any[]).filter((q) => q.pro_id === me.id && q.submit_key).map((q) => [q.id as string, q.submit_key as string]));
    quoteForm = <QuoteForm conv={id} me={me.id} recent={quotes.map((q) => ({ id: q.id, title: q.title, at: q.at, key: keyOf.get(q.id) ?? null }))} licensed={licensed} checking={pr?.license_status === 'pending'} job={typeof spx.job === 'string' ? spx.job : undefined}
      openQuotes={quotes.filter((q) => q.status === 'sent' && !q.bookingId).map((q) => ({ id: q.id, title: q.title, total: q.total, version: q.version, lines: q.lines, includes: q.includes, notes: q.notes, service: q.service ?? null, permit: q.permit ?? null, hours: q.hours ?? null, duration: q.duration ?? null, validUntil: q.validUntil ?? null }))} services={SERVICES.filter((s) => s.trade === pr?.trade).map((s) => ({ id: s.id, label: svcName(s, lang), name: s.name, price: prices[s.id] ?? null, unit: perPiece(s) ? priceUnit(s) : null }))}
      jobs={(open ?? []).map((b: any) => ({ id: b.id, licensed: licOf[b.id] ?? false, agreed: Boolean(b.quote_id), fee: Number(b.trip_fee) || null, urgent: Number(b.urgent_fee) || null, svc: b.service_id, price: proPrice(b), unit: priceFrom(b) ? ownUnit(b) ?? '' : null, name: jobName(b, 'en', ''), hours: b.hours, now: quotes.filter((q) => q.bookingId === b.id && (q.status === 'sent' || q.status === 'accepted')).pop() ?? null, label: `${jobName(b, lang, tr('Job'))}${b.starts_at ? ' · ' + new Date(b.starts_at).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: 'short', day: 'numeric' }) : ''}` }))} />;
  }
  // "Pass the job": the latest suggestion in this chat, and the pro's own colleagues to pick from
  const isClientChat = Boolean(cc.pro_id && !cc.peer_id && !cc.company_id && !colleagueChat);
  const ho = isClientChat ? read<any[] | null>(await sb.from('handoffs').select('id, status, note, from_pro, to_pro, new_conversation_id, to:pros!handoffs_to_pro_fkey(display_name, slug)').eq('conversation_id', id).order('created_at', { ascending: false }).limit(1))?.[0] ?? null : null;
  // Passing the job on cancels nothing: what stands between the client and the first pro is said on both sides, before the yes and after it (answer_handoff
  // tells the first pro of the same visits).
  const stands = isClientChat && (iAmPro || iAmClient) ? ((visits ?? []) as any[]).filter((b) => b.pro_id === cc.pro_id && !b.company_id && ['needs_time', 'requested', 'confirmed'].includes(b.status) && !requestClosing(b)
    && (!b.starts_at || Date.parse(b.starts_at) > Date.now())).slice(0, 3) : [];
  const Stands = ({ say }: { say: [timed: string, open: string] }) => stands.length > 0 && <span className="sm">{stands.map((b) => <span key={b.id} style={{ display: 'block' }}>
    {tr(say[b.starts_at ? 0 : 1], { name: other, time: b.starts_at ? inlineSlot(b.starts_at, tr, lang) : '' })}{' '}<Link className="tap" href={`/orders/${b.id}`}>{tr(b.starts_at ? 'Open the visit' : 'Open the order')}{'\u00a0'}→</Link></span>)}</span>;
  const colleagues = iAmPro ? ((read<any[] | null>(await sb.from('pro_contacts').select('colleague:pros!pro_contacts_colleague_id_fkey(id, display_name, status)').eq('pro_id', me.id).order('created_at').limit(60)) ?? []).map((x) => x.colleague).filter((x) => x?.status === 'verified')) : [];
  // A technician does not give the company's client away: the database says whose office decides (client_office), and refuses it (offer_handoff).
  // An open visit from it: "I can’t make it" stands on its order until the work starts. Else a word to the office, where they are still on its team.
  const theirs = iAmPro && isClientChat ? (read(await sb.rpc('client_office', { cl: cc.client_id })) as string | null) : null;
  const officeVisit = theirs ? [visit, ...((visits ?? []) as any[])].find((b) => b?.company_id === theirs && b.pro_id === me.id && b.status !== 'in_progress') ?? null : null;
  const officeClient = theirs && !officeVisit ? me.companies.find((c) => c.id === theirs) ?? null : null, leftOffice = Boolean(theirs && !officeVisit && !officeClient);
  // The client's newest job with this pro was done for a company, and the pro is not with it any more: its office answers for that job (0109).
  const was = iAmClient && cc.pro && isClientChat ? extra(await sb.from('bookings').select('id, status, company_id, company_name, company:companies(slug, name)').eq('client_id', me.id).eq('pro_id', cc.pro_id)
    .in('status', ['confirmed', 'on_the_way', 'in_progress', 'done']).order('created_at', { ascending: false }).limit(1).maybeSingle()) as any : null;
  const formerFirm = was?.company_id && was.company_id !== cc.pro.company_id && was.status === 'done' ? { order: was.id as string, name: (was.company?.name ?? was.company_name ?? tr('the company')) as string, slug: (was.company?.slug ?? null) as string | null } : null;
  // "Question about this bill?" opens this chat with the invoice named in the box (the client's own invoice only).
  const about = spx.inv && /^[0-9a-f-]{36}$/.test(spx.inv) ? (extra(await sb.from('invoices').select('number, client_id').eq('id', spx.inv).maybeSingle()) as any) : null;
  const prefill = about && about.client_id === me.id && about.client_id === cc.client_id ? `${tr('About invoice {n}:', { n: about.number })} ` : undefined;
  // "Need a hand on this job?" in a chat with a client: may I bring a helper (0097), and my confirmed visit with this client
  const mayHelp = iAmPro && isClientChat && !shut && !leftOffice ? await mayInvite(me.id) : null; const office = me.companies.find((c) => c.id === me.pro?.company_id)?.slug;
  const helpByOffice = mayHelp !== 'yes' && Boolean(officeVisit || officeClient); // (without a license of the company too: "Cannot take it?" is not there)
  const helpVisit = mayHelp === 'yes' ? (read<any[] | null>(await sb.from('bookings').select('id').eq('pro_id', me.id).eq('client_id', cc.client_id).is('company_id', null).in('status', ['confirmed', 'on_the_way', 'in_progress'])
    .gt('starts_at', new Date(Date.now() - 6 * 36e5).toISOString()).order('starts_at').limit(1))?.[0]?.id as string | undefined) : undefined; // (one that was never closed is not the next one)
  // A business (the pro or the company office) writing to a client: its messages are checked for deals for reviews (0078).
  // A chat of colleagues is not checked (as in the database).
  const business = !cc.peer_id && !iAmClient && !colleagueChat;
  // California: a pro without a contractor license may not take a job of $1,000 or more, or with a permit. A client who asks
  // this very pro for one gets a calm line under what they type, and a quiet one under the message once it is sent; the
  // pro sees it too, until they answer. Not between colleagues: a pro asking another for a hand is no client.
  const facts = !cc.peer_id && !colleagueChat && !ownOffice && !shut && (iAmClient || (iAmPro && !licensed)) ? await noLicense(sb, cc) : null;
  const beyond = facts ? lastAsked(id, msgs ?? [], cc.client_id, facts) : null; const at = beyond ? (msgs ?? []).findIndex((m: any) => m.id === beyond.id) : -1;
  const answered = iAmPro && at >= 0 && ((msgs ?? []).slice(0, at).some((m: any) => m.sender_id === me.id && !m.auto) || (qs ?? []).some((q: any) => q.created_at > msgs![at].created_at));
  const asked = beyond && !answered ? { ...beyond, job: svcName(serviceById(beyond.svc), lang) } : null;
  // The pro's or the company's page (none when the client can no longer see it, e.g. a profile that was taken down).
  // A colleague's page is a tap away for both of them; "Book" is for clients, and only where a visit can be asked for now
  // (as on those pages): not with a pro who stopped taking new jobs or may take none, not with a company that has nobody to send, not with one's own office.
  const mate = colleagueChat ? (iAmClient ? cc.pro : cc.mate) : null;
  const resting = iAmClient && cc.pro && !colleagueChat ? read(await sb.rpc('pro_accepting', { p_id: cc.pro.id })) === false : false, barred = Boolean(iAmClient && cc.pro && facts && minBars(facts));
  const target = colleagueChat ? (mate ? { page: `/pro/${mate.slug}`, book: null } : null) : cc.team ? (cc.team.slug ? { page: `/pro/${cc.team.slug}`, book: null } : null)
    : cc.peer_id || !iAmClient ? null : cc.pro ? { page: `/pro/${cc.pro.slug}`, book: resting || barred ? null : `pro=${cc.pro.slug}` }
    : cc.company ? { page: `/company/${cc.company.slug}`, book: !ownOffice && (await officeBookable(sb, cc.company_id)) ? `company=${cc.company.slug}` : null } : null;
  // Two pros: the jobs they invited each other to, and a new invite.
  const [jobs, mayAsk] = mate?.id && me.pro?.status === 'verified' ? await Promise.all([invitesWith(mate.id), mayInvite(me.id)]) : [[], null];
  // In an office chat the name of the colleague stands beside "Office": several people of a company answer there.
  const staff = cc.company_id ? [...new Set((msgs ?? []).map((m: any) => m.sender_id as string))].filter((x) => x !== cc.client_id && x !== me.id) : [];
  const names = new Map(await Promise.all(staff.map(async (x) => { const n = extra(await sb.rpc('public_name', { uid: x })) as string | null; return [x, n && n !== 'NovaFides member' ? tr('Office: {name}', { name: n }) : tr('Office')] as const; })));
  // The price of the visit above the chat, in the words of its order page: a company's office reads that the technician sends the quote.
  const vq = visit && noPriceWords(visit, 'pro') ? read(await sb.from('quotes').select('status, valid_until').eq('booking_id', visit.id)) : null;
  const noPrice = visit ? noPriceWords(visit, iAmClient ? 'client' : iAmPro ? 'pro' : 'office', quoteWaits(vq as any[] | null, pacificToday())) : '';
  // What became of my report (0103). It stands by the message box, where the note about the answer leads; a month later only under "Block or report".
  const reports = ((read(await sb.rpc('my_chat_report', { conv: id })) ?? []) as { status: string; resolution: string | null; created_at: string; decided_at: string | null; body: string | null }[]).map((r, _i, all) => { const day = momentDayWords(r.created_at, lang);
    return { ...r, say: r.status === 'open' ? tr('Report sent ({day}). NovaFides is looking at this chat and answers here within 3 business days.', { day })
      : r.resolution ? tr('Your report ({day}). The answer of NovaFides: “{words}”', { day, words: r.resolution }) : tr('NovaFides looked at your report ({day}) and closed it.', { day }), mine: all.length > 1 && r.body ? (r.body.length > 90 ? `${r.body.slice(0, 88).trimEnd()}…` : r.body) : '' }; });
  const wrote = (x: string) => x && <span className="mu xs" style={{ display: 'block' }}>{tr('You wrote')}: <span lang={textLang(x)}>{tr('“{q}”', { q: x })}</span></span>;
  const paused = resting && !visit && !shut; const first = callName(cc.pro?.display_name ?? other);
  // By the message box, where the page opens: what was just sent, and what to know before writing.
  const notes = <>
    {spx.sent === 'estimate' && <><div className="note">✓ {tr('Sent to {name} only. They answer here or send a quote you can accept.', { name: other })}</div>
      <NextSteps tr={tr} now={1} steps={['Request sent', 'The pro answers with a price and how long it takes', 'You accept the price and pick a day']} /></>}
    {spx.sent === 'callback' && <><div className="note">✓ {tr(spx.same === '1' ? '{name} has this request already: it is in the chat. Nothing was sent twice.' : paused ? 'Your call-back request is in the chat. {name} is not taking new jobs right now, so the call may come later.'
        : '{name} got your call-back request with your number and convenient time. You can also write here.', { name: first })}</div>
      <NextSteps tr={tr} now={1} steps={['Request sent', 'The pro calls you back', 'You agree on the price and the day']} /></>}
    {paused && spx.sent !== 'callback' && <div className="note" role="note">⏸ {tr('{name} is not taking new jobs right now and may not answer soon. You can still write.', { name: first })}</div>}
    {barred && !visit && !paused && <div className="note" role="note">⚠ {tr(minWhy(facts!), { name: first, sum: usd(facts!.minJob!) })} {tr('You can still write.')}</div>}
    {reports.filter((r) => r.status === 'open' || Date.now() - Date.parse(r.decided_at ?? r.created_at) < 30 * 864e5).map((r, i) => <p key={i} className="mu sm chat-report" role="note" style={{ margin: 0 }}>{r.say}{wrote(r.mine)}</p>)}
  </>;
  // The pro and the office also open the chat themselves, from a visit (open_job_chat, 0091, 0106): with a visit between the two the words invite to write.
  const silent = (iAmPro || iAmOffice) && !(msgs ?? []).length && !quotes.length; const job = silent ? read(await sb.from('bookings').select('id').eq('client_id', cc.client_id).or(between).limit(1)) : null;
  const empty = tr(cc.peer_id ? 'Say hello, or ask whom they recommend. You can send photos.' : colleagueChat ? 'Ask for advice, send a photo or agree on a job you do together.'
    : ownOffice ? 'Write to your office: about a visit, a day off, or what you need for a job.' : iAmClient ? 'Describe the job, ask about price or time. You can send photos.'
    : job?.length ? (iAmPro ? 'Write to the client or send a quote: the client gets a notification.' : 'Write to the client: they get a notification.')
    : cc.team ? 'Your colleague has not written yet. You can write first: they get a notification.'
    : 'The client opened this chat and has not written yet. Their first message will stand here.');
  return (
    <section className="sec pad chat-page"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/messages">{tr('Messages')}</Link></div>
      <h1 className="pt" style={{ marginBottom: 4 }}>{other}</h1>
      {(target || cc.team?.public_phone) && <p className="sm chat-peer" style={{ marginTop: 0 }}>{target && <Link href={target.page}>{tr('Profile')}</Link>}{target?.book && <> · <Link href={`/book?${target.book}`}>{tr('Book')}</Link></>}
        {cc.team?.public_phone && <>{target && ' · '}<a href={`tel:${cc.team.public_phone.replace(/[^\d+]/g, '')}`} aria-label={`${tr('Call')}: ${other}, ${cc.team.public_phone}`}>📞 <span className="num">{cc.team.public_phone}</span></a></>}</p>}
      {teamChat && <p className="mu xs" style={{ marginTop: 0 }}>{cc.team ? tr(cc.team.role === 'technician' ? 'Your technician. The whole office reads this chat.' : 'Your colleague from the office. The whole office reads this chat.') : tr('Your office: the owner and the managers read this chat.')}</p>}
      {colleagueChat && <p className="mu xs" style={{ marginTop: 0 }}>{tr('Chat between pros.')} <Link href="/friends?tab=friends">{tr('My pro friends')}</Link>{mate && mayAsk === 'yes' && !blocked && <> · <Link href={`/friends/invite?to=${mate.slug}`}>🗓 {tr('Invite to a job')}</Link></>}</p>}
      {visit && <p className="note sm chat-visit" style={{ margin: '10px 0 8px' }}>🗓 <Link href={`/orders/${visit.id}`}><b>{jobName(visit, lang, tr('Job'))}</b></Link> · {[...(visit.starts_at ? slotLabel(visit.starts_at, tr) : []), tr(orderPhrase(visit, iAmClient ? 'client' : iAmPro ? 'pro' : 'office').text)].join(' · ')}
        {noPrice && <span className="mu xs" style={{ display: 'block' }}>{tr(noPrice)}</span>}</p>}
      {jobs.length > 0 && <div className="list chat-jobs" style={{ gap: 6 }}>{jobs.map((v) => <InviteLine key={v.id} v={v} tr={tr} />)}</div>}
      {cc.peer_id && <p className="mu xs" style={{ marginTop: 0 }}>{tr('Neighbor chat.')} <Link href="/neighbors">{tr('Neighbors')}</Link></p>}
      {otherId && <details className="notes-box chat-safety" id="report" open={spx.report === 'scam'}>
        <summary className="xs mu">⋯ {tr('Block or report')}</summary>
        <div className="list" style={{ gap: 10, marginTop: 8, justifyItems: 'start' }}>
          {!blocked && <BlockPerson id={otherId} name={other} blocked={false} back={`/messages/${id}`} pros={colleagueChat} office={iAmOffice && 'chat'} tr={tr} className="btn ghost sm" />}
          {reports.map((r, i) => <p key={i} className="sm" style={{ margin: 0 }}>{r.say}{wrote(r.mine)}</p>)}
          {!reports.some((r) => r.status === 'open') && <ActionForm action={reportUser} draft={`report_chat_${id}`} className="list" style={{ gap: 8 }} okText>
            <input type="hidden" name="conv" value={id} />
            <label className="sm">{tr('Report to NovaFides')} <select className="inp" name="kind" defaultValue={spx.report === 'scam' ? 'scam' : ''} required style={{ width: 'auto', maxWidth: '100%', padding: '6px 8px' }}><option value="" disabled>{tr('What happened?')}</option>
              {[['rude', 'Insults or threats'], ['spam', 'Advertising or spam'], ['scam', 'Asks for money, gift cards or codes'], ['unsafe', 'Unsafe behavior'], ['other', 'Something else']].map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select></label>
            <label className="f sm">{tr('What happened, in your own words')}<textarea className="inp" name="details" required minLength={5} maxLength={1000} style={{ minHeight: 56 }} /></label>
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Submit report')}</button>
          </ActionForm>}
        </div>
      </details>}
      {ho && cc.client_id === me.id && ho.status === 'asked' && <div className="card handoff" key={ho.id}>
        <b>🤝 {tr('{name} cannot take this job and suggests a colleague', { name: other })}</b>
        <span><Link href={`/pro/${ho.to?.slug}`} target="_blank"><b>{ho.to?.display_name}</b></Link> · <Link href={`/pro/${ho.to?.slug}`} target="_blank">{tr('See the profile')}</Link></span>
        {ho.note && <span className="mu sm" lang={textLang(ho.note)} style={{ whiteSpace: 'pre-wrap' }}>{tr('“{q}”', { q: ho.note })}</span>}
        <span className="mu xs">{tr('If you agree, a chat with {name} opens and they see this note. Your phone and address are not passed on. If not, nothing changes.', { name: ho.to?.display_name ?? '' })}</span>
        <Stands say={['A yes does not cancel your visit with {name} ({time}). If you do not need it, cancel it on its page.', 'A yes does not close your request to {name}. If you do not need it, cancel it on its page.']} />
        <div className="chips">
          <Press action={answerHandoff}><input type="hidden" name="id" value={ho.id} /><input type="hidden" name="conv" value={id} /><input type="hidden" name="yes" value="1" /><button className="btn sm">{tr('Yes, open a chat with {name}', { name: callName(ho.to?.display_name ?? '') })}</button></Press>
          <Press action={answerHandoff}><input type="hidden" name="id" value={ho.id} /><input type="hidden" name="conv" value={id} /><button className="btn ghost sm">{tr('No, thanks')}</button></Press>
        </div>
      </div>}
      {ho && cc.client_id === me.id && ho.status === 'agreed' && <div className="note">🤝 {tr('This job was passed to {name}.', { name: ho.to?.display_name ?? '' })}{ho.new_conversation_id && <> <Link href={`/messages/${ho.new_conversation_id}`}>{tr('Open the chat')}</Link></>}
        <Stands say={['Your visit with {name} ({time}) still stands. If you do not need it, cancel it on its page.', 'Your request to {name} is still open. If you do not need it, cancel it on its page.']} /></div>}
      {ho && iAmPro && ho.status !== 'withdrawn' && <div className="note">🤝 {tr(ho.status === 'asked' ? 'You suggested {name}. Waiting for the client to answer.' : ho.status === 'agreed' ? 'The client agreed: the job went to {name}.' : 'The client preferred not to be passed to {name}.', { name: ho.to?.display_name ?? '' })}
        {ho.status === 'asked' && <Press action={withdrawHandoff}><input type="hidden" name="id" value={ho.id} /><input type="hidden" name="conv" value={id} /><button className="linkbtn">{tr('Take it back')}</button></Press>}
        {ho.status === 'asked' ? <Stands say={['Your visit ({time}) stands until one of you cancels it. If the client agrees and you are not coming, cancel it on its page.', 'This job stays yours until one of you cancels it. If the client agrees, cancel it on its page.']} />
          : ho.status === 'agreed' && <Stands say={['Your visit ({time}) still stands. If you are not coming, cancel it on its page.', 'This job is still open on your side. If you are not doing it, cancel it on its page.']} />}</div>}
      {formerFirm && <div className="note sm" role="note" style={{ margin: '6px 0 0' }}>{tr('{name} is not with {company} any more. Questions and payments for the job they did for {company} go to its office.', { name: first, company: formerFirm.name })}{' '}
        {formerFirm.slug ? <Press action={openChat} nav><input type="hidden" name="company" value={formerFirm.slug} /><button className="linkbtn">💬 {tr('Write to the office')}</button></Press> : <Link className="tap" href={`/orders/${formerFirm.order}`}>{tr('Open the order')}{'\u00a0'}→</Link>}</div>}
      {!shut && officeVisit && <p className="note sm" role="note" style={{ margin: '6px 0 0' }}>{tr(OFFICE_JOB)} <Link className="tap" href={`/orders/${officeVisit.id}`}>{tr('Open the order')}{'\u00a0'}→</Link></p>}
      {!shut && officeClient && <div className="note sm" role="note" style={{ margin: '6px 0 0' }}>{tr('This client came from your office. If they need something you can’t do, tell the office.')}
        <Press action={openChat} nav><input type="hidden" name="company" value={officeClient.slug} /><button className="linkbtn">💬 {tr('Write to the office')}</button></Press></div>}
      {!shut && leftOffice && <p className="note sm" role="note" style={{ margin: '6px 0 0' }}>{tr('This client came to you through a company: its office decides who comes.')}</p>}
      {iAmPro && isClientChat && !shut && !theirs && ho?.status !== 'asked' && <details className="notes-box handoff-box">
        <summary className="xs mu">🤝 {tr('Cannot take it? Pass the job to a colleague')}</summary>
        {colleagues.length ? <ActionForm action={offerHandoff} draft={`handoff_${id}`} className="list" style={{ gap: 8, marginTop: 8 }} okText>
          <input type="hidden" name="conv" value={id} />
          <select className="inp" name="colleague" defaultValue="" required aria-label={tr('Colleague')}><option value="" disabled>{tr('Pick a colleague')}</option>
            {colleagues.map((x: any) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select>
          <textarea className="inp" name="note" maxLength={600} style={{ minHeight: 56 }} placeholder={tr('What the job is, in a few words. No client name, phone or address.')} />
          <OpenText names="note" say="Your client reads this first, then the colleague." quiet />
          <span className="mu xs">{tr('The client is asked first. Your colleague sees the job only after the client agrees.')}{stands.length > 0 && ` ${tr('It does not cancel your visit: do that on its page.')}`}</span>
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Ask the client')}</button>
        </ActionForm> : <p className="mu sm">{tr('Add a pro to your friends first: open their page and press “Add as a friend”.')}</p>}
      </details>}
      {/* Bringing a helper: only a pro with a contractor license, or who runs a licensed company, may (7048); a technician's office decides. */}
      {mayHelp && <details className="notes-box help-box" id="help">
          <summary className="xs mu">🧰 {tr('Need a hand on this job?')}</summary>
          {mayHelp === 'pending' && !helpByOffice ? <p className="sm" style={{ marginTop: 8 }}>{tr('NovaFides is still checking your contractor license. The invite form opens after the check.')}</p>
            : mayHelp === 'license' && !helpByOffice ? <p className="sm" style={{ marginTop: 8 }}>{tr('For contractor work: without a contractor license the job must stay under $1,000, with no building permit and no hired helper (California Business and Professions Code 7048). If it needs more hands, pass it to a colleague: “Cannot take it?” above.')}</p>
            : mayHelp !== 'yes' ? <div className="list" style={{ gap: 8, marginTop: 8 }}><span className="sm">{tr(mayHelp === 'office' ? 'You work for a company, so its office decides who comes to its jobs. Write to the office what help you need and when.' : 'Your company’s office decides who comes to its jobs. Write to the office.')}</span>
                {office && <Press action={openChat} nav><input type="hidden" name="company" value={office} /><button className="btn ghost sm">💬 {tr('Write to the office')}</button></Press>}</div>
            : <div className="list" style={{ gap: 8, marginTop: 8 }}>
                <span className="sm">{tr('Invite a colleague: day, time, what to do and the pay. They answer “Yes” or “Can’t make it”, and see the address only after a “Yes”.')} {helpVisit && tr('Your client then sees who comes with you.')}</span>
                <Link className="btn ghost sm" style={{ alignSelf: 'flex-start' }} href={`/friends/invite${helpVisit ? `?job=${helpVisit}` : ''}`}>{tr('Invite a colleague to a job')} →</Link>
              </div>}
        </details>}
      <Thread id={id} title={other} empty={empty} notes={notes} shut={shut} today={pacificToday()} prefill={prefill} booked={(bk ?? []).length > 0 || Boolean(cc.peer_id) || colleagueChat || teamChat} quotes={quotes} role={cc.pro_id && !iAmClient && !cc.peer_id ? 'pro' : 'client'} mine={cc.pro_id === me.id} business={business} quoteForm={quoteForm} snippets={snippets} askName={iAmClient && !cc.peer_id && !ownOffice && !me.name.trim()} notePro={iAmClient ? facts : null} asked={asked}
        me={me.id} messages={[...(msgs ?? [])].reverse().map((m: any) => ({ m, call: callPhone(m.body) })).map(({ m, call }) => ({ id: m.id, body: messageText(m.body, tr, lang), photo: ourFile(m.photo_url), mine: m.sender_id === me.id, ours: m.sender_id === me.id || (iAmOffice && m.sender_id !== cc.client_id), at: m.created_at, flagged: m.flagged && !call && !teamChat, // (the site's own call-back form asked for that phone; a team gives each other theirs)
          who: names.get(m.sender_id) ?? other, auto: Boolean(m.auto), scam: Boolean(m.scam), call: iAmPro || iAmOffice ? call : null }))} />
    </div></section>
  );
}
