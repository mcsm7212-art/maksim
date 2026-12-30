import { otherRole } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import AskText from '@/components/AskText';
import BlockPerson from '@/components/BlockPerson';
import DangerWatch from '@/components/DangerWatch';
import Figure from '@/components/Figure';
import LicenseTag from '@/components/LicenseTag';
import { getPro } from '@/lib/data';
import { callName } from '@/lib/display-name';
import { getLang, getT } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { requestCallback, sendFirstMessage } from './actions';
import CallForm from './CallForm';
import GuestGate from '@/components/GuestGate';
import PageOf from '@/components/PageOf';
import { getMe } from '@/lib/auth';
import { takesVisits } from '@/lib/pro-price';
import { read } from '@/lib/read';
import { placeForLink } from '@/lib/loc';
import { serviceById } from '@/lib/catalog';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import { pacificParts } from '@/lib/time';

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ pro?: string; msg?: string; svc?: string; loc?: string }> }) {
  const sp = await searchParams; const tr = makeT(await getLang());
  const pro = sp.pro ? await getPro(sp.pro) : null;
  const title = !pro ? tr('Contact a pro') : sp.msg ? tr('Write to {name}', { name: pro.name }) : tr('Ask {name} to call you back', { name: pro.name });
  return { title, robots: { index: false } };
}

