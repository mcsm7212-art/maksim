import Link from 'next/link';
import { notFound } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import AskText from '@/components/AskText';
import DangerWatch from '@/components/DangerWatch';
import Figure from '@/components/Figure';
import LicenseTag from '@/components/LicenseTag';
import { getPro } from '@/lib/data';
import { callName } from '@/lib/display-name';
import { getLang, getT } from '@/lib/i18n';
import { makeT } from '@/lib/i18n-core';
import { requestCallback, sendFirstMessage } from './actions';
import GuestGate from '@/components/GuestGate';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ pro?: string; msg?: string }> }) {
  const sp = await searchParams; const tr = makeT(await getLang());
  const pro = sp.pro ? await getPro(sp.pro) : null;
  const title = !pro ? tr('Contact a pro') : sp.msg ? tr('Write to {name}', { name: pro.name }) : tr('Ask {name} to call you back', { name: pro.name });
  return { title, robots: { index: false } };
}

/** Request a call back (or, with ?msg=1, write a first message). On demo profiles the form is shown but sending is off. */
export default async function Callback({ searchParams }: { searchParams: Promise<{ pro?: string; msg?: string }> }) {
  const sp = await searchParams; const tr = await getT();
  const pro = sp.pro ? await getPro(sp.pro) : null; if (!pro) notFound();
  const first = callName(pro.name); const msg = Boolean(sp.msg); // "Tom", but a business name whole ("Bay Test Plumbing", never "Bay")
  // Under the client's words: "it needs a contractor license, so {name} can't take it" (components/LicenseNote), read from
  // what the pro's page shows anyway. A pro with a license may take any job: nothing to say.
  const notePro = pro.license && pro.trade !== 'handyman' ? null : { name: first, trade: pro.trade, license: pro.license, minJob: pro.minJob, prices: Object.fromEntries(pro.services.flatMap((x) => (x.price != null ? [[x.id, x.price]] : []))) };
  const meNow = isLive() ? await getMe() : null; const guest = isLive() && !meNow;
  const askName = Boolean(meNow && !meNow.pro && !meNow.name.trim()); // sign-in asks no name: ask it with the first request
  return (
    <section className="sec pad" style={{ ['--acc' as string]: pro.accent }}><div className="in" style={{ maxWidth: 620 }}>
      <div className="eyebrow">{msg ? tr('Message') : tr('Request a call back')}</div>
      <h1 className="pt">{msg ? tr('Write to {name}', { name: first }) : tr('Ask {name} to call you back', { name: first })}</h1>
      <div className="card pc" style={{ marginBottom: 14 }}>
        <span className="fig"><Figure name={pro.name} accent={pro.accent} photo={pro.photoUrl} /></span>
        <span><b>{pro.name}</b><br /><span className="mu sm">{pro.company?.name ?? pro.businessName ?? tr('Independent pro')}{pro.callHours ? ` · ${tr('Calls')}: ${pro.callHours}` : ''}</span>
          {!pro.isDemo && <><br /><LicenseTag license={pro.license} state={pro.licenseState} tr={tr} company={pro.licenseFrom === 'company'} /></>}</span>
        <Link href={`/${pro.slug}`} className="btn ghost sm side" style={{ justifySelf: 'start' }}>{tr('Profile')}</Link>
      </div>
      {!pro.accepting && !pro.isDemo && <div className="note" style={{ marginBottom: 14 }}>⏸ {tr('{name} is not taking new jobs right now and may not answer soon. You can still write.', { name: first })}</div>}
      {pro.isDemo && <div className="note" style={{ marginBottom: 14 }}>🧪 {tr('This is an example profile: the form shows how it works, but sending is turned off. With a real pro, your request goes to them.')}</div>}
      <ActionForm action={msg ? sendFirstMessage : requestCallback} className="card formcard">
        <input type="hidden" name="pro" value={pro.slug} />
        {askName && <label className="f">{tr('Your name for the pro')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" placeholder={tr('First and last name')} /></label>}
        {!msg && <>
          <label className="f">{tr('Your phone')}<input className="inp" name="phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder="(650) 555-0123" /></label>
          <div className="f">{tr('When is it convenient?')}
            <div className="chips">{[['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'This week'], ['weekend', 'Weekend']].map(([v, l]) => (
              <label key={v} className="chip"><input type="checkbox" name="when" value={v} defaultChecked={v === 'today'} /> {tr(l)}</label>))}</div>
          </div>
          <div className="f">{tr('What time?')}
            <div className="chips">{[['morning', 'Morning 8–12'], ['afternoon', 'Afternoon 12–5'], ['evening', 'Evening 5–8'], ['any', 'Any time']].map(([v, l]) => (
              <label key={v} className="chip"><input type="radio" name="part" value={v} defaultChecked={v === 'any'} /> {tr(l)}</label>))}</div>
          </div>
        </>}
        {/* The label stands beside the box, not around it: the note under the box has a link of its own. */}
        <div className="list" style={{ gap: 6 }}><label className="f" htmlFor="cb-problem">{msg ? tr('Your message') : tr('Short description of the problem (optional)')}</label>
          <AskText pro={notePro} id="cb-problem" className="inp" name="problem" maxLength={msg ? 1000 : 600} required={msg} placeholder={tr('E.g. Water heater leaks from the bottom, 40 gallons, about 10 years old.')} /></div>
        <DangerWatch names="problem" />
        <span className="mu xs">{msg ? tr('The chat opens with this message. You can add photos there.') : tr('Your number goes only to {name}, in your chat. It is not shown anywhere else.', { name: first })}</span>
        {guest && !pro.isDemo && <GuestGate cta={msg ? tr('Send') : tr('Ask {name} to call me', { name: first })} loginNext={`/callback?pro=${pro.slug}${msg ? '&msg=1' : ''}`} />}
        <button className="btn" disabled={pro.isDemo}>{msg ? tr('Send') : tr('Ask {name} to call me', { name: first })}</button>
      </ActionForm>
      <p className="mu xs" style={{ marginTop: 12 }}><Link href={`/book?pro=${pro.slug}&estimate=1`}>{tr('Ask for estimate')}</Link> · <Link href={`/book?pro=${pro.slug}`}>{tr('Request a time')}</Link></p>
    </div></section>
  );
}
