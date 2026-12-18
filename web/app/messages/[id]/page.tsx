import ActionForm from '@/components/ActionForm';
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
import { SERVICES } from '@/lib/catalog';
import { getLang } from '@/lib/i18n';
import { svcName } from '@/lib/i18n-core';
import { getT } from '@/lib/i18n';
import { TZ } from '@/lib/time';

export const metadata = { title: 'Chat' };
/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function Chat({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; sent?: string; help?: string }> }) {
  if (!isLive()) redirect('/messages');
  const me = await getMe();
  const { id } = await params;
  if (!me) redirect(`/login?next=/messages/${id}`);
  const sb = await supabaseServer();
  const { data: c } = await sb.from('conversations')
    .select('id, client_id, pro_id, company_id, peer_id, pro:pros(display_name, slug), company:companies(name, slug), client:profiles!conversations_client_id_fkey(full_name)')
    .eq('id', id).maybeSingle();
  if (!c) notFound();
  // Opening the chat marks its notifications as read (the account page shows unread chats first).
  await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', me.id).eq('link', `/messages/${id}`).is('read_at', null);
  const cc = c as any;
  const [{ data: msgs }, { data: bk }, { data: qs }] = await Promise.all([
    // The newest 300 messages (read newest first, shown oldest first): a long chat opens on its latest words.
    sb.from('messages').select('id, body, photo_url, sender_id, created_at, flagged, auto').eq('conversation_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(300),
    sb.from('bookings').select('id').eq('client_id', cc.client_id).in('status', ['confirmed', 'on_the_way', 'in_progress', 'done'])
      .or(cc.pro_id ? `pro_id.eq.${cc.pro_id}` : `company_id.eq.${cc.company_id}`).limit(1),
    sb.from('quotes').select('*').eq('conversation_id', id).order('created_at'),
  ]);
  const iAmPro = Boolean(cc.pro_id && cc.pro_id === me.id && !cc.peer_id);
  const quotes = (qs ?? []).map((q: any) => ({ id: q.id, conv: id, title: q.title, lines: q.lines ?? [], total: Number(q.total), includes: q.includes, notes: q.notes,
    validUntil: q.valid_until, duration: q.duration, license: q.pro_license, version: q.version, status: q.status, bookingId: q.booking_id, at: q.created_at }));
  let quoteForm = null; let snippets: string[] = []; let prices: Record<string, number> = {};
  if (iAmPro) {
    const lang = await getLang();
    const { data: pr } = await sb.from('pros').select('trade').eq('id', me.id).single();
    const { data: open } = await sb.from('bookings').select('id, service_id, starts_at, status').eq('pro_id', me.id).eq('client_id', cc.client_id).not('status', 'in', '(done,cancelled)');
    const { data: lic } = await sb.rpc('pro_license_no', { p: me.id });
    snippets = (((await sb.from('pro_snippets').select('body').order('id')).data ?? []) as { body: string }[]).map((x) => x.body);
    const { data: myPrices } = await sb.from('pro_services').select('service_id, price').eq('pro_id', me.id);
    prices = Object.fromEntries((myPrices ?? []).filter((x) => x.price != null).map((x) => [x.service_id, Number(x.price)]));
    quoteForm = <QuoteForm conv={id} me={me.id} recent={quotes.map((q) => ({ title: q.title, at: q.at }))} licensed={Boolean(lic)} services={SERVICES.filter((s) => s.trade === pr?.trade).map((s) => ({ id: s.id, label: svcName(s, lang), name: s.name, price: prices[s.id] ?? null }))}
      jobs={(open ?? []).map((b: any) => ({ id: b.id, label: `${svcName(SERVICES.find((s) => s.id === b.service_id), lang) || 'Job'}${b.starts_at ? ' · ' + new Date(b.starts_at).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }) : ''}` }))} />;
  }
  // "Pass the job": the latest suggestion in this chat, and the pro's own colleagues to pick from
  const isClientChat = Boolean(cc.pro_id && !cc.peer_id && !cc.company_id);
  const ho = isClientChat ? ((await sb.from('handoffs').select('id, status, note, from_pro, to_pro, new_conversation_id, to:pros!handoffs_to_pro_fkey(display_name, slug)').eq('conversation_id', id).order('created_at', { ascending: false }).limit(1)).data?.[0] as any) ?? null : null;
  const colleagues = iAmPro ? ((((await sb.from('pro_contacts').select('colleague:pros!pro_contacts_colleague_id_fkey(id, display_name, status)').eq('pro_id', me.id).order('created_at').limit(60)).data ?? []) as any[]).map((x) => x.colleague).filter((x) => x?.status === 'verified')) : [];
  const spx = await searchParams; const qErr = spx.q;
  // "Ask a pro you know to help": friends and Pros I need, for a pro in a chat with a client
  const people = iAmPro && isClientChat ? (await sendTargets()).filter((x) => x.group !== 'neighbors') : [];
  const E: Record<string, string> = { short: 'Write what the job is, in a few words.', pick: 'Pick who gets it.', closed: 'This pro does not take messages from colleagues right now.', error: 'Could not send. Please try again.' };
  const otherId = ((await sb.rpc('chat_other', { cid: id, me: me.id })).data as string | null) ?? null;
  const blocked = otherId ? Boolean((await sb.from('user_blocks').select('blocked_id').eq('blocked_id', otherId).maybeSingle()).data) : false;
  const iAmClient = cc.client_id === me.id; const tr = await getT();
  const peerName = cc.peer_id ? ((await sb.rpc('public_name', { uid: iAmClient ? cc.peer_id : cc.client_id })).data as string) : null;
  const other = peerName ? peerName : iAmClient ? (cc.pro?.display_name ?? tr('{name} office', { name: cc.company?.name })) : (cc.client?.full_name || tr('Client'));
  const link = cc.peer_id ? null : iAmClient ? (cc.pro ? `/pro/${cc.pro.slug}` : `/company/${cc.company.slug}`) : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow"><Link href="/messages">{tr('Messages')}</Link></div>
      <h2 style={{ marginBottom: 4 }}>{other}</h2>
      {link && <p className="sm" style={{ marginTop: 0 }}><Link href={link}>{tr('Profile')}</Link> · <Link href={`/book?${cc.pro ? `pro=${cc.pro.slug}` : `company=${cc.company.slug}`}`}>{tr('Book')}</Link></p>}
      {cc.peer_id && <p className="mu xs" style={{ marginTop: 0 }}>{tr('Neighbor chat.')} <Link href="/neighbors">{tr('Neighbors')}</Link></p>}
      {otherId && <details className="notes-box chat-safety">
        <summary className="xs mu">⋯ {tr('Block or report')}</summary>
        <div className="list" style={{ gap: 10, marginTop: 8 }}>
          <form action={blockUser} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="conv" value={id} /><input type="hidden" name="on" value={blocked ? '0' : '1'} />
            <button className="btn ghost sm">{blocked ? `✓ ${tr('Unblock')}` : `🚫 ${tr('Block {name}', { name: other })}`}</button>
            <span className="mu xs">{tr(blocked ? 'You blocked this person: their messages are not accepted.' : 'They will not be told. Their new messages will not be accepted.')}</span></form>
          <ActionForm action={reportUser} className="list" style={{ gap: 8 }} okText>
            <input type="hidden" name="conv" value={id} />
            <label className="sm">{tr('Report to NovaFides')} <select className="inp" name="kind" defaultValue="" required style={{ width: 'auto', padding: '6px 8px' }}><option value="" disabled>{tr('What happened?')}</option>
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
        </ActionForm> : <p className="mu sm">{tr('Add verified pros to your colleagues first: open a pro profile and press “Add to my colleagues”.')}</p>}
      </details>}
      {iAmPro && isClientChat && <details className="notes-box help-box" id="help" open={Boolean(spx.help)}>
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
      <Thread id={id} booked={(bk ?? []).length > 0 || Boolean(cc.peer_id)} quotes={quotes} role={iAmPro ? 'pro' : 'client'} quoteForm={quoteForm} snippets={snippets} askName={iAmClient && !cc.peer_id && !me.name.trim()}
        me={me.id} messages={[...(msgs ?? [])].reverse().map((m: any) => ({ id: m.id, body: m.body, photo: m.photo_url, mine: m.sender_id === me.id, at: m.created_at, flagged: m.flagged, who: other, auto: Boolean(m.auto) }))} />
    </div></section>
  );
}
