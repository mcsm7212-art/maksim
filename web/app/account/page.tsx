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
import { dateLabel, pacificToday, prefLabel, slotLabel } from '@/lib/time';
import { invoiceStatus, invoiceWords } from '@/lib/invoices';
import PhotoPicker from '@/components/PhotoPicker';
import SubmitButton from '@/components/SubmitButton';
import PhotoDetailsForm from '@/components/PhotoDetailsForm';
import { byUpload, dimsOf, monthLabel, thumbOf } from '@/lib/photo-info';
import PhotoCopies from '@/components/PhotoCopies';
import { ownPhotoUrl } from '@/lib/photos';
import ProDesk from '@/components/ProDesk';
import ProToday from '@/components/ProToday';
import ProChecks from '@/components/ProChecks';
import NotesBox, { type Note } from '@/components/NotesBox';
import { unread as unreadCounts } from '@/lib/unread';
import { CITIES } from '@/lib/areas';
import { requestClosing, swapNote } from '@/lib/orders';
import { getLang, titled } from '@/lib/i18n';
import { makeT, svcName, type Lang, type T } from '@/lib/i18n-core';
import RateClientForm from '@/components/RateClientForm';
import { navKind, workKind } from '@/lib/mode';
import { addJobPart, addPhotos, answerSwap, deleteJobPart, deletePhoto, hideJobPhotos, publishJobPhotos, setEmailNotify, setOnline, setStatus, setUrgent } from './actions';

export const generateMetadata = titled('My account');
/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, string> = { needs_time: 'Price agreed: pick a time', assigning: 'Office is assigning a technician', requested: 'Waiting for the pro to confirm', confirmed: 'Confirmed', on_the_way: 'Pro is on the way', in_progress: 'Work in progress', done: 'Done', cancelled: 'Cancelled' };
const when = (b: any, tr: T) => b.starts_at ? slotLabel(b.starts_at, tr).join(' · ') : b.day_pref ? `${tr('Preferred')}: ${prefLabel(b.day_pref, b.created_at, tr)}` : tr('Time to be agreed');
/** Before the visit is confirmed the pro sees only the area of the job (the database keeps the street from them). */
const PRE = ['assigning', 'needs_time', 'requested'];
const PRO_FIELDS = 'id, slug, display_name, accent, photo_url';

