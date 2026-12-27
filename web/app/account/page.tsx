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
import { addPhotos, answerSwap, deletePhotoNow, saveMyName, setEmailNotify, setUrgent } from './actions';
import DeleteLater, { DeleteLaterButton } from '@/components/DeleteLater';
import { moneyHidden } from '@/lib/money-view';
import { visionEnabled } from '@/lib/vision';
import { emailSays } from './contact/words';

export const generateMetadata = titled('My account');
/* eslint-disable @typescript-eslint/no-explicit-any */
const PRO_FIELDS = 'id, slug, display_name, accent, photo_url';

export default async function Account({ searchParams }: { searchParams: Promise<{ booked?: string; joined?: string; find?: string; team?: string; left?: string; mate?: string; out?: string }> }) {
  const lang = await getLang(); const tr = makeT(lang);
  if (!isLive()) return <section className="sec pad"><div className="in"><h2>{tr('My account')}</h2><p className="mu">{tr('Demo mode: accounts turn on when the database is connected.')}</p></div></section>;
  const me = await getMe();
  if (!me) redirect('/login?next=/account');
  const sp = await searchParams;
  const sb = await supabaseServer();
  // (a database that does not answer never looks like an empty account or a pro without a trade, a license and photos: read())
  const [notes, mine, openCount, doneCount, clientJobs, proRow, repRow] = await Promise.all([
    sb.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(8).then(read),
    // The profile is a short hub: the orders themselves are on Orders. Here only a company's request to change the
    // technician of an open job, which waits for the client's answer.
    sb.from('bookings').select(`id, status, starts_at, pro_id, company_id, swap_proposed_pro, proposed:pros!bookings_swap_proposed_pro_fkey(${PRO_FIELDS}), company:companies(slug, name)`).eq('client_id', me.id).not('swap_proposed_pro', 'is', null).not('status', 'in', '(done,cancelled,on_the_way,in_progress)').order('created_at', { ascending: false }).limit(10).then(read),
    // The pro's jobs are on Today (now), in Requests (all) and on each job's page: here only how many, for a new pro's start.
    me.pro ? sb.from('bookings').select('id', { count: 'exact', head: true }).eq('pro_id', me.id).not('status', 'in', '(cancelled,done)').then(counted) : 0,
    // (the number clients read: the finished jobs of a company one has left are closed, 0109, and count all the same)
    me.pro ? sb.rpc('pro_done_jobs', { p: me.id }).then((r) => Number(read(r) ?? 0)) : 0,
    sb.from('bookings').select('id', { count: 'exact', head: true }).eq('client_id', me.id).then(counted),
    me.pro ? sb.from('pros').select('ext_links, accepting, paused_until, public_phone, call_from, online_until, online_area, online_radius_mi, online_live, service_radius_mi, area, status, license_status, urgent_ok, urgent_fee, trade, display_name, photo_url, bio, service_polygon, base_lat, license_no, license_auto, company_id, min_job, company:companies(license_no, status), id_verified, id_checked_at, id_changed_at, license_checked_at, response_minutes, pro_services(count)').eq('id', me.id).maybeSingle().then(read) as Promise<any> : null as any,
    // the pro's rating as clients see it (weighted overall stars of published reviews)
    me.pro ? sb.from('pro_stats').select('rating, reviews, counted').eq('pro_id', me.id).maybeSingle().then((r) => read<any>(r)) : null,
  ]);
  // Busy times from the pro's own calendar are read again behind this page (every 30 minutes at most).
  const calendar = me.pro ? await syncBusyLater(me.id) : null;
  // A pro with no jobs yet sees the first steps right under Today, instead of empty lists.
  const newPro = Boolean(me.pro) && !openCount && !doneCount;
  // Photos: my portfolio (if pro); a client's job photos are on each order's page.
  const [portfolio, { data: olderRows }, act, toPay, taken, asked] = await Promise.all([
    me.pro ? sb.from('pro_photos').select('id, url, caption, title, price, city, done_month, duration, warranty, permit, materials, service_id, created_at').eq('pro_id', me.id).eq('kind', 'portfolio').order('created_at', { ascending: false }).then(read) : [] as any[],
    // my photos saved before the small and screen-size copies existed (not the ones a client agreed to: their yes is for this very file, 0109)
    me.pro ? sb.from('pro_photos').select('id, url').eq('pro_id', me.id).is('booking_id', null).not('url', 'like', '%-hdm-%').limit(300) : Promise.resolve({ data: [] as any[] }),
    // the hub's numbers: my orders that wait for me (a time to pick, a quote to answer, a job to confirm) and my bills to pay
    clientActCount(me.id),
    sb.from('invoices').select('id', { count: 'exact', head: true }).eq('client_id', me.id).eq('status', 'sent').is('client_paid_at', null).gt('total', 0).then(counted), // a bill of $0 asks for nothing
    // posts, comments… of mine that the owner of the site removed (the reason and a second look: /account/removed)
    sb.from('removed_things').select('id', { count: 'exact', head: true }).eq('author_id', me.id).then(counted),
    sb.from('questions').select('id', { count: 'exact', head: true }).eq('user_id', me.id).then(counted), // my questions to the pros
  ]);
  // the exact number of unread notifications (the box shows the newest 8; all of them are on /account/notifications)
  const unread = (await unreadCounts(me.id)).any;
  const tradeSvcs = SERVICES.filter((x) => x.trade === proRow?.trade).map((x) => ({ id: x.id, name: svcName(x, lang) }));
  // The older photos of my own page (saved before the small and screen-size copies existed): the page makes the copies once. A photo of a job keeps its file (0109).
  const oldPhotos = (olderRows ?? []).filter((p: any) => ownPhotoUrl(p.url, me.id) && !dimsOf(p.url) && /\/[a-z]+(?:-hd)?-\d{12,14}-[a-z0-9]+\.jpg$/.test(p.url)).map((p: any) => ({ id: p.id as string, url: p.url as string }));

  // (never an empty phone box that would be saved over the real number)
  const prof = read<{ email_notify: boolean | null; phone: string | null } | null>(await sb.from('profiles').select('email_notify, phone').eq('id', me.id).maybeSingle());
  const emailOn = prof?.email_notify ?? true;
  // One account, two sides (audit p9): which one the bottom bar and menu lead with. A pro finds it at the end of Today.
  const work = workKind(me), nav = await navKind(me), hiring = nav === 'client';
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
      <div><div className="eyebrow">{tr(me.role === 'admin' ? 'Admin' : me.role === 'pro' ? 'Pro' : me.role === 'company' || me.companies.some((c) => c.role !== 'technician') ? 'Company' : 'Client')}</div>
        {h === 'h1' ? <h1 className={nameLook}>{me.name || me.email}</h1> : <h2 className={nameLook}>{me.name || me.email}</h2>}</div>
      <SignOut label={tr('Sign out')} className="btn ghost sm" />
    </div>
  );
  // The name was asked once, with the first request: a mistyped one is corrected here, and it says who sees what of it. A pro
  // gives only the name (what they are called when they hire): the phone for calls is on "My work and prices".
  const [firstWord, nextWord] = me.name.trim().split(/\s+/);
  const myName = (!me.pro || hiring || (clientJobs ?? 0) > 0) && (
    <details className="rights sm my-name" id="my-name" open={!me.name.trim() || undefined}>
      <summary>{tr(me.pro ? 'Your name when you hire' : 'Your name and phone')}</summary>
      <ActionForm action={saveMyName} className="list" keep okText>
        <label className="f">{tr('Your name')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" defaultValue={me.name} placeholder={tr('First and last name')} /></label>
        {!me.pro && <label className="f">{tr('Your phone (optional)')}<input className="inp" name="phone" type="tel" inputMode="tel" maxLength={30} autoComplete="tel" placeholder="(650) 555-0123" defaultValue={prof?.phone ?? ''} /></label>}
        <span className="mu xs">{me.pro ? tr('The pro you hire sees the name of your page until the visit is confirmed, and this name after that.')
          : firstWord ? tr('A pro sees only “{name}” until a visit is confirmed. After that, your full name and phone.', { name: nextWord ? `${firstWord} ${nextWord[0]}.` : firstWord })
          : tr('A pro sees only your first name with one letter of the last name until a visit is confirmed. After that, your full name and phone.')} {firstWord && tr('Reviews, questions and comments you have already posted keep the name they were signed with.')}</span>
        <SubmitButton className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</SubmitButton>
      </ActionForm>
    </details>);
  // The client's side of the page. A pro in "Hiring" finds it first, as the bottom bar does (Orders, My bills, My home…), with
  // Today below it; a pro at work finds it below, once they ordered something themselves.
  const asClient = !me.pro || hiring;
  const clientSide = (asClient || (clientJobs ?? 0) > 0) && (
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
        <HubLink href="/orders" icon="📋" title={tr(nav === 'pro' ? 'Requests' : 'Orders')} hot={(act ?? 0) > 0}
          note={(act ?? 0) > 0 ? nForm(act ?? 0, lang, FORMS.waitYou) : tr('Your visits: time, price, steps')} />
        <HubLink href="/account/bills" icon="🧾" title={tr('My bills')} hot={(toPay ?? 0) > 0}
          note={(toPay ?? 0) > 0 ? tr('{n} to pay', { n: toPay ?? 0 }) : tr('What is due and what is paid')} />
        <HubLink href="/my-home" icon="🏠" title={tr('My home')} note={tr('Finished jobs, parts and warranties')} />
        <HubLink href="/my-pros" icon="♥" title={tr('My pros')} note={tr('Saved pros, Book again')} />
        <HubLink href="/messages" icon="💬" title={tr('Messages')} note={tr('Chats and quotes')} />
        {(asked ?? 0) > 0 && <HubLink href="/questions?show=mine" icon="❓" title={tr('My questions')} note={tr('What you asked, with the answers')} />}
      </nav>
      {clientJobs === 0 && asClient && <StartHere tr={tr} what="Your orders, bills and finished jobs will appear here. Start by finding a pro for your job." />}
    </>);
  const hide = Boolean(me.pro || me.companies.length) && await moneyHidden();
  const notesBox = <NotesBox notes={(notes ?? []) as Note[]} unread={unread} open={asClient && unread > 0} hide={hide} tr={tr} lang={lang} />;
  // the company a technician works for (Today names it, with a way to reach its office)
  const tm = me.companies.find((c) => c.role === 'technician');
  const teamOf = me.pro && tm ? { id: tm.id, slug: tm.slug, name: tm.name } : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: me.pro ? 980 : 820 }}>
      {oldPhotos.length > 0 && <PhotoCopies photos={oldPhotos} />}
      {asClient ? <>{whoAmI('h1')}{myName}{modeSwitch}</> : <div className="today-head"><h1>{tr('Today')}</h1><span className="mu">{todayWords(lang)}</span></div>}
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

      {asClient && notesBox}
      {me.pro && hiring && <>{clientSide}<div className="today-head"><h2>{tr('Today')}</h2><span className="mu">{todayWords(lang)}</span></div></>}

      {me.pro && <>
        <DeskTop row={proRow} tr={tr} lang={lang} rep={{ rating: repRow?.rating != null ? Number(repRow.rating) : null, reviews: Number(repRow?.reviews ?? 0), counted: repRow?.counted != null ? Number(repRow.counted) : undefined, reply: proRow?.response_minutes ?? null }} />
        <ProToday team={teamOf} uid={me.id} tr={tr} lang={lang} newPro={newPro} hide={hide} calendar={calendar} />
        {/* a new pro: the first steps right under Today; later they sit lower (each card shows only while it is needed) */}
        {newPro && <div id="first-steps"><ProChecks team={teamOf?.name} row={proRow} slug={me.pro.slug} photos={(portfolio ?? []).length} doneJobs={doneCount ?? 0} tr={tr} lang={lang} /></div>}
        <ProDesk me={{ id: me.id, pro: { slug: me.pro.slug } }} row={proRow} tr={tr} after={<>
        {!asClient && notesBox}
        {!newPro && <div id="first-steps"><ProChecks team={teamOf?.name} row={proRow} slug={me.pro.slug} photos={(portfolio ?? []).length} doneJobs={doneCount ?? 0} tr={tr} lang={lang} fold /></div>}
        <details className="card desk-photos" id="work-photos"><summary className="di-h"><img className="di" src="/icons/desk/photos.webp" alt="" width={44} height={30} /><b>{tr('My work photos')}</b> <span className="mu sm">({(portfolio ?? []).length})</span></summary>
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
        {/* a company's technician does not turn on urgent calls with a fee of their own (the office sets the prices);
            one that is already on stays here, so it can be turned off */}
        {proRow?.urgent_ok
          ? <div className="card bk urgent-set">
              <span className="di-row"><img className="di" src="/icons/desk/urgent.webp" alt="" width={44} height={30} /><span><b>{tr('Urgent calls')}: {tr('on')}</b><br />
                <span className="mu sm">{proRow?.urgent_fee != null ? tr('Clients see you as ready for urgent calls while you are online. Urgent call-out: +{fee}.', { fee: usd(Number(proRow.urgent_fee)) }) : tr('Clients see you as ready for urgent calls while you are online.')}</span></span></span>
              <ActionForm action={setUrgent}><input type="hidden" name="take" value="0" /><button className="btn ghost sm">{tr('Turn off')}</button></ActionForm>
            </div>
          : !teamOf && me.pro.status !== 'suspended' && <details className="card urgent-set urgent-fold">
              <summary className="di-row"><img className="di" src="/icons/desk/urgent.webp" alt="" width={44} height={30} /><span><b>{tr('Urgent calls')}: {tr('off')}</b> <span className="mu sm" style={{ whiteSpace: 'nowrap' }}>· {tr('Turn on')}</span></span></summary>
              <p className="mu sm" style={{ margin: '8px 0' }}>{tr('Turn on if you can come fast: while you are online, clients find you in “Urgent help”.')}</p>
              <ActionForm action={setUrgent} className="chips"><input type="hidden" name="take" value="1" />
                <input className="inp" name="fee" inputMode="decimal" maxLength={10} placeholder={tr('Extra fee, $ (optional)')} aria-label={tr('Extra fee for urgent call-out, $')} style={{ width: 190, padding: '7px 10px' }} />
                <button className="btn sm">⚡ {tr('I take urgent calls')}</button></ActionForm>
            </details>}
        </>} />
      </>}

      {me.companies.some((c) => c.role !== 'technician') && <div className="note" style={{ marginBottom: 18 }}>{tr('Manage your company jobs and team on the')} <Link href="/business">{tr('Business page')}</Link>.</div>}

      {(!me.pro || !hiring) && clientSide}
      <ActionForm action={setEmailNotify} className="card bk" style={{ marginTop: 18 }}>
        <span><b>✉ {tr('Email notifications')}: {emailOn ? tr('on') : tr('off')}</b><br /><span className="mu sm">{tr(emailSays(emailOn))}</span></span>
        <input type="hidden" name="on" value={emailOn ? '0' : '1'} /><button className={`btn sm${emailOn ? ' ghost' : ''}`}>{tr(emailOn ? 'Turn off' : 'Turn on')}</button>
      </ActionForm>
      <p className="sm" style={{ marginTop: 8 }}><Link className="tap-link" href="/account/contact">{tr('Who can contact me')} · {tr('Quiet hours')} · {tr('Blocked people')} →</Link></p>
      {(taken ?? 0) > 0 && <p className="sm" style={{ marginTop: 4 }}><Link className="tap-link" href="/account/removed">{tr('Removed posts and comments')} ({taken}) →</Link></p>}
      <p className="sm" style={{ marginTop: 4 }}><Link className="tap-link" href="/account/privacy">🔒 {tr('My data')} · {tr('Download a copy')} · {tr('Delete the account')} →</Link></p>
      <details className="rights sm" id="out-all" open={sp.out === 'failed'}>
        <summary>{tr('Sign out on every device')}</summary>
        <p className="mu" style={{ margin: '0 0 10px' }}>{tr('You will be signed out on all your phones and computers, on this one too. To sign in again you will need a new code from the email.')}</p>
        {sp.out === 'failed' && <p className="err" role="alert" style={{ margin: '0 0 10px' }}>{tr('We could not sign you out on the other devices. Check the connection and try again.')}</p>}
        <SignOut all label={tr('Yes, sign out everywhere')} className="btn ghost sm" />
      </details>
      {!asClient && <div className="card acct-end">{whoAmI('h2')}{myName}{modeSwitch}</div>}
    </div></section>
  );
}



/** One place of the client's hub: an icon, its name and what waits there. */
function HubLink({ href, icon, title, note, hot }: { href: string; icon: string; title: string; note: string; hot?: boolean }) {
  return <Link href={href} className={`card hub-i${hot ? ' hot' : ''}`}><span className="hub-ic" aria-hidden>{icon}</span><span style={{ minWidth: 0 }}><b>{title}</b><br /><span className={hot ? 'hub-n' : 'mu xs'}>{note}</span></span></Link>;
}

