import SignOut from '@/components/SignOut';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import CancelOrder from '@/components/CancelOrder';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { SERVICES, serviceById, usd } from '@/lib/catalog';
import { usd as usdC } from '@/lib/money';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificToday, prefLabel, slotLabel, todayWords } from '@/lib/time';
import { invoiceStatus, invoiceWords } from '@/lib/invoices';
import PhotoPicker from '@/components/PhotoPicker';
import SubmitButton from '@/components/SubmitButton';
import PhotoDetailsForm from '@/components/PhotoDetailsForm';
import { byUpload, dimsOf, monthLabel, thumbOf } from '@/lib/photo-info';
import PhotoCopies from '@/components/PhotoCopies';
import { ownPhotoUrl } from '@/lib/photos';
import ProDesk, { DeskStats, DeskTop } from '@/components/ProDesk';
import { JobPhotos } from '@/components/JobWork';
import ProToday from '@/components/ProToday';
import ProChecks, { firstSteps } from '@/components/ProChecks';
import NotesBox, { type Note } from '@/components/NotesBox';
import { unread as unreadCounts } from '@/lib/unread';
import { CITIES } from '@/lib/areas';
import { requestClosing, swapNote } from '@/lib/orders';
import { getLang, titled } from '@/lib/i18n';
import { makeT, svcName, type Lang, type T } from '@/lib/i18n-core';
import { navKind, workKind } from '@/lib/mode';
import { addPhotos, answerSwap, deletePhotoNow, hideJobPhotos, setEmailNotify, setStatus, setUrgent } from './actions';
import DeleteLater, { DeleteLaterButton } from '@/components/DeleteLater';
import { moneyHidden } from '@/lib/money-view';

export const generateMetadata = titled('My account');
/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, string> = { needs_time: 'Price agreed: pick a time', assigning: 'Office is assigning a technician', requested: 'Waiting for the pro to confirm', confirmed: 'Confirmed', on_the_way: 'Pro is on the way', in_progress: 'Work in progress', done: 'Done', cancelled: 'Cancelled' };
const when = (b: any, tr: T) => b.starts_at ? slotLabel(b.starts_at, tr).join(' · ') : b.day_pref ? `${tr('Preferred')}: ${prefLabel(b.day_pref, b.created_at, tr)}` : tr('Time to be agreed');
const PRO_FIELDS = 'id, slug, display_name, accent, photo_url';