export default async function Account({ searchParams }: { searchParams: Promise<{ booked?: string; joined?: string; find?: string; team?: string; left?: string; swap?: string; own?: string }> }) {
  const lang = await getLang(); const tr = makeT(lang);
  const svc = (id: string | null) => svcName(serviceById(id ?? ''), lang) || tr('Estimate visit');
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr('My account')}</h2><p className="mu">{tr('Demo mode: accounts turn on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account');
  const sp = await searchParams;
  const sb = await supabaseServer();
  const [{ data: notes }, { data: mine }, { data: openJobs }, { data: pastJobs }, { data: reviewed }, { data: proRow }] = await Promise.all([
    sb.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(8),
    sb.from('bookings').select(`*, pro:pros!bookings_pro_id_fkey(${PRO_FIELDS}), proposed:pros!bookings_swap_proposed_pro_fkey(${PRO_FIELDS}), company:companies(slug, name)`).eq('client_id', me.id).order('created_at', { ascending: false }).limit(30),
    // My jobs: every open job, soonest first, then the latest finished ones (30 old finished jobs hid a new request).
    me.pro ? sb.from('bookings').select('*, client:profiles!bookings_client_id_fkey(full_name, phone)').eq('pro_id', me.id).not('status', 'in', '(cancelled,done)').order('starts_at', { ascending: true, nullsFirst: false }).limit(200) : Promise.resolve({ data: [] as any[] }),
    me.pro ? sb.from('bookings').select('*, client:profiles!bookings_client_id_fkey(full_name, phone)').eq('pro_id', me.id).eq('status', 'done').order('done_at', { ascending: false, nullsFirst: false }).limit(20) : Promise.resolve({ data: [] as any[] }),
    sb.from('reviews').select('booking_id').eq('client_id', me.id),
    me.pro ? sb.from('pros').select('ext_links, accepting, paused_until, public_phone, call_from, online_until, online_area, online_radius_mi, online_live, service_radius_mi, area, status, license_status, urgent_ok, urgent_fee, trade, display_name, photo_url, bio, service_polygon, base_lat, license_no, license_auto, company_id, id_verified, id_checked_at, license_checked_at, pro_services(count)').eq('id', me.id).maybeSingle() : Promise.resolve({ data: null as any }),
  ]);
  const jobs = [...(openJobs ?? []), ...(pastJobs ?? [])];
  // Photos: my portfolio (if pro) and before/after photos on my jobs and my bookings
  const bookingIds = [...(mine ?? []), ...(jobs ?? [])].map((b: any) => b.id);
  const [{ data: portfolio }, { data: jobPhotos }, { data: olderRows }] = await Promise.all([
    me.pro ? sb.from('pro_photos').select('id, url, caption, title, price, city, done_month, duration, warranty, permit, materials, service_id, created_at').eq('pro_id', me.id).eq('kind', 'portfolio').order('created_at', { ascending: false }) : Promise.resolve({ data: [] as any[] }),
    bookingIds.length ? sb.from('pro_photos').select('id, url, kind, booking_id, public, client_hidden').in('booking_id', bookingIds) : Promise.resolve({ data: [] as any[] }),
    // my photos saved before the small and screen-size copies existed (all of them, not only the ones on recent jobs)
    me.pro ? sb.from('pro_photos').select('id, url').eq('pro_id', me.id).not('url', 'like', '%-hdm-%').limit(300) : Promise.resolve({ data: [] as any[] }),
  ]);
  const { data: myRatings } = me.pro ? await sb.from('client_ratings').select('booking_id').eq('pro_id', me.id) : { data: [] as any[] };
  const rated = new Set((myRatings ?? []).map((r: any) => r.booking_id));
  // Every live invoice of each job (a job can have several: "Add another invoice"), oldest first, with what the status
  // needs: the due day (overdue) and the client's "I've paid".
  const { data: invs } = bookingIds.length ? await sb.from('invoices').select('id, number, status, total, booking_id, created_at, issued_at, due_days, client_paid_at').in('booking_id', bookingIds).neq('status', 'void').order('created_at', { ascending: true }) : { data: [] as any[] };
  const invsOf = (id: string) => (invs ?? []).filter((x: any) => x.booking_id === id);
  const today = pacificToday();
  const photosOf = (id: string) => (jobPhotos ?? []).filter((p: any) => p.booking_id === id);
  const { data: parts } = me.pro && bookingIds.length ? await sb.from('job_parts').select('id, booking_id, brand, part_no, name, photo_url').eq('pro_id', me.id).in('booking_id', bookingIds) : { data: [] as any[] };
  const partsOf = (id: string) => (parts ?? []).filter((p: any) => p.booking_id === id);
  const done = new Set((reviewed ?? []).map((r) => r.booking_id));
  // the exact number of unread notifications (the box shows the newest 8; all of them are on /account/notifications)
  const unread = (await unreadCounts(me.id)).any;
  const tradeSvcs = SERVICES.filter((x) => x.trade === proRow?.trade).map((x) => ({ id: x.id, name: svcName(x, lang) }));
  const online = proRow?.online_until && new Date(proRow.online_until) > new Date();
  // My older work photos (saved before the small and screen-size copies existed): the page makes the copies once.
  const oldPhotos = (olderRows ?? []).filter((p: any) => ownPhotoUrl(p.url, me.id) && !dimsOf(p.url) && /\/[a-z]+(?:-hd)?-\d{12,14}-[a-z0-9]+\.jpg$/.test(p.url)).map((p: any) => ({ id: p.id as string, url: p.url as string }));

  const emailOn = ((await sb.from('profiles').select('email_notify').eq('id', me.id).maybeSingle()).data?.email_notify ?? true) as boolean;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 820 }}>
      {oldPhotos.length > 0 && <PhotoCopies photos={oldPhotos} />}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div><div className="eyebrow">{tr(me.role === 'client' ? 'Client' : me.role === 'pro' ? 'Pro' : me.role === 'company' ? 'Company' : 'Admin')}</div><h2 style={{ margin: '6px 0' }}>{me.name || me.email}</h2></div>
        <SignOut label={tr('Sign out')} className="btn ghost sm" />
      </div>
      {/* One account, two sides (audit p9): which one the bottom bar and menu lead with. */}
      {await (async () => {
        const work = workKind(me); if (!work) return null;
        const hiring = (await navKind(me)) === 'client';
        return (
          <form action="/mode" method="post" className="mode-switch" role="group" aria-label={tr('Mode')}>
            <button name="to" value="work" aria-pressed={!hiring}>{tr(work === 'company' ? 'Company office' : 'Working as a pro')}</button>
            <button name="to" value="hire" aria-pressed={hiring}>{tr('Hiring')}</button>
          </form>
        );
      })()}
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
        <ProToday uid={me.id} tr={tr} lang={lang} />
        <ProDesk me={{ id: me.id, pro: { slug: me.pro.slug } }} row={proRow} tr={tr} lang={lang} find={sp.find} />
        <NotesBox notes={(notes ?? []) as Note[]} unread={unread} open={false} tr={tr} lang={lang} />
        <ProChecks row={proRow} slug={me.pro.slug} photos={(portfolio ?? []).length} doneJobs={(jobs ?? []).filter((j: any) => j.status === 'done').length} tr={tr} lang={lang} />
        <div className="desk-links mu sm">
          {!proRow?.company_id && proRow?.trade !== 'handyman' && <span>{tr('CSLB license')}: <b>{tr(proRow?.license_status === 'verified' ? 'checked' : proRow?.license_status === 'pending' ? 'being checked' : proRow?.license_status === 'expired' ? 'expired' : 'none')}</b> · <Link href="/account/profile#license">{tr(proRow?.license_status === 'expired' ? 'Renew' : 'Change')}</Link></span>}
          <Link className="di-link" href="/account/reviews"><img className="di" src="/icons/desk/reviews.webp" alt="" width={40} height={28} />{tr('My reviews')}</Link><Link className="di-link" href="/account/calendar"><img className="di" src="/icons/desk/calendar.webp" alt="" width={40} height={28} />{tr('Calendar')}</Link><Link className="di-link" href="/account/work"><img className="di" src="/icons/desk/settings.webp" alt="" width={40} height={28} />{tr('Settings')}</Link>
        </div>
        <div className="card bk urgent-set" style={{ marginBottom: 12 }}>
          <span className="di-row"><img className="di" src="/icons/desk/urgent.webp" alt="" width={56} height={39} /><span><b>{tr('Urgent calls')}: {tr(proRow?.urgent_ok ? 'on' : 'off')}</b><br />
            <span className="mu sm">{proRow?.urgent_ok
              ? (proRow?.urgent_fee != null ? tr('Clients see you as ready for urgent calls while you are online. Urgent call-out: +${fee}.', { fee: Number(proRow.urgent_fee) }) : tr('Clients see you as ready for urgent calls while you are online.'))
              : tr('Turn on if you can come fast: you will show up first in “Urgent help” while you are online.')}</span></span></span>
          {proRow?.urgent_ok
            ? <ActionForm action={setUrgent}><input type="hidden" name="take" value="0" /><button className="btn ghost sm">{tr('Turn off')}</button></ActionForm>
            : <ActionForm action={setUrgent} className="chips"><input type="hidden" name="take" value="1" />
                <input className="inp" name="fee" inputMode="numeric" placeholder={tr('Extra fee, $ (optional)')} aria-label={tr('Extra fee for urgent call-out, $')} style={{ width: 190, padding: '7px 10px' }} />
                <button className="btn sm">⚡ {tr('I take urgent calls')}</button></ActionForm>}
        </div>
        <h3 className="di-h"><img className="di" src="/icons/desk/orders.webp" alt="" width={52} height={36} />{tr('My jobs')}</h3>
        <div className="list" style={{ marginBottom: 26 }}>
          {(jobs ?? []).map((b: any) => (
            <div key={b.id} className="card bk">
              <span><span className="status">{tr(STATUS[b.status] ?? b.status)}</span> <Link className="xs" href={`/orders/${b.id}`}>{tr('Open order')} →</Link><h3>{svc(b.service_id)}</h3>
                <span className="mu sm">{when(b, tr)}{b.address ? ` · ${b.address}` : ''}{b.address && PRE.includes(b.status) ? ` (${tr('area: the exact address after you confirm')})` : ''}{b.client?.full_name ? ` · ${b.client.full_name}` : ''}</span>
                {b.notes && <span className="mu xs" style={{ display: 'block' }}>“{b.notes}”</span>}</span>
              <span className="chips">
                {/* within the last hour the database no longer takes a confirm (the request closes by itself): no button then */}
                {b.status === 'requested' && (requestClosing(b)
                  ? <span className="mu xs">{tr('Too late to confirm: less than an hour is left. Write to the client to agree on a new time.')}</span>
                  : <StatusBtn id={b.id} s="confirmed" l={tr('Confirm')} seen={b.starts_at} />)}
                {b.status === 'confirmed' && <StatusBtn id={b.id} s="on_the_way" l={tr('On my way')} />}
                {['confirmed', 'on_the_way'].includes(b.status) && <StatusBtn id={b.id} s="in_progress" l={tr('Start')} />}
                {b.status === 'in_progress' && <StatusBtn id={b.id} s="done" l={tr('Done')} />}
              </span>
              {['in_progress', 'done'].includes(b.status) && <div style={{ gridColumn: '1/-1' }}><InvoiceLinks invs={invsOf(b.id)} booking={b.id} tr={tr} lang={lang} today={today} biller /></div>}
              {b.status === 'done' && !rated.has(b.id) && <RateClientForm booking={b.id} client={b.client_id} tr={tr} style={{ gridColumn: '1/-1' }} />}
              {['confirmed', 'on_the_way', 'in_progress', 'done'].includes(b.status) && <div style={{ gridColumn: '1/-1' }} className="list">
                <JobPhotos photos={photosOf(b.id)} tr={tr} />
                {photosOf(b.id).length > 0 && (photosOf(b.id).some((p: any) => p.client_hidden)
                  ? <span className="mu xs">{tr('The client asked to keep these photos private.')}</span>
                  : <ActionForm action={publishJobPhotos} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="booking" value={b.id} /><input type="hidden" name="on" value={photosOf(b.id).some((p: any) => p.public) ? '0' : '1'} />
                      <button className="btn ghost sm">{photosOf(b.id).some((p: any) => p.public) ? `✓ ${tr('Shown on my page')} · ${tr('Hide')}` : tr('Show these photos on my page')}</button>
                      <span className="mu xs">{tr('Only if there are no faces, house numbers, addresses or personal items. Clients find you by photo search.')}</span></ActionForm>)}
                {(b.status === 'in_progress' || b.status === 'done') && <div className="list" style={{ gap: 6 }}>
                  <b className="sm">🔩 {tr('Parts installed')}</b>
                  {partsOf(b.id).map((x: any) => <ActionForm key={x.id} action={deleteJobPart} className="chips sm" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={x.id} />
                    <span>{[x.brand, x.part_no, x.name].filter(Boolean).join(' · ')}</span><button className="linkbtn xs">{tr('Delete')}</button></ActionForm>)}
                  <ActionForm action={addJobPart} className="partform"><input type="hidden" name="booking" value={b.id} />
                    <input className="inp" name="brand" maxLength={40} placeholder={tr('Brand (e.g. Grohe)')} aria-label={tr('Brand')} />
                    <input className="inp" name="part_no" maxLength={40} placeholder={tr('Part number (e.g. 47678000)')} aria-label={tr('Part number')} />
                    <input className="inp" name="name" minLength={2} maxLength={120} required placeholder={tr('What part (e.g. shower cartridge)')} aria-label={tr('Part')} />
                    <PhotoPicker saved={partsOf(b.id).map((x: any) => x.photo_url).filter(Boolean)} name="part_photo" prefix="part" max={1} label={tr('Photo of the old part (optional)')} />
                    <SubmitButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Add part')}</SubmitButton>
                    <span className="mu xs">{tr('Clients who photograph the same part will find you.')}</span></ActionForm>
                </div>}
                <ActionForm action={addPhotos} className="list">
                  <input type="hidden" name="booking" value={b.id} /><input type="hidden" name="kind" value={b.status === 'done' || b.status === 'in_progress' ? 'after' : 'before'} />
                  {/* saved photos leave the picker, so BEFORE photos are not sent again as AFTER */}
                  <PhotoPicker saved={photosOf(b.id).map((x: any) => x.url)} name="work_url" prefix="job" max={8} label={tr(b.status === 'done' || b.status === 'in_progress' ? 'Add AFTER photos' : 'Add BEFORE photos')} />
                  <SubmitButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save job photos')}</SubmitButton>
                </ActionForm>
              </div>}
            </div>
          ))}
          {!(jobs ?? []).length && <div className="card empty">{tr('No jobs yet.')}</div>}
        </div>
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
              <div key={p.id} className="pd-row">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <a href={`/${me.pro!.slug}?photo=${p.id}`} className="pd-thumb" aria-label={tr('See it as clients do')}><img src={thumbOf(p.url)} alt="" loading="lazy" /></a>
                <div className="pd-sum">
                  <b>{head || <span className="mu">{tr('No details yet')}</span>}</b>
                  {bits.length > 0 && <span className="mu sm">{bits.join(' · ')}</span>}
                  <details className="pd-edit"><summary className="btn ghost sm">{tr(head || p.caption || p.price != null ? 'Edit details' : 'Add details')}</summary>
                    <PhotoDetailsForm p={p} services={tradeSvcs} cities={CITIES.map((c) => c.name)} licensed={proRow?.trade !== 'handyman' && (Boolean(proRow?.company_id) || proRow?.license_status === 'verified')} /></details>
                  <ActionForm action={deletePhoto}><input type="hidden" name="id" value={p.id} /><button className="btn ghost sm pd-del">{tr('Delete photo')}</button></ActionForm>
                </div>
              </div>);
            })}</div></>}
          {/* saved photos leave the picker, so they are not sent again with the next ones */}
          <ActionForm action={addPhotos} className="list"><PhotoPicker saved={(portfolio ?? []).map((x: any) => x.url)} name="work_url" prefix="work" max={24} label={tr('Add work photos')} />
            <select className="inp" name="service" defaultValue="" style={{ width: 'auto' }} aria-label={tr('What job is this?')}><option value="">{tr('What job is this? (helps photo search)')}</option>
              {SERVICES.filter((s) => s.trade === proRow?.trade).map((s) => <option key={s.id} value={s.id}>{svcName(s, lang)}</option>)}</select>
            <SubmitButton className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save photos')}</SubmitButton></ActionForm>
        </div>
        </details>
      </>}

      {me.companies.some((c) => c.role !== 'technician') && <div className="note" style={{ marginBottom: 18 }}>{tr('Manage your company jobs and team on the')} <Link href="/business">{tr('Business page')}</Link>.</div>}

      <h3>{tr('My bookings')}</h3>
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
      </div>
      <ActionForm action={setEmailNotify} className="card bk" style={{ marginTop: 18 }}>
        <span><b>✉ {tr('Email notifications')}: {emailOn ? tr('on') : tr('off')}</b><br /><span className="mu sm">{tr('New messages, requests, quotes and order steps come to your email, in the language you chose on the site. Likes and comments stay on the site.')}</span></span>
        <input type="hidden" name="on" value={emailOn ? '0' : '1'} /><button className={`btn sm${emailOn ? ' ghost' : ''}`}>{tr(emailOn ? 'Turn off' : 'Turn on')}</button>
      </ActionForm>
      <p className="sm" style={{ marginTop: 8 }}><Link href="/account/contact">{tr('Who can contact me')} · {tr('Quiet hours')} · {tr('Blocked people')} →</Link></p>
    </div></section>
  );
}

