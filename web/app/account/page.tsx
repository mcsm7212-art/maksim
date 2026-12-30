import SectionIcon, { type SectionName } from '@/components/SectionIcon';
import SignOut from '@/components/SignOut';
import Link from 'next/link';
import ActionForm from '@/components/ActionForm';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { SERVICES, serviceById, usd } from '@/lib/catalog';
import { counted, read } from '@/lib/read';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { todayWords } from '@/lib/time';
import PhotoPicker from '@/components/PhotoPicker';
import Press from '@/components/Press';
import SubmitButton from '@/components/SubmitButton';
import PhotoDetailsForm from '@/components/PhotoDetailsForm';
import { byUpload, dimsOf, monthLabel, thumbOf } from '@/lib/photo-info';
import PhotoCopies from '@/components/PhotoCopies';
import { ourFile, ownPhotoUrl } from '@/lib/photos';
import ProDesk, { DeskStats, DeskTop } from '@/components/ProDesk';
import ProToday from '@/components/ProToday';
import ProChecks from '@/components/ProChecks';
import NotesBox, { type Note } from '@/components/NotesBox';
import StartHere from '@/components/StartHere';
import Begun from '@/components/Begun';
import { unread as unreadCounts } from '@/lib/unread';
import { CITIES } from '@/lib/areas';
import { requestClosing } from '@/lib/orders';
import { clientActCount } from '@/lib/order-count';
import { syncBusyLater } from '@/lib/calendar-sync';
import { getLang, titled } from '@/lib/i18n';
import { makeT, svcName } from '@/lib/i18n-core';
import { FORMS, nForm } from '@/lib/i18n-base';
import { navKind, workKind } from '@/lib/mode';
import { addPhotos, answerSwap, deletePhotoNow } from './actions';
import DeleteLater, { DeleteLaterButton } from '@/components/DeleteLater';
import { moneyHidden } from '@/lib/money-view';
import { visionEnabled } from '@/lib/vision';

export const generateMetadata = titled('My account');
/* eslint-disable @typescript-eslint/no-explicit-any */
const PRO_FIELDS = 'id, slug, display_name, accent, photo_url';