export default async function Account({ searchParams }: { searchParams: Promise<{ booked?: string; joined?: string; find?: string; team?: string; left?: string; swap?: string; own?: string }> }) {
  const lang = await getLang(); const tr = makeT(lang);
  const svc = (id: string | null) => svcName(serviceById(id ?? ''), lang) || tr('Estimate visit');
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr('My account')}</h2><p className="mu">{tr('Demo mode: accounts turn on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account');
  const sp = await searchParams;
  const sb = await supabaseServer();
  const [{ data: notes }, { data: mine }, { count: openCount }, { count: doneCount }, { data: reviewed }, { data: proRow }, { data: repRow }] = await Promise.all([
    sb.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(8),
    sb.from('bookings').select(`*, pro:pros!bookings_pro_id_fkey(${PRO_FIELDS}), proposed:pros!bookings_swap_proposed_pro_fkey(${PRO_FIELDS}), company:companies(slug, name)`).eq('client_id', me.id).order('created_at', { ascending: false }).limit(30),
    // The pro's jobs are on Today (now), in Requests (all) and on each job's page: here only how many, for a new pro's start.
    me.pro ? sb.from('bookings').select('id', { count: 'exact', head: true }).eq('pro_id', me.id).not('status', 'in', '(cancelled,done)') : Promise.resolve({ count: 0 }),
    me.pro ? sb.from('bookings').select('id', { count: 'exact', head: true }).eq('pro_id', me.id).eq('status', 'done') : Promise.resolve({ count: 0 }),
    sb.from('reviews').select('booking_id').eq('client_id', me.id),
    me.pro ? sb.from('pros').select('ext_links, accepting, paused_until, public_phone, call_from, online_until, online_area, online_radius_mi, online_live, service_radius_mi, area, status, license_status, urgent_ok, urgent_fee, trade, display_name, photo_url, bio, service_polygon, base_lat, license_no, license_auto, company_id, id_verified, id_checked_at, license_checked_at, response_minutes, pro_services(count)').eq('id', me.id).maybeSingle() : Promise.resolve({ data: null as any }),
    // the pro's rating as clients see it (weighted overall stars of published reviews)
    me.pro ? sb.from('pro_stats').select('rating, reviews, counted').eq('pro_id', me.id).maybeSingle() : Promise.resolve({ data: null as any }),
  ]);
  // A pro with no jobs yet sees the first steps right under Today, instead of empty lists.
  const newPro = Boolean(me.pro) && !openCount && !doneCount;
  // Photos: my portfolio (if pro) and before/after photos on my bookings (a pro's own jobs show theirs on the job's page)
  const bookingIds = (mine ?? []).map((b: any) => b.id);
  const [{ data: portfolio }, { data: jobPhotos }, { data: olderRows }] = await Promise.all([
    me.pro ? sb.from('pro_photos').select('id, url, caption, title, price, city, done_month, duration, warranty, permit, materials, service_id, created_at').eq('pro_id', me.id).eq('kind', 'portfolio').order('created_at', { ascending: false }) : Promise.resolve({ data: [] as any[] }),
    bookingIds.length ? sb.from('pro_photos').select('id, url, kind, booking_id, public, client_hidden').in('booking_id', bookingIds) : Promise.resolve({ data: [] as any[] }),
    // my photos saved before the small and screen-size copies existed (all of them, not only the ones on recent jobs)
    me.pro ? sb.from('pro_photos').select('id, url').eq('pro_id', me.id).not('url', 'like', '%-hdm-%').limit(300) : Promise.resolve({ data: [] as any[] }),
  ]);
  // Every live invoice of each booking (a job can have several: "Add another invoice"), oldest first, with what the status
  // needs: the due day (overdue) and the client's "I've paid".
  const { data: invs } = bookingIds.length ? await sb.from('invoices').select('id, number, status, total, booking_id, created_at, issued_at, due_days, client_paid_at').in('booking_id', bookingIds).neq('status', 'void').order('created_at', { ascending: true }) : { data: [] as any[] };
  const invsOf = (id: string) => (invs ?? []).filter((x: any) => x.booking_id === id);
  const today = pacificToday();
  const photosOf = (id: string) => (jobPhotos ?? []).filter((p: any) => p.booking_id === id);
  const done = new Set((reviewed ?? []).map((r) => r.booking_id));
  // the exact number of unread notifications (the box shows the newest 8; all of them are on /account/notifications)
  const unread = (await unreadCounts(me.id)).any;
  const tradeSvcs = SERVICES.filter((x) => x.trade === proRow?.trade).map((x) => ({ id: x.id, name: svcName(x, lang) }));
  // My older work photos (saved before the small and screen-size copies existed): the page makes the copies once.
  const oldPhotos = (olderRows ?? []).filter((p: any) => ownPhotoUrl(p.url, me.id) && !dimsOf(p.url) && /\/[a-z]+(?:-hd)?-\d{12,14}-[a-z0-9]+\.jpg$/.test(p.url)).map((p: any) => ({ id: p.id as string, url: p.url as string }));

  const emailOn = ((await sb.from('profiles').select('email_notify').eq('id', me.id).maybeSingle()).data?.email_notify ?? true) as boolean;
  // One account, two sides (audit p9): which one the bottom bar and menu lead with. A pro finds it at the end of Today.
  const modeSwitch = await (async () => {
    const work = workKind(me); if (!work) return null;
    const hiring = (await navKind(me)) === 'client';
    return (
      <form action="/mode" method="post" className="mode-switch" aria-label={tr('Mode')}>
        <button name="to" value="work" aria-pressed={!hiring}>{tr(work === 'company' ? 'Company office' : 'Working as a pro')}</button>
        <button name="to" value="hire" aria-pressed={hiring}>{tr('Hiring')}</button>
      </form>
    );
  })();
  const whoAmI = (h: 'h1' | 'h2') => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <div><div className="eyebrow">{tr(me.role === 'client' ? 'Client' : me.role === 'pro' ? 'Pro' : me.role === 'company' ? 'Company' : 'Admin')}</div>
        {h === 'h1' ? <h1 className="acct-name">{me.name || me.email}</h1> : <h2 className="acct-name">{me.name || me.email}</h2>}</div>
      <SignOut label={tr('Sign out')} className="btn ghost sm" />
    </div>
  );
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: me.pro ? 980 : 820 }}>
      {oldPhotos.length > 0 && <PhotoCopies photos={oldPhotos} />}
      {me.pro ? <div className="today-head"><h1>{tr('Today')}</h1><span className="mu">{todayWords(lang)}</span></div> : <>{whoAmI('h1')}{modeSwitch}</>}
      {sp.booked && <div className="note" style={{ marginBottom: 14 }}>{tr('Request sent. You will get a notification when it is confirmed.')}</div>}
      {sp.swap && <div className="note" role="alert" style={{ marginBottom: 14 }}>⚠ {tr(swapNote(sp.swap))}</div>}
      {sp.joined === 'pro' && me.pro?.status !== 'verified' && <div className="note" style={{ marginBottom: 14 }}>{tr('Profile created. Clients can already find you: your page is marked “New · not checked yet” until we check your ID and license.')}</div>}
      {sp.joined === 'pro' && sp.team && <div className="note" role="alert" style={{ marginBottom: 14 }}>⚠ {tr('Your profile is saved, but you did not join the team: the invite link stopped working ({why}). Ask the office for a new link and open it while signed in.', { why: tr(({ used: 'someone else already used it', expired: 'it expired', missing: 'it does not exist', member: 'you are already on this team', other_office: 'you are in another company office', unchecked: 'the company’s license is still being checked' } as Record<string, string>)[sp.team] ?? 'it could not be used') })}</div>}
      {sp.own === 'failed' && <div className="note" role="alert" style={{ marginBottom: 14 }}>⚠ {tr('Your profile is saved, but your own services were not. Open Edit profile and add them again.')}</div>}
      {sp.joined === 'team' && (() => { const team = me.companies.find((c) => c.role === 'technician'); return team && <div className="note" style={{ marginBottom: 14 }}>✅ {tr(team.status === 'verified' ? 'You joined {company} as a technician. Its office can now see your schedule and assign you jobs; you work under the company’s license.' : 'You joined {company} as a technician. Its office can now see your schedule. Jobs come through the office and you work under the company’s license once NovaFides has checked the company.', { company: team.name })}{me.pro?.status !== 'verified' ? ` ${tr('Clients already see your page, marked “New · not checked yet” until we check your ID.')}` : ''}</div>; })()}
      {sp.left === 'office' && <div className="okmsg" role="status" style={{ marginBottom: 14 }}>{tr('You left the company office. Your account stays; the office is closed to you.')}</div>}
      {sp.joined === 'wait' && <div className="note" style={{ marginBottom: 14 }}>⏳ {tr('Invite accepted. The owner approves it, then the office opens to you. You get a notification.')}</div>}


      {!me.pro && <NotesBox notes={(notes ?? []) as Note[]} unread={unread} open={unread > 0} tr={tr} lang={lang} />}

      {me.pro && <>
        <DeskTop row={proRow} tr={tr} lang={lang} rep={{ rating: repRow?.rating != null ? Number(repRow.rating) : null, reviews: Number(repRow?.reviews ?? 0), counted: repRow?.counted != null ? Number(repRow.counted) : undefined, reply: proRow?.response_minutes ?? null }} />
        <ProToday uid={me.id} tr={tr} lang={lang} newPro={newPro} hide={await moneyHidden()} start={newPro && proRow ? (() => { const st = firstSteps(proRow, (portfolio ?? []).length); return { next: st.find((s) => !s.done) ?? null, done: st.filter((s) => s.done).length, of: st.length }; })() : undefined} />
        {/* a new pro: the first steps right under Today; later they sit lower (each card shows only while it is needed) */}
        {newPro && <div id="first-steps"><ProChecks row={proRow} slug={me.pro.slug} photos={(portfolio ?? []).length} doneJobs={doneCount ?? 0} tr={tr} lang={lang} /></div>}
        <ProDesk me={{ id: me.id, pro: { slug: me.pro.slug } }} row={proRow} tr={tr} after={<>
        <NotesBox notes={(notes ?? []) as Note[]} unread={unread} open={false} tr={tr} lang={lang} />
        {!newPro && <div id="first-steps"><ProChecks row={proRow} slug={me.pro.slug} photos={(portfolio ?? []).length} doneJobs={doneCount ?? 0} tr={tr} lang={lang} fold /></div>}
        <details className="card desk-photos" id="work-photos"><summary className="di-h"><img className="di" src="/icons/desk/photos.webp" alt="" width={44} height={30} /><b>{tr('My work photos')}</b> <span className="mu sm">({(portfolio ?? []).length})</span></summary>
        <div className="formcard" style={{ marginTop: 10 }}>
          {(portfolio ?? []).length > 0 && <>
            {(portfolio ?? []).some((p: any) => !p.title && !p.caption && p.price == null) && <p className="note sm" style={{ margin: '0 0 10px' }}>{tr('Add what was done and the price under your photos: clients look for this first.')}</p>}
            <div className="pd-list">
            {[...(portfolio ?? [])].sort(byUpload).map((p: any) => {
              const sv = p.service_id ? serviceById(p.service_id) : null;
              const head = p.title || (sv ? svcName(sv, lang) : '');
              const bits = [p.price != null ? usd(p.price) : '', p.city ?? '', monthLabel(p.done_month, lang)].filter(Boolean);
              return (
              <DeleteLater key={p.id} run={deletePhotoNow.bind(null, p.id)} done="Photo deleted."><div className="pd-row">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <a href={`/${me.pro!.slug}?photo=${p.id}`} className="pd-thumb" aria-label={tr('See it as clients do')}><img src={thumbOf(p.url)} alt="" loading="lazy" /></a>
                <div className="pd-sum">
                  <b>{head || <span className="mu">{tr('No details yet')}</span>}</b>
                  {bits.length > 0 && <span className="mu sm">{bits.join(' · ')}</span>}
                  <details className="pd-edit"><summary className="btn ghost sm">{tr(head || p.caption || p.price != null ? 'Edit details' : 'Add details')}</summary>
                    <PhotoDetailsForm p={p} services={tradeSvcs} cities={CITIES.map((c) => c.name)} licensed={proRow?.trade !== 'handyman' && (Boolean(proRow?.company_id) || proRow?.license_status === 'verified')} /></details>
                  <DeleteLaterButton className="btn ghost sm pd-del" label={tr('Delete photo')} />
                </div>
              </div></DeleteLater>);
            })}</div></>}
          {/* saved photos leave the picker, so they are not sent again with the next ones */}
          <ActionForm action={addPhotos} className="list"><PhotoPicker saved={(portfolio ?? []).map((x: any) => x.url)} name="work_url" prefix="work" max={24} label={tr('Add work photos')} />
            <select className="inp" name="service" defaultValue="" style={{ width: 'auto' }} aria-label={tr('What job is this?')}><option value="">{tr('What job is this? (helps photo search)')}</option>
              {SERVICES.filter((s) => s.trade === proRow?.trade).map((s) => <option key={s.id} value={s.id}>{svcName(s, lang)}</option>)}</select>
            <SubmitButton className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save photos')}</SubmitButton></ActionForm>
        </div>
        </details>
        <DeskStats tr={tr} />
        {proRow?.urgent_ok
          ? <div className="card bk urgent-set" style={{ marginBottom: 12 }}>
              <span className="di-row"><img className="di" src="/icons/desk/urgent.webp" alt="" width={44} height={30} /><span><b>{tr('Urgent calls')}: {tr('on')}</b><br />
                <span className="mu sm">{proRow?.urgent_fee != null ? tr('Clients see you as ready for urgent calls while you are online. Urgent call-out: +${fee}.', { fee: Number(proRow.urgent_fee) }) : tr('Clients see you as ready for urgent calls while you are online.')}</span></span></span>
              <ActionForm action={setUrgent}><input type="hidden" name="take" value="0" /><button className="btn ghost sm">{tr('Turn off')}</button></ActionForm>
            </div>
          : <details className="card urgent-set urgent-fold" style={{ marginBottom: 12 }}>
              <summary className="di-row"><img className="di" src="/icons/desk/urgent.webp" alt="" width={44} height={30} /><span><b>{tr('Urgent calls')}: {tr('off')}</b> <span className="mu sm">· {tr('Turn on')}</span></span></summary>
              <p className="mu sm" style={{ margin: '8px 0' }}>{tr('Turn on if you can come fast: you will show up first in “Urgent help” while you are online.')}</p>
              <ActionForm action={setUrgent} className="chips"><input type="hidden" name="take" value="1" />
                <input className="inp" name="fee" inputMode="numeric" placeholder={tr('Extra fee, $ (optional)')} aria-label={tr('Extra fee for urgent call-out, $')} style={{ width: 190, padding: '7px 10px' }} />
                <button className="btn sm">⚡ {tr('I take urgent calls')}</button></ActionForm>
            </details>}
        </>} />
      </>}

      {me.companies.some((c) => c.role !== 'technician') && <div className="note" style={{ marginBottom: 18 }}>{tr('Manage your company jobs and team on the')} <Link href="/business">{tr('Business page')}</Link>.</div>}

      {(!me.pro || (mine ?? []).length > 0) && <><h3>{tr('My bookings')}</h3>
      <div className="list">
        {(mine ?? []).map((b: any) => (
          <div key={b.id} className="card formcard">
            <div><span className="status">{tr(STATUS[b.status] ?? b.status)}</span> <Link className="xs" href={`/orders/${b.id}`}>{tr('Open order')} →</Link>
              <h3 style={{ margin: '4px 0' }}>{svc(b.service_id)}{b.price_estimate ? (b.quote_id ? ` · ${usdC(Number(b.price_estimate))}` : ` · ~${usd(b.price_estimate)}`) : ''}</h3>
              <span className="mu sm">{when(b, tr)}{b.company ? ` · ${b.company.name}` : ''}</span></div>
            {b.pro ? <div className="sm">{tr('Your pro')}: <Link href={`/pro/${b.pro.slug}`}><b>{b.pro.display_name}</b></Link>{b.chosen_by === 'office' && <span className="mu xs"> · {tr('assigned by the office')}</span>}</div>
              : <div className="mu sm">{tr('The office will assign a technician. You will see who is coming here.')}</div>}
            {invsOf(b.id).length > 0 && <InvoiceLinks invs={invsOf(b.id)} booking={b.id} tr={tr} lang={lang} today={today} />}
            {photosOf(b.id).length > 0 && <JobPhotos photos={photosOf(b.id)} tr={tr} />}
            {photosOf(b.id).some((p: any) => p.public) && <ActionForm action={hideJobPhotos} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="booking" value={b.id} />
              <span className="mu xs">{tr('Your pro shows these photos on their page (no faces or addresses).')}</span><button className="btn ghost sm">{tr('Keep them private')}</button></ActionForm>}
            {b.proposed && !['done', 'cancelled', 'on_the_way', 'in_progress'].includes(b.status) && !requestClosing(b) && <div className="note">
              {tr('{company} asks to change your technician to', { company: b.company?.name ?? '' })} <Link href={`/pro/${b.proposed.slug}`}><b>{b.proposed.display_name}</b></Link>.
              <div className="chips" style={{ marginTop: 8 }}>
                {/* the technician shown here goes along: if the office proposed someone else meanwhile, the answer is not theirs */}
                <form action={answerSwap}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="shown" value={b.proposed.id} /><input type="hidden" name="accept" value="1" />{sp.swap && <input type="hidden" name="clear" value="1" />}<button className="btn sm">{tr('Accept')}</button></form>
                <form action={answerSwap}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="shown" value={b.proposed.id} /><input type="hidden" name="accept" value="0" />{sp.swap && <input type="hidden" name="clear" value="1" />}<button className="btn ghost sm">{tr('Keep my pro')}</button></form>
              </div></div>}
            {['requested', 'assigning', 'needs_time', 'confirmed'].includes(b.status) && <CancelOrder action={setStatus} id={b.id} label="Cancel" question={tr(b.pro ? 'Cancel this visit? {name} gets a notification right away.' : 'Cancel this request? {name} gets a notification right away.', { name: b.pro?.display_name ?? b.company?.name ?? '' })} />}
            {/* A review is written on the order page, after the client confirms the job is complete. */}
            {b.status === 'done' && b.pro && !done.has(b.id) && (b.client_confirmed_at
              ? <Link className="btn sm" style={{ alignSelf: 'flex-start' }} href={`/orders/${b.id}#rate`}>★ {tr('Rate {name}', { name: b.pro.display_name })}</Link>
              : <span className="sm"><Link href={`/orders/${b.id}#rate`}>{tr('Confirm the job is complete')}</Link> <span className="mu xs">{tr('Then you can rate the work.')}</span></span>)}
          </div>
        ))}
        {!(mine ?? []).length && <div className="card empty">{tr('No bookings yet.')} <Link href="/search">{tr('Find a pro')}</Link></div>}
      </div></>}
      <ActionForm action={setEmailNotify} className="card bk" style={{ marginTop: 18 }}>
        <span><b>✉ {tr('Email notifications')}: {emailOn ? tr('on') : tr('off')}</b><br /><span className="mu sm">{tr('New messages, requests, quotes and order steps come to your email, in the language you chose on the site. Likes and comments stay on the site.')}</span></span>
        <input type="hidden" name="on" value={emailOn ? '0' : '1'} /><button className={`btn sm${emailOn ? ' ghost' : ''}`}>{tr(emailOn ? 'Turn off' : 'Turn on')}</button>
      </ActionForm>
      <p className="sm" style={{ marginTop: 8 }}><Link className="tap-link" href="/account/contact">{tr('Who can contact me')} · {tr('Quiet hours')} · {tr('Blocked people')} →</Link></p>
      {me.pro && <div className="card acct-end">{whoAmI('h2')}{modeSwitch}</div>}
    </div></section>
  );
}



/** Every live invoice of a job, each with its status in words (overdue, the client says it is paid), not only the newest. */
function InvoiceLinks({ invs, booking, tr, lang, today, biller }: { invs: { id: string; number: string; status: string; total: number; issued_at?: string | null; due_days?: number | null; client_paid_at?: string | null }[]; booking: string; tr: T; lang: Lang; today: string; biller?: boolean }) {
  if (!invs.length) return biller ? <Link className="btn ghost sm" href={`/invoice/new?booking=${booking}`}>{tr('Create invoice')}</Link> : null;
  return <span className="chips">{invs.map((inv) => { const st = invoiceStatus(inv, today); return (
    <Link key={inv.id} className={`btn ghost sm wrapbtn inv-${st.tone}`} href={`/invoice/${inv.id}`}>{tr('Invoice')} {inv.number} · {usdC(Number(inv.total))} · <b>{invoiceWords(inv, today, lang, tr)}</b></Link>); })}</span>;
}
