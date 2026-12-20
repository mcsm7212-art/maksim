import SignOut from '@/components/SignOut';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import CancelOrder from '@/components/CancelOrder';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { SERVICES, serviceById, usd } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { dateLabel, prefLabel, slotLabel } from '@/lib/time';
import PhotoPicker from '@/components/PhotoPicker';
import SubmitButton from '@/components/SubmitButton';
import PhotoDetailsForm from '@/components/PhotoDetailsForm';
import { byUpload, dimsOf, monthLabel, thumbOf } from '@/lib/photo-info';
import PhotoCopies from '@/components/PhotoCopies';
import { ownPhotoUrl } from '@/lib/photos';
import ProDesk from '@/components/ProDesk';
import ProToday from '@/components/ProToday';
import ProChecks from '@/components/ProChecks';
import { CITIES } from '@/lib/areas';
import { noteText } from '@/lib/notes';
import { getLang } from '@/lib/i18n';
import { makeT, svcName, type T } from '@/lib/i18n-core';
import { rateClient } from './reviews/actions';
import { navKind, workKind } from '@/lib/mode';
import { addJobPart, addPhotos, answerSwap, deleteJobPart, deletePhoto, hideJobPhotos, markRead, publishJobPhotos, setEmailNotify, setOnline, setStatus, setUrgent, submitReview } from './actions';

