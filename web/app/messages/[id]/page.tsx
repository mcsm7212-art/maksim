import ActionForm from '@/components/ActionForm';
import { BLOCK_STOPS } from '@/components/BlockPerson';
import { answerHandoff, askHelp, blockUser, offerHandoff, reportUser, withdrawHandoff } from '../actions';
import { sendTargets } from '@/lib/social';
import { SITE } from '@/lib/seo';
import NextSteps from '@/components/NextSteps';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import Thread from './Thread';
import QuoteForm from '@/components/QuoteForm';
import type { NotePro } from '@/components/LicenseNote';
import { SERVICES, serviceById } from '@/lib/catalog';
import { cslbNo } from '@/lib/claims';
import { callName } from '@/lib/display-name';
import { askedBeyond } from '@/lib/license-note';
import { getLang } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import { getT } from '@/lib/i18n';
import { pacificToday, TZ } from '@/lib/time';
import { quoteViews } from '@/lib/quote-views';
import { namedPrice } from '@/lib/order-price';
import { cache } from 'react';
import type { Metadata, Viewport } from 'next';
import type { T } from '@/lib/i18n-core';

/* eslint-disable @typescript-eslint/no-explicit-any */
// Android phones: the keyboard shrinks the page instead of covering the message box (iPhones ignore it; the chat moves
// the box above their keyboard itself).
export const viewport: Viewport = { interactiveWidget: 'resizes-content' };
// The chat and the other person's name, shared by the tab title and the page (one look-up per visit).
const loadChat = cache(async (id: string) => {
  const me = await getMe(); if (!me) return null;
  const sb = await supabaseServer();
  const { data: c } = await sb.from('conversations')
    .select('id, client_id, pro_id, company_id, peer_id, between_pros, pro:pros(display_name, slug), company:companies(name, slug), client:profiles!conversations_client_id_fkey(full_name)')
    .eq('id', id).maybeSingle();
  if (!c) return null;
  const cc = c as any;
  // A chat of two pros with no work between them (between_pros, 0093: the database says which, and its rules read the same
  // answer). Who opened it does not matter: each side sees the other one's name and page, and nobody is "the client".
  if (cc.between_pros && cc.client_id !== me.id) cc.mate = (await sb.from('pros').select('display_name, slug').eq('id', cc.client_id).maybeSingle()).data;
  const other = cc.client_id === me.id ? cc.peer_id : cc.client_id;
  const peerName = cc.peer_id || (cc.between_pros && cc.client_id !== me.id && !cc.mate) ? ((await sb.rpc('public_name', { uid: other })).data as string) : cc.mate?.display_name ?? null;
  return { me, cc, peerName };
});
/** Whom the chat is with: a neighbor's short public name, the pro (a colleague, whoever opened the chat) or the company
 *  office for a client, the client for a pro. */
const otherOf = (cc: any, me: string, peerName: string | null, tr: T): string => (peerName ? peerName
  : cc.client_id === me ? (cc.pro?.display_name ?? (cc.company ? tr('{name} office', { name: cc.company.name }) : tr('Pro'))) : (cc.client?.full_name || tr('Client')));
/** What the license rule reads about the business of this chat when it has no contractor license NovaFides checked (their
 *  own or their company's, decided as in lib/data): the trade, the smallest job, the own prices by job. All of it already
 *  stands on their public page. With a license every job is open to them: null, and nothing goes to the browser. */