export default async function Account({ searchParams }: { searchParams: Promise<{ booked?: string; joined?: string; find?: string; team?: string; left?: string; mate?: string; out?: string }> }) {
  const lang = await getLang(); const tr = makeT(lang);
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr('My account')}</h2><p className="mu">{tr('Demo mode: accounts turn on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account');
  const sp = await searchParams;
  if (sp.out === 'failed') redirect('/account/settings?out=failed#out-all');
  const work = workKind(me), nav = await navKind(me), hiring = nav === 'client';
  // A client with a pro account should not load a second dashboard or sync their work calendar.
  const workingPro = !hiring && !!me.pro;
  const sb = await supabaseServer();
  // (a database that does not answer never looks like an empty account or a pro without a trade, a license and photos: read())
  const [notes, mine, openCount, doneCount, clientJobs, proRow, repRow] = await Promise.all([
    sb.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(8).then(read),
    // The profile is a short hub: the orders themselves are on Orders. Here only a company's request to change the
    // technician of an open job, which waits for the client's answer.
    hiring ? sb.from('bookings').select(`id, status, starts_at, pro_id, company_id, swap_proposed_pro, proposed:pros!bookings_swap_proposed_pro_fkey(${PRO_FIELDS}), company:companies(slug, name)`).eq('client_id', me.id).not('swap_proposed_pro', 'is', null).not('status', 'in', '(done,cancelled,on_the_way,in_progress)').order('created_at', { ascending: false }).limit(10).then(read) : [],
    // The pro's jobs are on Today (now), in Requests (all) and on each job's page: here only how many, for a new pro's start.
    workingPro ? sb.from('bookings').select('id', { count: 'exact', head: true }).eq('pro_id', me.id).not('status', 'in', '(cancelled,done)').then(counted) : 0,
    // (the number clients read: the finished jobs of a company one has left are closed, 0109, and count all the same)
    workingPro ? sb.rpc('pro_done_jobs', { p: me.id }).then((r) => Number(read(r) ?? 0)) : 0,
    hiring ? sb.from('bookings').select('id', { count: 'exact', head: true }).eq('client_id', me.id).then(counted) : 0,
    workingPro ? sb.from('pros').select('ext_links, accepting, paused_until, public_phone, call_from, online_until, online_area, online_radius_mi, online_live, service_radius_mi, area, status, license_status, trade, display_name, photo_url, bio, service_polygon, base_lat, license_no, license_auto, company_id, min_job, company:companies(license_no, status), id_verified, id_checked_at, id_changed_at, license_checked_at, response_minutes, pro_services(count)').eq('id', me.id).maybeSingle().then(read) as Promise<any> : null as any,
    // the pro's rating as clients see it (weighted overall stars of published reviews)
    workingPro ? sb.from('pro_stats').select('rating, reviews, counted').eq('pro_id', me.id).maybeSingle().then((r) => read<any>(r)) : null,
  ]);
  // Busy times from the pro's own calendar are read again behind this page (every 30 minutes at most).
  const calendar = workingPro ? await syncBusyLater(me.id) : null;
  // A pro with no jobs yet sees the first steps right under Today, instead of empty lists.
  const newPro = workingPro && !openCount && !doneCount;
  // Photos: my portfolio (if pro); a client's job photos are on each order's page.
  const [portfolio, { data: olderRows }, act, toPay, asked] = await Promise.all([
    workingPro ? sb.from('pro_photos').select('id, url, caption, title, price, city, done_month, duration, warranty, permit, materials, service_id, created_at').eq('pro_id', me.id).eq('kind', 'portfolio').order('created_at', { ascending: false }).then(read) : [] as any[],
    // my photos saved before the small and screen-size copies existed (not the ones a client agreed to: their yes is for this very file, 0109)
    workingPro ? sb.from('pro_photos').select('id, url').eq('pro_id', me.id).is('booking_id', null).not('url', 'like', '%-hdm-%').limit(300) : Promise.resolve({ data: [] as any[] }),
    // the hub's numbers: my orders that wait for me (a time to pick, a quote to answer, a job to confirm) and my bills to pay
    hiring ? clientActCount(me.id) : 0,
    hiring ? sb.from('invoices').select('id', { count: 'exact', head: true }).eq('client_id', me.id).eq('status', 'sent').is('client_paid_at', null).gt('total', 0).then(counted) : 0, // a bill of $0 asks for nothing
    hiring ? sb.from('questions').select('id', { count: 'exact', head: true }).eq('user_id', me.id).then(counted) : 0, // my questions to the pros
  ]);
  // the exact number of unread notifications (the box shows the newest 8; all of them are on /account/notifications)
  const unread = (await unreadCounts(me.id)).any;
  const tradeSvcs = SERVICES.filter((x) => x.trade === proRow?.trade).map((x) => ({ id: x.id, name: svcName(x, lang) }));
  // The older photos of my own page (saved before the small and screen-size copies existed): the page makes the copies once. A photo of a job keeps its file (0109).
  const oldPhotos = (olderRows ?? []).filter((p: any) => ownPhotoUrl(p.url, me.id) && !dimsOf(p.url) && /\/[a-z]+(?:-hd)?-\d{12,14}-[a-z0-9]+\.jpg$/.test(p.url)).map((p: any) => ({ id: p.id as string, url: p.url as string }));

  const modeSwitch = (() => {
    if (!work) return null;
    return (
      <form action="/mode" method="post" className="mode-switch" aria-label={tr('Mode')}>
        <button name="to" value="work" aria-pressed={!hiring}>{tr(work === 'company' ? 'Company office' : 'Working as a pro')}</button>
        <button name="to" value="hire" aria-pressed={hiring}>{tr('Hiring')}</button>
      </form>
    );
  })();
  const nameLook = `acct-name${!me.name ? ' mail' : me.name.length > 20 ? ' long' : ''}`;
  const whoAmI = (h: 'h1' | 'h2') => (
    <div className="acct-who">
      {/* (a manager of an office signs in with a client's account: the bar and the pages are the office's) */}
      <div><div className="eyebrow">{tr(me.role === 'admin' ? 'Admin' : hiring ? 'Client' : me.role === 'pro' ? 'Pro' : me.role === 'company' || me.companies.some((c) => c.role !== 'technician') ? 'Company' : 'Client')}</div>
        {h === 'h1' ? <h1 className={nameLook}>{me.name || me.email}</h1> : <h2 className={nameLook}>{me.name || me.email}</h2>}</div>
      <SignOut icon={<SectionIcon name="exit" size={17} />} label={tr('Sign out')} className="btn ghost sm" />
    </div>
  );
  const clientSide = hiring && (
    <>
      {/* a company asks to change the technician of an open job: answered right here (and on the order's page) */}
      {(mine ?? []).filter((b: any) => b.proposed && !requestClosing(b)).map((b: any) => (
        <div key={b.id} className="note" style={{ marginBottom: 12 }}>
          {tr('{company} asks to change your technician to', { company: b.company?.name ?? '' })} <Link href={`/pro/${b.proposed.slug}`}><b>{b.proposed.display_name}</b></Link>. <Link className="xs" href={`/orders/${b.id}`}>{tr('Open order')} →</Link>
          <div className="chips" style={{ marginTop: 8 }}>
            {/* the technician shown here goes along, and the one who is on the visit: if the office proposed someone else meanwhile, the answer is not theirs */}
            <Press action={answerSwap}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="shown" value={b.proposed.id} /><input type="hidden" name="stays" value={b.pro_id ?? ''} /><input type="hidden" name="accept" value="1" /><button className="btn sm">{tr('Accept')}</button></Press>
            <Press action={answerSwap}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="shown" value={b.proposed.id} /><input type="hidden" name="stays" value={b.pro_id ?? ''} /><input type="hidden" name="accept" value="0" /><button className="btn ghost sm">{tr('Keep my pro')}</button></Press>
          </div></div>))}
      {/* the profile is a short hub: each place in one tap, with what waits there */}
      <h2 className="h3">{tr('My account')}</h2>
      <nav className="hub" aria-label={tr('My account')}>
        <HubLink href="/orders" icon="orders" title={tr('Orders')} hot={(act ?? 0) > 0}
          note={(act ?? 0) > 0 ? nForm(act ?? 0, lang, FORMS.waitYou) : tr('Your visits: time, price, steps')} />
        <HubLink href="/account/bills" icon="invoice" title={tr('My bills')} hot={(toPay ?? 0) > 0}
          note={(toPay ?? 0) > 0 ? tr('{n} to pay', { n: toPay ?? 0 }) : tr('What is due and what is paid')} />
        <HubLink href="/my-home" icon="home" title={tr('My home')} note={tr('Finished jobs, parts and warranties')} />
        <HubLink href="/my-pros" icon="heart" title={tr('My pros')} note={tr('Saved pros, Book again')} />
        <HubLink href="/messages" icon="chat" title={tr('Messages')} note={tr('Chats and quotes')} />
        {(asked ?? 0) > 0 && <HubLink href="/questions?show=mine" icon="ask" title={tr('My questions')} note={tr('What you asked, with the answers')} />}
      </nav>
      {clientJobs === 0 && <StartHere tr={tr} what="Your orders, bills and finished jobs will appear here. Start by finding a pro for your job." />}
    </>);
  const hide = Boolean(me.pro || me.companies.length) && await moneyHidden();
  const notesBox = <NotesBox notes={(notes ?? []) as Note[]} unread={unread} open={!workingPro && unread > 0} hide={hide} tr={tr} lang={lang} />;
  // the company a technician works for (Today names it, with a way to reach its office)
  const tm = me.companies.find((c) => c.role === 'technician');
  const teamOf = me.pro && tm ? { id: tm.id, slug: tm.slug, name: tm.name } : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: workingPro ? 980 : 820 }}>
      {oldPhotos.length > 0 && <PhotoCopies photos={oldPhotos} />}
      {!workingPro ? <>{whoAmI('h1')}{modeSwitch}</> : <div className="today-head"><h1>{tr('Today')}</h1><span className="mu">{todayWords(lang)}</span></div>}
      {sp.booked && <div className="note" style={{ marginBottom: 14 }}>{tr('Request sent. You will get a notification when it is confirmed.')}</div>}
      {sp.joined === 'pro' && me.pro?.status !== 'verified' && <div className="note" style={{ marginBottom: 14 }}>{tr(proRow?.license_no ? 'Profile created. Clients can already find you: your page is marked “New · not checked yet” until we check your ID and license.' : 'Profile created. Clients can already find you: your page is marked “New · not checked yet” until we check your ID.')}</div>}
      {sp.mate && me.pro?.status !== 'verified' && <div className="note" style={{ marginBottom: 14 }}>🤝 {tr('When your profile is checked, you and the colleague who invited you are friends.')}</div>}
      {sp.joined === 'pro' && sp.team && <div className="note" role="alert" style={{ marginBottom: 14 }}>⚠ {tr('Your profile is saved, but you did not join the team: the invite link stopped working ({why}). Ask the office for a new link and open it while signed in.', { why: tr(({ used: 'someone else already used it', expired: 'it expired', missing: 'it does not exist', member: 'you are already on this team', other_office: 'you are in another company office', unchecked: 'the company’s license is still being checked' } as Record<string, string>)[sp.team] ?? 'it could not be used') })}</div>}
      {sp.joined === 'team' && (() => { const team = me.companies.find((c) => c.role === 'technician'); return team && <div className="note" style={{ marginBottom: 14 }}>✅ {tr(proRow?.trade === 'handyman' ? (team.status === 'verified' && me.pro?.status === 'verified' ? 'You joined {company} as a technician. Its office can now see your schedule and assign you jobs.' : 'You joined {company} as a technician. Its office can now see your schedule.') // (what a handyman may take stands below: ProChecks)
        : team.status !== 'verified' ? 'You joined {company} as a technician. Its office can now see your schedule. Jobs come through the office and you work under the company’s license once NovaFides has checked the company.'
        : me.pro?.status === 'verified' ? 'You joined {company} as a technician. Its office can now see your schedule and assign you jobs; you work under the company’s license.' : 'You joined {company} as a technician. Its office can now see your schedule, and you work under the company’s license.', { company: team.name })}{me.pro?.status !== 'verified' ? ` ${tr('The office can give you visits after NovaFides has checked your ID.')} ${tr('Clients already see your page, marked “New · not checked yet” until we check your ID.')}` : ''}</div>; })()}
      {(sp.left === 'office' || sp.left === 'both') && <div className="okmsg" role="status" style={{ marginBottom: 14 }}>{tr('You left the company office. Your account stays; the office is closed to you.')}{sp.left === 'both' && ` ${tr('Your company visits that were not under way went back to the office, and the clients know. You now work on your own: add your own license and hours if needed.')}`}</div>}
      {sp.joined === 'wait' && <div className="note" style={{ marginBottom: 14 }}>⏳ {tr('Invite accepted. The owner approves it, then the office opens to you. You get a notification.')}</div>}

      {!me.pro && <Begun id="pro-new" href="/join/pro" say={tr('Your pro profile is not created yet. What you typed is kept in this browser.')} go={tr('Go on with the profile')} />}
      {!me.companies.length && <Begun id="company-new" href="/join/company" say={tr('Your company is not registered yet. What you typed is kept in this browser.')} go={tr('Go on with the registration')} />}

      {!workingPro && notesBox}
      {clientSide}

      {workingPro && me.pro && <>
        <DeskTop row={proRow} tr={tr} lang={lang} rep={{ rating: repRow?.rating != null ? Number(repRow.rating) : null, reviews: Number(repRow?.reviews ?? 0), counted: repRow?.counted != null ? Number(repRow.counted) : undefined, reply: proRow?.response_minutes ?? null }} />
        <ProToday team={teamOf} uid={me.id} tr={tr} lang={lang} newPro={newPro} hide={hide} calendar={calendar} />
        {/* a new pro: the first steps right under Today; later they sit lower (each card shows only while it is needed) */}
        {newPro && <div id="first-steps"><ProChecks team={teamOf?.name} row={proRow} slug={me.pro.slug} photos={(portfolio ?? []).length} doneJobs={doneCount ?? 0} tr={tr} lang={lang} /></div>}
        <ProDesk me={{ id: me.id, pro: { slug: me.pro.slug } }} row={proRow} tr={tr} after={<>
        {notesBox}
        {!newPro && <div id="first-steps"><ProChecks team={teamOf?.name} row={proRow} slug={me.pro.slug} photos={(portfolio ?? []).length} doneJobs={doneCount ?? 0} tr={tr} lang={lang} fold /></div>}
        <details className="card desk-photos" id="work-photos"><summary className="di-h"><SectionIcon name="photo" /><b>{tr('My work photos')}</b> <span className="mu sm">({(portfolio ?? []).length})</span></summary>
        <div className="formcard" style={{ marginTop: 10 }}>
          {(portfolio ?? []).length > 0 && <>
            {(portfolio ?? []).some((p: any) => !p.title && !p.caption && !p.price) && <p className="note sm" style={{ margin: '0 0 10px' }}>{tr('Add what was done and the price under your photos: clients look for this first.')}</p>}
            <div className="pd-list">
            {[...(portfolio ?? [])].sort(byUpload).map((p: any) => {
              const sv = p.service_id ? serviceById(p.service_id) : null;
              const head = p.title || (sv ? svcName(sv, lang) : '');
              const bits = [p.price ? usd(p.price) : '', p.city ?? '', monthLabel(p.done_month, lang)].filter(Boolean);
              return (
              <DeleteLater key={p.id} run={deletePhotoNow.bind(null, p.id)} leave={`/api/photo-delete?id=${p.id}`} done="Photo deleted."><div className="pd-row">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <a href={`/${me.pro!.slug}?photo=${p.id}`} className="pd-thumb" aria-label={tr('See it as clients do')}>{ourFile(p.url) && <img src={thumbOf(p.url)} alt="" loading="lazy" />}</a>
                <div className="pd-sum">
                  <b>{head || <span className="mu">{tr('No details yet')}</span>}</b>
                  {bits.length > 0 && <span className="mu sm">{bits.join(' · ')}</span>}
                  <details className="pd-edit"><summary className="btn ghost sm">{tr(head || p.caption || p.price ? 'Edit details' : 'Add details')}</summary>
                    <PhotoDetailsForm p={p} services={tradeSvcs} cities={CITIES.map((c) => c.name)} licensed={proRow?.trade !== 'handyman' && (Boolean(proRow?.company_id) || proRow?.license_status === 'verified')} /></details>
                  <DeleteLaterButton className="btn ghost sm pd-del" label={tr('Delete photo')} />
                </div>
              </div></DeleteLater>);
            })}</div></>}
          {/* saved photos leave the picker, so they are not sent again with the next ones */}
          <ActionForm action={addPhotos} className="list" draft="work"><PhotoPicker saved={(portfolio ?? []).map((x: any) => x.url)} name="work_url" prefix="work" draft="work" max={24} label={tr('Add work photos')} />
            <select className="inp" name="service" defaultValue="" style={{ width: 'auto' }} aria-label={tr('What job is this?')}><option value="">{tr(visionEnabled() ? 'What job is this? (helps photo search)' : 'What job is this?')}</option>
              {SERVICES.filter((s) => s.trade === proRow?.trade).map((s) => <option key={s.id} value={s.id}>{svcName(s, lang)}</option>)}</select>
            <SubmitButton className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save photos')}</SubmitButton></ActionForm>
        </div>
        </details>
        <DeskStats tr={tr} />
        </>} />
      </>}

      {nav === 'company' && <div className="note" style={{ marginBottom: 18 }}>{tr('Manage your company jobs and team on the')} <Link href="/business">{tr('Business page')}</Link>.</div>}
      {!workingPro && <Link className="btn ghost account-prefs" id="my-name" href="/account/settings"><SectionIcon name="settings" />{tr('Settings')}</Link>}
      {workingPro && <div className="card acct-end">{whoAmI('h2')}{modeSwitch}</div>}
      {/* A bookmarked pro task in hiring mode still has a way back to the right dashboard. */}
      {hiring && me.pro && ['first-steps', 'check', 'work-photos'].map((id) => (
        <form key={id} id={id} className="switch-target" action="/mode" method="post">
          <input type="hidden" name="section" value={id} />
          <button className="btn" name="to" value="work"><SectionIcon name="switch" />{tr('Switch to pro work')}</button>
        </form>))}
    </div></section>
  );
}



/** One place of the client's hub: an icon, its name and what waits there. */
function HubLink({ href, icon, title, note, hot }: { href: string; icon: SectionName; title: string; note: string; hot?: boolean }) {
  return <Link href={href} className={`card hub-i${hot ? ' hot' : ''}`}><span className="hub-ic" aria-hidden><SectionIcon name={icon} size={23} /></span><span style={{ minWidth: 0 }}><b>{title}</b><br /><span className={hot ? 'hub-n' : 'mu xs'}>{note}</span></span></Link>;
}