/** Request a call back (or, with ?msg=1, write a first message). On demo profiles the form is shown but sending is off. */
export default async function Callback({ searchParams }: { searchParams: Promise<{ pro?: string; msg?: string; svc?: string; loc?: string }> }) {
  const sp = await searchParams; const tr = await getT();
  // Opening the form without a recipient starts with choosing one.
  if (!sp.pro) {
    const svc = serviceById(sp.svc ?? ''), loc = placeForLink(sp.loc);
    const q = new URLSearchParams({ ...(svc ? { svc: svc.id } : {}), ...(loc ? { loc } : {}) });
    redirect(q.size ? `/search?${q}` : '/search');
  }
  const pro = sp.pro ? await getPro(sp.pro) : null; if (!pro) notFound();
  const first = callName(pro.name); const msg = Boolean(sp.msg); // "Tom", but a business name whole ("Bay Test Plumbing", never "Bay")
  // Under the client's words: "it needs a contractor license, so {name} can't take it" (components/LicenseNote), read from
  // what the pro's page shows anyway. A pro with a license may take any job: nothing to say.
  const notePro = pro.license && pro.trade !== 'handyman' ? null : { name: first, trade: pro.trade, license: pro.license, minJob: pro.minJob, prices: Object.fromEntries(pro.services.flatMap((x) => (x.price != null ? [[x.id, x.price]] : []))) };
  if (await otherRole('client')) return <RolePrompt kind="client" back="/callback" />;
  const meNow = isLive() ? await getMe() : null; const guest = isLive() && !meNow;
  const askName = Boolean(meNow && !meNow.pro && !meNow.name.trim()); // sign-in asks no name: ask it with the first request
  const city = placeForLink(sp.loc), svc = serviceById(sp.svc ?? '');
  const query = new URLSearchParams({ ...(svc ? { svc: svc.id } : {}), ...(city ? { loc: city } : {}) });
  const context = query.size ? `&${query}` : '';
  const here = `/callback?pro=${pro.slug}${context}${msg ? '&msg=1' : ''}`, late = pacificParts(new Date()).h >= 20; // (late in the evening "Today" is over, as on the booking form)
  // Nothing to fill in for one's own page, or for a pro I blocked (the database would refuse it at the very end).
  const mine = meNow?.id === pro.id;
  const iBlocked = meNow && !mine && !pro.isDemo ? Boolean(read(await (await supabaseServer()).from('user_blocks').select('blocked_id').eq('user_id', meNow.id).eq('blocked_id', pro.id).maybeSingle())) : false;
  return (
    <section className="sec pad" style={{ ['--acc' as string]: pro.accent }}><div className="in" style={{ maxWidth: 620 }}>
      <div className="eyebrow">{msg ? tr('Message') : tr('Request a call back')}</div>
      <h1 className="pt">{msg ? tr('Write to {name}', { name: first }) : tr('Ask {name} to call you back', { name: first })}</h1>
      <div className="card pc" style={{ marginBottom: 14 }}>
        <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
        <span><b>{pro.name}</b><br /><span className="mu sm">{pro.company?.name ?? (pro.inCompany ? tr('Technician at a company') : pro.businessName ?? tr('Independent pro'))}{pro.callHours ? ` · ${tr('Calls')}: ${pro.callHours}` : ''}</span>
          {!pro.isDemo && <><br /><LicenseTag license={pro.license} state={pro.licenseState} tr={tr} company={pro.licenseFrom === 'company'} /></>}</span>
        <Link href={`/${pro.slug}${query.size ? `?${query}` : ''}`} className="btn ghost sm side" style={{ justifySelf: 'start' }}>{tr('Profile')}</Link>
      </div>
      {!pro.accepting && !pro.isDemo && !mine && !iBlocked && <div className="note" style={{ marginBottom: 14 }}>⏸ {tr('{name} is not taking new jobs right now and may not answer soon. You can still write.', { name: first })}</div>}
      {pro.isDemo && <div className="note" style={{ marginBottom: 14 }}>🧪 {tr('This is an example profile: the form shows how it works, but sending is turned off. With a real pro, your request goes to them.')}</div>}
      {mine && <div className="note" role="note" style={{ marginBottom: 14 }}>{tr('This is your own page. Clients write to you from here, and you answer in Messages.')} <Link href="/messages">{tr('Messages')} →</Link></div>}
      {iBlocked && <BlockPerson id={pro.id} name={first} blocked back={here} tr={tr} />}
      {!mine && !iBlocked && <CallForm key={here} id={`${msg ? 'msg' : 'call'}_${pro.slug}`} action={msg ? sendFirstMessage : requestCallback}>
        <input type="hidden" name="pro" value={pro.slug} /><PageOf uid={meNow?.id} />
        {askName && <label className="f">{tr('Your name for the pro')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={tr('First and last name')} /></label>}
        {!msg && <>
          <label className="f">{tr('Your phone')}<input className="inp" name="phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={30} pattern="(\D*\d){10,}\D*" title={tr('Enter a phone number with area code.')} placeholder="(650) 555-0123" /></label>
          <div className="f">{tr('When is it convenient?')}
            <div className="chips">{[['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'This week'], ['weekend', 'Weekend']].filter(([v]) => v !== 'today' || !late).map(([v, l]) => (
              <label key={v} className="chip"><input type="checkbox" name="when" value={v} defaultChecked={v === (late ? 'tomorrow' : 'today')} /> {tr(l)}</label>))}</div>
          </div>
          <div className="f">{tr('What time?')}
            <div className="chips">{[['morning', 'Morning 8–12'], ['afternoon', 'Afternoon 12–5'], ['evening', 'Evening 5–8'], ['any', 'Any time']].map(([v, l]) => (
              <label key={v} className="chip"><input type="radio" name="part" value={v} defaultChecked={v === 'any'} /> {tr(l)}</label>))}</div>
          </div>
        </>}
        {/* The label stands beside the box, not around it: the note under the box has a link of its own. */}
        <div className="list" style={{ gap: 6 }}><label className="f" htmlFor="cb-problem">{msg ? tr('Your message') : tr('Short description of the problem (optional)')}</label>
          <AskText pro={notePro} id="cb-problem" className="inp" name="problem" required={msg} placeholder={tr('E.g. Water heater leaks from the bottom, 40 gallons, about 10 years old.')} /></div>
        <DangerWatch names="problem" />
        <span className="mu xs">{msg ? tr('The chat opens with this message. You can add photos there.') : tr('Your number goes only to {name}, in your chat. It is not shown anywhere else.', { name: first })}</span>
        {guest && !pro.isDemo && <GuestGate cta={msg ? tr('Send') : tr('Ask {name} to call me', { name: first })} loginNext={here} />}
        <button className="btn" disabled={pro.isDemo}>{msg ? tr('Send') : tr('Ask {name} to call me', { name: first })}</button>
      </CallForm>}
      {!mine && !iBlocked && <p className="mu xs" style={{ marginTop: 12 }}><Link href={`/book?pro=${pro.slug}${context}&estimate=1`}>{tr('Ask for estimate')}</Link>{(pro.isDemo || takesVisits(pro)) && <> · <Link href={`/book?pro=${pro.slug}${context}`}>{tr('Request a time')}</Link></>}</p>}
    </div></section>
  );
}