async function noLicense(sb: Awaited<ReturnType<typeof supabaseServer>>, cc: any): Promise<NotePro | null> {
  // An office chat: a company without a license is one person working for themselves, so that person's facts are the ones.
  const { data } = await sb.from('pros').select('display_name, trade, license_status, license_no, min_job, company:companies(status, license_no), pro_services(service_id, price, active)')
    .eq(cc.pro_id ? 'id' : 'company_id', cc.pro_id ?? cc.company_id).limit(1);
  const p = data?.[0] as any; if (!p) return null;
  const license = (p.company?.status === 'verified' ? cslbNo(p.company.license_no) : null) ?? (p.license_status === 'verified' ? cslbNo(p.license_no) : null);
  if (license && p.trade !== 'handyman') return null;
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
  const x = isLive() ? await loadChat(id) : null;
  return { title: x ? tr('Chat with {name}', { name: otherOf(x.cc, x.me.id, x.peerName, tr) }) : tr('Chat') };
}
export default async function Chat({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; sent?: string; help?: string; inv?: string; report?: string; job?: string | string[] }> }) {
  if (!isLive()) redirect('/messages');
  const me = await getMe();
  const { id } = await params;
  if (!me) redirect(`/login?next=/messages/${id}`);
  const sb = await supabaseServer();
  const loaded = await loadChat(id);
  if (!loaded) notFound();
  const { cc, peerName } = loaded;
  // Opening the chat marks its notifications as read (the account page shows unread chats first).
  // (through the database's function, which waits its turn with a manager's removal: 0080, Codex Part 6 reviews 21, 22)
  await sb.rpc('mark_notes_read', { p_link: `/messages/${id}` });
  const [{ data: msgs }, { data: bk }, { data: qs }] = await Promise.all([
    // The newest 300 messages (read newest first, shown oldest first): a long chat opens on its latest words.
    sb.from('messages').select('id, body, photo_url, sender_id, created_at, flagged, auto, scam').eq('conversation_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(300),
    sb.from('bookings').select('id').eq('client_id', cc.client_id).in('status', ['confirmed', 'on_the_way', 'in_progress', 'done'])
      .or(cc.pro_id ? `pro_id.eq.${cc.pro_id}` : `company_id.eq.${cc.company_id}`).limit(1),
    sb.from('quotes').select('*').eq('conversation_id', id).order('created_at'),
  ]);
  const colleagueChat = Boolean(cc.between_pros);
  // the pro whom a client writes to: quotes, "pass the job", ready replies (none of it between two colleagues)
  const iAmPro = Boolean(cc.pro_id && cc.pro_id === me.id && !cc.peer_id && !colleagueChat); const tr = await getT();
  const quotes = quoteViews(qs ?? [], id); const spx = await searchParams; const qErr = spx.q;
  let quoteForm = null; let snippets: string[] = []; let prices: Record<string, number> = {}; let licensed = false;
  if (iAmPro) {
    const lang = await getLang();
    const { data: pr } = await sb.from('pros').select('trade').eq('id', me.id).single();
    const { data: open } = await sb.from('bookings').select('id, service_id, starts_at, status, quote_id, price_estimate, price_usual').eq('pro_id', me.id).eq('client_id', cc.client_id).not('status', 'in', '(done,cancelled)').order('starts_at');
    // The license the database checks for a quote (0078): a new job, the pro's own or current company's license for this
    // trade; a change quote, the license that covers that job (a job of a team the pro left keeps that team's license).
    const [{ data: works }, jobLic] = await Promise.all([
      sb.rpc('pro_works_licensed', { p: me.id }),
      Promise.all((open ?? []).map(async (b: any) => [b.id, Boolean((await sb.rpc('my_job_licensed', { bid: b.id })).data)] as const)),
    ]);
    licensed = Boolean(works); const licOf = Object.fromEntries(jobLic);
    snippets = (((await sb.from('pro_snippets').select('body').order('id')).data ?? []) as { body: string }[]).map((x) => x.body);
    const { data: myPrices } = await sb.from('pro_services').select('service_id, price').eq('pro_id', me.id);
    prices = Object.fromEntries((myPrices ?? []).filter((x) => x.price != null).map((x) => [x.service_id, Number(x.price)]));
    // the key of the send that made each of my quotes: the form knows the quote of its own send by it (Codex Part 6 review 33)
    const keyOf = new Map(((qs ?? []) as any[]).filter((q) => q.pro_id === me.id && q.submit_key).map((q) => [q.id as string, q.submit_key as string]));
    quoteForm = <QuoteForm conv={id} me={me.id} recent={quotes.map((q) => ({ id: q.id, title: q.title, at: q.at, key: keyOf.get(q.id) ?? null }))} licensed={licensed} job={typeof spx.job === 'string' ? spx.job : undefined}
      openQuotes={quotes.filter((q) => q.status === 'sent' && !q.bookingId).map((q) => ({ id: q.id, title: q.title, total: q.total, version: q.version, lines: q.lines, includes: q.includes, notes: q.notes, service: q.service ?? null, permit: q.permit ?? null, duration: q.duration ?? null, validUntil: q.validUntil ?? null }))} services={SERVICES.filter((s) => s.trade === pr?.trade).map((s) => ({ id: s.id, label: svcName(s, lang), name: s.name, price: prices[s.id] ?? null }))}
      jobs={(open ?? []).map((b: any) => ({ id: b.id, licensed: licOf[b.id] ?? false, agreed: Boolean(b.quote_id), svc: b.service_id, price: namedPrice(b), label: `${svcName(SERVICES.find((s) => s.id === b.service_id), lang) || tr('Job')}${b.starts_at ? ' · ' + new Date(b.starts_at).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: 'short', day: 'numeric' }) : ''}` }))} />;
  }
  // "Pass the job": the latest suggestion in this chat, and the pro's own colleagues to pick from
  const isClientChat = Boolean(cc.pro_id && !cc.peer_id && !cc.company_id && !colleagueChat);
  const ho = isClientChat ? ((await sb.from('handoffs').select('id, status, note, from_pro, to_pro, new_conversation_id, to:pros!handoffs_to_pro_fkey(display_name, slug)').eq('conversation_id', id).order('created_at', { ascending: false }).limit(1)).data?.[0] as any) ?? null : null;
  const colleagues = iAmPro ? ((((await sb.from('pro_contacts').select('colleague:pros!pro_contacts_colleague_id_fkey(id, display_name, status)').eq('pro_id', me.id).order('created_at').limit(60)).data ?? []) as any[]).map((x) => x.colleague).filter((x) => x?.status === 'verified')) : [];
  // "Question about this bill?" opens this chat with the invoice named in the box (the client's own invoice only).
  const about = spx.inv && /^[0-9a-f-]{36}$/.test(spx.inv) ? ((await sb.from('invoices').select('number, client_id').eq('id', spx.inv).maybeSingle()).data as any) : null;
  const prefill = about && about.client_id === me.id && about.client_id === cc.client_id ? `${tr('About invoice {n}:', { n: about.number })} ` : undefined;
  // "Ask a pro you know to help": friends and Pros I need, for a pro in a chat with a client
  const people = iAmPro && isClientChat ? (await sendTargets()).filter((x) => x.group !== 'neighbors') : [];
  const E: Record<string, string> = { short: 'Write what the job is, in a few words.', pick: 'Pick who gets it.', closed: 'This pro does not take messages from other pros right now.', error: 'Could not send. Please try again.', license: 'Without a contractor license you may not hire anyone to help on a job. Pass the job to a colleague instead.' };
  const otherId = ((await sb.rpc('chat_other', { cid: id, me: me.id })).data as string | null) ?? null;
  const blocked = otherId ? Boolean((await sb.from('user_blocks').select('blocked_id').eq('blocked_id', otherId).maybeSingle()).data) : false;
  const iAmClient = cc.client_id === me.id;
  // A business (the pro or the company office) writing to a client: its messages are checked for deals for reviews (0078).
  // A chat of colleagues is not checked (as in the database).
  const business = !cc.peer_id && !iAmClient && !colleagueChat;
  const other = otherOf(cc, me.id, peerName, tr);
  // California: a pro without a contractor license may not take a job of $1,000 or more, or with a permit. A client who asks
  // this very pro for one gets a calm line under what they type, and a quiet one under the message once it is sent; the
  // pro sees it too, until they answer. Not between colleagues: a pro asking another for a hand is no client.
  const facts = !cc.peer_id && !colleagueChat && (iAmClient || (iAmPro && !licensed)) ? await noLicense(sb, cc) : null;
  const beyond = facts ? lastAsked(id, msgs ?? [], cc.client_id, facts) : null; const at = beyond ? (msgs ?? []).findIndex((m: any) => m.id === beyond.id) : -1;
  const answered = iAmPro && at >= 0 && ((msgs ?? []).slice(0, at).some((m: any) => m.sender_id === me.id && !m.auto) || (qs ?? []).some((q: any) => q.created_at > msgs![at].created_at));
  const asked = beyond && !answered ? { ...beyond, job: svcName(serviceById(beyond.svc), await getLang()) } : null;
  // The pro's or the company's page (none when the client can no longer see it, e.g. a profile that was taken down).
  // A colleague's page is a tap away for both of them; "Book" is for clients.
  const mate = colleagueChat ? (iAmClient ? cc.pro : cc.mate) : null;
  const target = colleagueChat ? (mate ? { page: `/pro/${mate.slug}`, book: null } : null)
    : cc.peer_id || !iAmClient ? null : cc.pro ? { page: `/pro/${cc.pro.slug}`, book: `pro=${cc.pro.slug}` }
    : cc.company ? { page: `/company/${cc.company.slug}`, book: `company=${cc.company.slug}` } : null;
  return (
    <section className="sec pad chat-page"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/messages">{tr('Messages')}</Link></div>
      <h1 className="pt" style={{ marginBottom: 4 }}>{other}</h1>
      {target && <p className="sm chat-peer" style={{ marginTop: 0 }}><Link href={target.page}>{tr('Profile')}</Link>{target.book && <> · <Link href={`/book?${target.book}`}>{tr('Book')}</Link></>}</p>}
      {colleagueChat && <p className="mu xs" style={{ marginTop: 0 }}>{tr('Chat between pros.')} <Link href="/friends?tab=friends">{tr('My pro friends')}</Link></p>}
      {cc.peer_id && <p className="mu xs" style={{ marginTop: 0 }}>{tr('Neighbor chat.')} <Link href="/neighbors">{tr('Neighbors')}</Link></p>}
      {otherId && <details className="notes-box chat-safety" id="report" open={spx.report === 'scam'}>
        <summary className="xs mu">⋯ {tr('Block or report')}</summary>
        <div className="list" style={{ gap: 10, marginTop: 8 }}>
          <form action={blockUser} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="conv" value={id} /><input type="hidden" name="on" value={blocked ? '0' : '1'} />
            <button className="btn ghost sm">{blocked ? `✓ ${tr('Unblock')}` : `🚫 ${tr('Block {name}', { name: other })}`}</button>
            <span className="mu xs">{tr(blocked ? 'You blocked this person: they cannot write to you, comment on your posts, ask to be friends or send you new requests.' : BLOCK_STOPS)}</span></form>
          <ActionForm action={reportUser} className="list" style={{ gap: 8 }} okText>
            <input type="hidden" name="conv" value={id} />
            <label className="sm">{tr('Report to NovaFides')} <select className="inp" name="kind" defaultValue={spx.report === 'scam' ? 'scam' : ''} required style={{ width: 'auto', maxWidth: '100%', padding: '6px 8px' }}><option value="" disabled>{tr('What happened?')}</option>
              {[['rude', 'Insults or threats'], ['spam', 'Advertising or spam'], ['scam', 'Asks for money, gift cards or codes'], ['unsafe', 'Unsafe behavior'], ['other', 'Something else']].map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select></label>
            <textarea className="inp" name="details" maxLength={1000} placeholder={tr('A few words about what happened (optional)')} style={{ minHeight: 56 }} />
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Submit report')}</button>
          </ActionForm>
        </div>
      </details>}
      {ho && cc.client_id === me.id && ho.status === 'asked' && <div className="card handoff">
        <b>🤝 {tr('{name} cannot take this job and suggests a colleague', { name: other })}</b>
        <span><Link href={`/pro/${ho.to?.slug}`} target="_blank"><b>{ho.to?.display_name}</b></Link> · <Link href={`/pro/${ho.to?.slug}`} target="_blank">{tr('See the profile')}</Link></span>
        {ho.note && <span className="mu sm" style={{ whiteSpace: 'pre-wrap' }}>“{ho.note}”</span>}
        <span className="mu xs">{tr('If you agree, a chat with {name} opens and they see this note. Your phone and address are not passed on. If not, nothing changes.', { name: ho.to?.display_name ?? '' })}</span>
        <div className="chips">
          <form action={answerHandoff}><input type="hidden" name="id" value={ho.id} /><input type="hidden" name="conv" value={id} /><input type="hidden" name="yes" value="1" /><button className="btn sm">{tr('Yes, open a chat with {name}', { name: (ho.to?.display_name ?? '').split(' ')[0] })}</button></form>
          <form action={answerHandoff}><input type="hidden" name="id" value={ho.id} /><input type="hidden" name="conv" value={id} /><button className="btn ghost sm">{tr('No, thanks')}</button></form>
        </div>
      </div>}
      {ho && cc.client_id === me.id && ho.status === 'agreed' && <div className="note">🤝 {tr('This job was passed to {name}.', { name: ho.to?.display_name ?? '' })}{ho.new_conversation_id && <> <Link href={`/messages/${ho.new_conversation_id}`}>{tr('Open the chat')}</Link></>}</div>}
      {ho && iAmPro && ho.status !== 'withdrawn' && <div className="note">🤝 {tr(ho.status === 'asked' ? 'You suggested {name}. Waiting for the client to answer.' : ho.status === 'agreed' ? 'The client agreed: the job went to {name}.' : 'The client preferred not to be passed to {name}.', { name: ho.to?.display_name ?? '' })}
        {ho.status === 'asked' && <form action={withdrawHandoff} style={{ display: 'inline' }}><input type="hidden" name="id" value={ho.id} /><input type="hidden" name="conv" value={id} /> <button className="linkbtn">{tr('Take it back')}</button></form>}</div>}
      {iAmPro && isClientChat && ho?.status !== 'asked' && <details className="notes-box handoff-box">
        <summary className="xs mu">🤝 {tr('Cannot take it? Pass the job to a colleague')}</summary>
        {colleagues.length ? <ActionForm action={offerHandoff} className="list" style={{ gap: 8, marginTop: 8 }} okText>
          <input type="hidden" name="conv" value={id} />
          <select className="inp" name="colleague" defaultValue="" required aria-label={tr('Colleague')}><option value="" disabled>{tr('Pick a colleague')}</option>
            {colleagues.map((x: any) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select>
          <textarea className="inp" name="note" maxLength={600} style={{ minHeight: 56 }} placeholder={tr('What the job is, in a few words. No client name, phone or address.')} />
          <span className="mu xs">{tr('The client is asked first. Your colleague sees the job only after the client agrees.')}</span>
          <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Ask the client')}</button>
        </ActionForm> : <p className="mu sm">{tr('Add a pro to your friends first: open their page and press “Add as a friend”.')}</p>}
      </details>}
      {iAmPro && isClientChat && !licensed && <details className="notes-box help-box" id="help" open={Boolean(spx.help)}>
          <summary className="xs mu">🧰 {tr('Need a hand on this job?')}</summary>
          <p className="sm" style={{ marginTop: 8 }}>{tr('Without a contractor license you may not hire anyone to do or help with the job (California Business and Professions Code 7048), and the job must stay under $1,000 with no building permit. If it needs more hands, pass it to a colleague: “Cannot take it?” above.')}</p>
          {spx.help && E[spx.help] && <p className="err sm">{tr(E[spx.help])}</p>}
        </details>}
      {iAmPro && isClientChat && licensed && <details className="notes-box help-box" id="help" open={Boolean(spx.help)}>
          <summary className="xs mu">🧰 {tr('Need a hand? Ask a pro you know to help on this job')}</summary>
          {people.length ? <form action={askHelp} className="list" style={{ gap: 8, marginTop: 8 }}>
            <input type="hidden" name="conv" value={id} />
            <select className="inp" name="to" defaultValue="" required aria-label={tr('Who gets it')}><option value="" disabled>{tr('Who gets it')}</option>
              {(['friends', 'helpers'] as const).map((g) => { const list = people.filter((x) => x.group === g); return list.length ? <optgroup key={g} label={tr(g === 'friends' ? 'Friends' : 'Pros I need')}>{list.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</optgroup> : null; })}
            </select>
            <textarea className="inp" name="note" required minLength={5} maxLength={600} style={{ minHeight: 56 }} placeholder={tr('What the job is, where and when, what help you need. No client name, phone or address.')} />
            <span className="mu xs">{tr('It goes to your colleague in your own chat with them. The client is not told and stays your client. You can add photos in that chat.')}</span>
            {spx.help && E[spx.help] && <p className="err sm">{tr(E[spx.help])}</p>}
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Send to my colleague')}</button>
          </form> : <p className="mu sm">{tr('Add pro friends or Pros I need first.')} <Link href="/friends?tab=helpers">{tr('Pros I need')} →</Link></p>}
        </details>}
      {spx.sent === 'help' && <div className="note">✓ {tr('Sent. Your colleague answers here.')}</div>}
      {blocked && <div className="note">🚫 {tr('You blocked this person: their messages are not accepted.')}</div>}
      {qErr && <p className="err">{tr(qErr)}</p>}
      {spx.sent === 'estimate' && <><div className="note">✓ {tr('Sent to {name} only. They answer here or send a quote you can accept.', { name: other })}</div>
        <NextSteps tr={tr} now={1} steps={['Request sent', 'The pro answers with a price and how long it takes', 'You accept the price and pick a day']} /></>}
      {spx.sent === 'callback' && <><div className="note">✓ {tr('{name} got your call-back request with your number and convenient time. You can also write here.', { name: other })}</div>
        <NextSteps tr={tr} now={1} steps={['Request sent', 'The pro calls you back', 'You agree on the price and the day']} /></>}
      <Thread id={id} title={other} today={pacificToday()} prefill={prefill} booked={(bk ?? []).length > 0 || Boolean(cc.peer_id) || colleagueChat} quotes={quotes} role={cc.pro_id === me.id && !cc.peer_id ? 'pro' : 'client'} mates={colleagueChat} business={business} quoteForm={quoteForm} snippets={snippets} askName={iAmClient && !cc.peer_id && !me.name.trim()} notePro={iAmClient ? facts : null} asked={asked}
        me={me.id} messages={[...(msgs ?? [])].reverse().map((m: any) => ({ id: m.id, body: m.body, photo: m.photo_url, mine: m.sender_id === me.id, at: m.created_at, flagged: m.flagged, who: other, auto: Boolean(m.auto), scam: Boolean(m.scam) }))} />
    </div></section>
  );
}