function StatusBtn({ id, s, l, seen }: { id: string; s: string; l: string; seen?: string | null }) {
  return <ActionForm action={setStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={s} />{seen && <input type="hidden" name="seen" value={seen} />}<button className="btn sm">{l}</button></ActionForm>;
}

/* eslint-disable @next/next/no-img-element */
function JobPhotos({ photos, tr }: { photos: { id: string; url: string; kind: string }[]; tr: T }) {
  if (!photos.length) return null;
  return (
    <div className="list" style={{ gap: 6 }}>
      {(['before', 'after'] as const).map((k) => {
        const list = photos.filter((p) => p.kind === k); if (!list.length) return null;
        return <div key={k}><span className="status">{tr(k === 'before' ? 'Before' : 'After')}</span>
          <div className="works" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(80px,1fr))', marginTop: 6 }}>
            {list.map((p) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="work"><img src={p.url} alt={`${k} photo`} style={{ aspectRatio: '1', objectFit: 'cover' }} /></a>)}
          </div></div>;
      })}
    </div>
  );
}

/** Every live invoice of a job, each with its status in words (overdue, the client says it is paid), not only the newest. */
function InvoiceLinks({ invs, booking, tr, lang, today, biller }: { invs: { id: string; number: string; status: string; total: number; issued_at?: string | null; due_days?: number | null; client_paid_at?: string | null }[]; booking: string; tr: T; lang: Lang; today: string; biller?: boolean }) {
  if (!invs.length) return biller ? <Link className="btn ghost sm" href={`/invoice/new?booking=${booking}`}>{tr('Create invoice')}</Link> : null;
  return <span className="chips">{invs.map((inv) => { const st = invoiceStatus(inv, today); return (
    <Link key={inv.id} className={`btn ghost sm wrapbtn inv-${st.tone}`} href={`/invoice/${inv.id}`}>{tr('Invoice')} {inv.number} · {usdC(Number(inv.total))} · <b>{invoiceWords(inv, today, lang, tr)}</b></Link>); })}</span>;
}