export const metadata = { title: 'My account' };
/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, string> = { needs_time: 'Price agreed: pick a time', assigning: 'Office is assigning a technician', requested: 'Waiting for the pro to confirm', confirmed: 'Confirmed', on_the_way: 'Pro is on the way', in_progress: 'Work in progress', done: 'Done', cancelled: 'Cancelled' };
const SKILLS = [['punctuality', 'Punctuality'], ['workmanship', 'Workmanship'], ['cleanliness', 'Cleanliness'], ['communication', 'Communication'], ['pricing', 'Pricing transparency']];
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
  const { data: invs } = bookingIds.length ? await sb.from('invoices').select('id, number, status, total, booking_id').in('booking_id', bookingIds).neq('status', 'void') : { data: [] as any[] };
  const invOf = (id: string) => (invs ?? []).find((x: any) => x.booking_id === id);
  const photosOf = (id: string) => (jobPhotos ?? []).filter((p: any) => p.booking_id === id);
  const { data: parts } = me.pro && bookingIds.length ? await sb.from('job_parts').select('id, booking_id, brand, part_no, name, photo_url').eq('pro_id', me.id).in('booking_id', bookingIds) : { data: [] as any[] };
  const partsOf = (id: string) => (parts ?? []).filter((p: any) => p.booking_id === id);
  const done = new Set((reviewed ?? []).map((r) => r.booking_id));
  const unread = (notes ?? []).filter((n) => !n.read_at).length;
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
      {sp.swap && <div className="note" role="alert" style={{ marginBottom: 14 }}>⚠ {tr(sp.swap === 'license' ? 'The technician was not changed: this job needs a CSLB license ($1,000 or more, or a permit), and the proposed technician cannot take licensed work now. Your pro stays the same.' : sp.swap === 'busy' ? 'The technician was not changed: the proposed technician is busy at that time. Your pro stays the same, and the office can propose someone else.' : sp.swap === 'late' ? 'The technician was not changed: the visit is already under way. Your pro stays the same.' : sp.swap === 'changed' ? 'Nothing was changed: the office proposed another technician meanwhile. See the new proposal below.' : 'The technician was not changed: the request is no longer open. Your pro stays the same.')}</div>}
      {sp.joined === 'pro' && me.pro?.status !== 'verified' && <div className="note" style={{ marginBottom: 14 }}>{tr('Profile created. Clients can already find you: your page is marked “New · not checked yet” until we check your ID and license.')}</div>}
      {sp.joined === 'pro' && sp.team && <div className="note" role="alert" style={{ marginBottom: 14 }}>⚠ {tr('Your profile is saved, but you did not join the team: the invite link stopped working ({why}). Ask the office for a new link and open it while signed in.', { why: tr(({ used: 'someone else already used it', expired: 'it expired', missing: 'it does not exist', member: 'you are already on this team', other_office: 'you are in another company office', unchecked: 'the company’s license is still being checked' } as Record<string, string>)[sp.team] ?? 'it could not be used') })}</div>}
      {sp.own === 'failed' && <div className="note" role="alert" style={{ marginBottom: 14 }}>⚠ {tr('Your profile is saved, but your own services were not. Open Edit profile and add them again.')}</div>}
      {sp.joined === 'team' && (() => { const team = me.companies.find((c) => c.role === 'technician'); return team && <div className="note" style={{ marginBottom: 14 }}>✅ {tr(team.status === 'verified' ? 'You joined {company} as a technician. Its office can now see your schedule and assign you jobs; you work under the company’s license.' : 'You joined {company} as a technician. Its office can now see your schedule. Jobs come through the office and you work under the company’s license once NovaFides has checked the company.', { company: team.name })}{me.pro?.status !== 'verified' ? ` ${tr('Clients already see your page, marked “New · not checked yet” until we check your ID.')}` : ''}</div>; })()}
      {sp.left === 'office' && <div className="okmsg" role="status" style={{ marginBottom: 14 }}>{tr('You left the company office. Your account stays; the office is closed to you.')}</div>}
      {sp.joined === 'wait' && <div className="note" style={{ marginBottom: 14 }}>⏳ {tr('Invite accepted. The owner approves it, then the office opens to you. You get a notification.')}</div>}


      {!me.pro && (notes ?? []).length > 0 && <details className={`card formcard notes-box${unread > 0 ? ' lit' : ''}`} style={{ marginBottom: 18 }} open={!me.pro && unread > 0}>
        <summary>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}><b className="di-h"><img className="di" src="/icons/desk/bell.webp" alt="" width={44} height={30} />{tr('Notifications')} {unread > 0 && <span className="badge cu">{tr('{n} new', { n: unread })}</span>}</b>
          {unread > 0 && <form action={markRead}><button className="btn ghost sm">{tr('Mark read')}</button></form>}</div></summary>
        {(notes ?? []).map((n) => <div key={n.id} className={n.read_at ? 'mu sm' : 'sm'}>{noteText(n.body, tr, lang)} <span className="mu2 xs">· {dateLabel(n.created_at, lang)}</span></div>)}
      </details>}

      {me.pro && <>
        <ProToday uid={me.id} tr={tr} lang={lang} />
        <ProDesk me={{ id: me.id, pro: { slug: me.pro.slug } }} row={proRow} tr={tr} lang={lang} find={sp.find} />
        {(notes ?? []).length > 0 && <details className={`card formcard notes-box${unread > 0 ? ' lit' : ''}`} style={{ marginBottom: 18 }} open={!me.pro && unread > 0}>
        <summary>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}><b className="di-h"><img className="di" src="/icons/desk/bell.webp" alt="" width={44} height={30} />{tr('Notifications')} {unread > 0 && <span className="badge cu">{tr('{n} new', { n: unread })}</span>}</b>
          {unread > 0 && <form action={markRead}><button className="btn ghost sm">{tr('Mark read')}</button></form>}</div></summary>
        {(notes ?? []).map((n) => <div key={n.id} className={n.read_at ? 'mu sm' : 'sm'}>{noteText(n.body, tr, lang)} <span className="mu2 xs">· {dateLabel(n.created_at, lang)}</span></div>)}
      </details>}
        <ProChecks row={proRow} slug={me.pro.slug} photos={(portfolio ?? []).length} doneJobs={(jobs ?? []).filter((j: any) => j.status === 'done').length} tr={tr} lang={lang} />
        <div className="desk-links mu sm">
          {!proRow?.company_id && proRow?.trade !== 'handyman' && <span>{tr('CSLB license')}: <b>{tr(proRow?.license_status === 'verified' ? 'checked' : proRow?.license_status === 'pending' ? 'being checked' : 'none')}</b> · <Link href="/account/profile#license">{tr('Change')}</Link></span>}
          <Link className="di-link" href="/account/reviews"><img className="di" src="/icons/desk/reviews.webp" alt="" width={40} height={28} />{tr('My reviews')}</Link><Link className="di-link" href="/account/calendar"><img className="di" src="/icons/desk/calendar.webp" alt="" width={40} height={28} />{tr('Calendar')}</Link><Link className="di-link" href="/account/work"><img className="di" src="/icons/desk/settings.webp" alt="" width={40} height={28} />{tr('Settings')}</Link>
        </div>
        <div className="card bk urgent-set" style={{ marginBottom: 12 }}>
          <span className="di-row"><img className="di" src="/icons/desk/urgent.webp" alt="" width={56} height={39} /><span><b>{tr('Urgent calls')}: {tr(proRow?.urgent_ok ? 'on' : 'off')}</b><br />
            <span className="mu sm">{proRow?.urgent_ok
              ? (proRow?.urgent_fee != null ? tr('Clients see you as ready for urgent calls while you are online. Urgent call-out: +${fee}.', { fee: Number(proRow.urgent_fee) }) : tr('Clients see you as ready for urgent calls while you are online.'))
              : tr('Turn on if you can come fast: you will show up first in “Urgent help” while you are online.')}</span></span></span>
          {proRow?.urgent_ok
            ? <form action={setUrgent}><input type="hidden" name="take" value="0" /><button className="btn ghost sm">{tr('Turn off')}</button></form>
            : <form action={setUrgent} className="chips"><input type="hidden" name="take" value="1" />
                <input className="inp" name="fee" inputMode="numeric" placeholder={tr('Extra fee, $ (optional)')} aria-label={tr('Extra fee for urgent call-out, $')} style={{ width: 190, padding: '7px 10px' }} />
                <button className="btn sm">⚡ {tr('I take urgent calls')}</button></form>}
        </div>
        <h3 className="di-h"><img className="di" src="/icons/desk/orders.webp" alt="" width={52} height={36} />{tr('My jobs')}</h3>
        <div className="list" style={{ marginBottom: 26 }}>
          {(jobs ?? []).map((b: any) => (
            <div key={b.id} className="card bk">
              <span><span className="status">{tr(STATUS[b.status] ?? b.status)}</span> <Link className="xs" href={`/orders/${b.id}`}>{tr('Open order')} →</Link><h3>{svc(b.service_id)}</h3>
                <span className="mu sm">{when(b, tr)}{b.address ? ` · ${b.address}` : ''}{b.address && PRE.includes(b.status) ? ` (${tr('area: the exact address after you confirm')})` : ''}{b.client?.full_name ? ` · ${b.client.full_name}` : ''}</span>
                {b.notes && <span className="mu xs" style={{ display: 'block' }}>“{b.notes}”</span>}</span>
              <span className="chips">
                {b.status === 'requested' && <StatusBtn id={b.id} s="confirmed" l={tr('Confirm')} seen={b.starts_at} />}
                {b.status === 'confirmed' && <StatusBtn id={b.id} s="on_the_way" l={tr('On my way')} />}
                {['confirmed', 'on_the_way'].includes(b.status) && <StatusBtn id={b.id} s="in_progress" l={tr('Start')} />}
                {b.status === 'in_progress' && <StatusBtn id={b.id} s="done" l={tr('Done')} />}
              </span>
              {['in_progress', 'done'].includes(b.status) && <div style={{ gridColumn: '1/-1' }}><InvoiceLink inv={invOf(b.id)} booking={b.id} tr={tr} biller /></div>}
              {b.status === 'done' && !rated.has(b.id) && <form action={rateClient} className="list" style={{ gridColumn: '1/-1', gap: 8 }}>
                <input type="hidden" name="booking" value={b.id} /><input type="hidden" name="client" value={b.client_id} />
                <b className="sm">{tr('Rate this client (private, only pros see it)')}</b>
                <div className="row2">{[['agreements', 'Kept agreements'], ['access', 'Access to the job'], ['payment', 'Paid on time']].map(([k, l]) => <label key={k} className="f">{tr(l)}<select className="inp" name={k} defaultValue="5">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>)}</div>
                <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save rating')}</button>
                <span className="mu xs">{tr('The client’s review of you is published once you both have rated.')}</span>
              </form>}
              {['confirmed', 'on_the_way', 'in_progress', 'done'].includes(b.status) && <div style={{ gridColumn: '1/-1' }} className="list">
                <JobPhotos photos={photosOf(b.id)} tr={tr} />
                {photosOf(b.id).length > 0 && (photosOf(b.id).some((p: any) => p.client_hidden)
                  ? <span className="mu xs">{tr('The client asked to keep these photos private.')}</span>
                  : <form action={publishJobPhotos} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="booking" value={b.id} /><input type="hidden" name="on" value={photosOf(b.id).some((p: any) => p.public) ? '0' : '1'} />
                      <button className="btn ghost sm">{photosOf(b.id).some((p: any) => p.public) ? `✓ ${tr('Shown on my page')} · ${tr('Hide')}` : tr('Show these photos on my page')}</button>
                      <span className="mu xs">{tr('Only if there are no faces, house numbers, addresses or personal items. Clients find you by photo search.')}</span></form>)}
                {(b.status === 'in_progress' || b.status === 'done') && <div className="list" style={{ gap: 6 }}>
                  <b className="sm">🔩 {tr('Parts installed')}</b>
                  {partsOf(b.id).map((x: any) => <form key={x.id} action={deleteJobPart} className="chips sm" style={{ alignItems: 'center' }}><input type="hidden" name="id" value={x.id} />
                    <span>{[x.brand, x.part_no, x.name].filter(Boolean).join(' · ')}</span><button className="linkbtn xs">{tr('Delete')}</button></form>)}
                  <form action={addJobPart} className="partform"><input type="hidden" name="booking" value={b.id} />
                    <input className="inp" name="brand" maxLength={40} placeholder={tr('Brand (e.g. Grohe)')} aria-label={tr('Brand')} />
                    <input className="inp" name="part_no" maxLength={40} placeholder={tr('Part number (e.g. 47678000)')} aria-label={tr('Part number')} />
                    <input className="inp" name="name" minLength={2} maxLength={120} required placeholder={tr('What part (e.g. shower cartridge)')} aria-label={tr('Part')} />
                    <PhotoPicker saved={partsOf(b.id).map((x: any) => x.photo_url).filter(Boolean)} name="part_photo" prefix="part" max={1} label={tr('Photo of the old part (optional)')} />
                    <SubmitButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Add part')}</SubmitButton>
                    <span className="mu xs">{tr('Clients who photograph the same part will find you.')}</span></form>
                </div>}
                <form action={addPhotos} className="list">
                  <input type="hidden" name="booking" value={b.id} /><input type="hidden" name="kind" value={b.status === 'done' || b.status === 'in_progress' ? 'after' : 'before'} />
                  {/* saved photos leave the picker, so BEFORE photos are not sent again as AFTER */}
                  <PhotoPicker saved={photosOf(b.id).map((x: any) => x.url)} name="work_url" prefix="job" max={8} label={tr(b.status === 'done' || b.status === 'in_progress' ? 'Add AFTER photos' : 'Add BEFORE photos')} />
                  <SubmitButton className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save job photos')}</SubmitButton>
                </form>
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
                  <form action={deletePhoto}><input type="hidden" name="id" value={p.id} /><button className="btn ghost sm pd-del">{tr('Delete photo')}</button></form>
                </div>
              </div>);
            })}</div></>}
          {/* saved photos leave the picker, so they are not sent again with the next ones */}
          <form action={addPhotos} className="list"><PhotoPicker saved={(portfolio ?? []).map((x: any) => x.url)} name="work_url" prefix="work" max={24} label={tr('Add work photos')} />
            <select className="inp" name="service" defaultValue="" style={{ width: 'auto' }} aria-label={tr('What job is this?')}><option value="">{tr('What job is this? (helps photo search)')}</option>
              {SERVICES.filter((s) => s.trade === proRow?.trade).map((s) => <option key={s.id} value={s.id}>{svcName(s, lang)}</option>)}</select>
            <SubmitButton className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save photos')}</SubmitButton></form>
        </div>
        </details>
      </>}

      {me.companies.some((c) => c.role !== 'technician') && <div className="note" style={{ marginBottom: 18 }}>{tr('Manage your company jobs and team on the')} <Link href="/business">{tr('Business page')}</Link>.</div>}

      <h3>{tr('My bookings')}</h3>
      <div className="list">
        {(mine ?? []).map((b: any) => (
          <div key={b.id} className="card formcard">
            <div><span className="status">{tr(STATUS[b.status] ?? b.status)}</span> <Link className="xs" href={`/orders/${b.id}`}>{tr('Open order')} →</Link>
              <h3 style={{ margin: '4px 0' }}>{svc(b.service_id)}{b.price_estimate ? ` · ~${usd(b.price_estimate)}` : ''}</h3>
              <span className="mu sm">{when(b, tr)}{b.company ? ` · ${b.company.name}` : ''}</span></div>
            {b.pro ? <div className="sm">{tr('Your pro')}: <Link href={`/pro/${b.pro.slug}`}><b>{b.pro.display_name}</b></Link>{b.chosen_by === 'office' && <span className="mu xs"> · {tr('assigned by the office')}</span>}</div>
              : <div className="mu sm">{tr('The office will assign a technician. You will see who is coming here.')}</div>}
            {invOf(b.id) && <InvoiceLink inv={invOf(b.id)} booking={b.id} tr={tr} />}
            {photosOf(b.id).length > 0 && <JobPhotos photos={photosOf(b.id)} tr={tr} />}
            {photosOf(b.id).some((p: any) => p.public) && <form action={hideJobPhotos} className="chips" style={{ alignItems: 'center' }}><input type="hidden" name="booking" value={b.id} />
              <span className="mu xs">{tr('Your pro shows these photos on their page (no faces or addresses).')}</span><button className="btn ghost sm">{tr('Keep them private')}</button></form>}
            {b.proposed && !['done', 'cancelled', 'on_the_way', 'in_progress'].includes(b.status) && <div className="note">
              {tr('{company} asks to change your technician to', { company: b.company?.name ?? '' })} <Link href={`/pro/${b.proposed.slug}`}><b>{b.proposed.display_name}</b></Link>.
              <div className="chips" style={{ marginTop: 8 }}>
                {/* the technician shown here goes along: if the office proposed someone else meanwhile, the answer is not theirs */}
                <form action={answerSwap}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="shown" value={b.proposed.id} /><input type="hidden" name="accept" value="1" /><button className="btn sm">{tr('Accept')}</button></form>
                <form action={answerSwap}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="shown" value={b.proposed.id} /><input type="hidden" name="accept" value="0" /><button className="btn ghost sm">{tr('Keep my pro')}</button></form>
              </div></div>}
            {['requested', 'assigning', 'needs_time', 'confirmed'].includes(b.status) && <CancelOrder action={setStatus} id={b.id} label="Cancel" question={tr(b.pro ? 'Cancel this visit? {name} gets a notification right away.' : 'Cancel this request? {name} gets a notification right away.', { name: b.pro?.display_name ?? b.company?.name ?? '' })} />}
            {b.status === 'done' && b.pro && !done.has(b.id) && (
              <form action={submitReview} className="list">
                <input type="hidden" name="id" value={b.id} />
                <b>{tr('Rate {name}', { name: b.pro.display_name })}</b>
                {SKILLS.map(([k, l]) => <label key={k} className="f">{tr(l)}<select className="inp" name={k} defaultValue="5">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{'★'.repeat(n)} {n}</option>)}</select></label>)}
                {b.company && <label className="f">{tr('How did the office of {name} organize the visit?', { name: b.company.name })}<select className="inp" name="office" defaultValue="5">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{'★'.repeat(n)} {n}</option>)}</select></label>}
                <label className="f">{tr('What went well or wrong?')}<textarea className="inp" name="body" maxLength={2000} /></label>
                <label className="f">{tr('Would you hire again? (private)')}<select className="inp" name="again"><option value="1">{tr('Yes')}</option><option value="0">{tr('No')}</option></select></label>
                <button className="btn">{tr('Post review')}</button>
                <span className="mu xs">{tr('Your review is published when the pro rates the visit too, or after 14 days. Honest reviews are never removed.')}</span>
              </form>
            )}
          </div>
        ))}
        {!(mine ?? []).length && <div className="card empty">{tr('No bookings yet.')} <Link href="/search">{tr('Find a pro')}</Link></div>}
      </div>
      <form action={setEmailNotify} className="card bk" style={{ marginTop: 18 }}>
        <span><b>✉ {tr('Email notifications')}: {emailOn ? tr('on') : tr('off')}</b><br /><span className="mu sm">{tr('New messages, requests, quotes and order steps come to your email, in the language you chose on the site. Likes and comments stay on the site.')}</span></span>
        <input type="hidden" name="on" value={emailOn ? '0' : '1'} /><button className={`btn sm${emailOn ? ' ghost' : ''}`}>{tr(emailOn ? 'Turn off' : 'Turn on')}</button>
      </form>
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

function InvoiceLink({ inv, booking, tr, biller }: { inv?: { id: string; number: string; status: string; total: number }; booking: string; tr: T; biller?: boolean }) {
  if (!inv) return biller ? <Link className="btn ghost sm" href={`/invoice/new?booking=${booking}`}>{tr('Create invoice')}</Link> : null;
  const st = tr(inv.status === 'draft' ? 'Draft' : inv.status === 'sent' ? 'Awaiting payment' : 'Paid');
  return <Link className="btn ghost sm" href={`/invoice/${inv.id}`}>{tr('Invoice')} {inv.number} · ${Number(inv.total).toFixed(2)} · {st}</Link>;
}
