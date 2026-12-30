import { getT } from '@/lib/i18n';
import Link from 'next/link';
import Begun from '@/components/Begun';
import SectionIcon from '@/components/SectionIcon';
import { getMe } from '@/lib/auth';
import { joinMeta } from './meta';

export const generateMetadata = () => joinMeta('Join as a pro or company', '/join');
export default async function Join() {
  const [tr, me] = await Promise.all([getT(), getMe()]);
  const client = tr.lang === 'ru' ? 'Зарегистрироваться как клиент' : tr.lang === 'es' ? 'Registrarme como cliente' : 'Register as a client';
  return (
    <section className="sec pad"><div className="in">
      <div className="eyebrow">{tr("For pros & companies")}</div>
      <h1 className="pt">{tr("No lead fees. Free during the launch.")}</h1>
      {me && !me.pro && <Begun id="pro-new" href="/join/pro" say={tr('Your pro profile is not created yet. What you typed is kept in this browser.')} go={tr('Go on with the profile')} />}
      {me && !me.companies.length && <Begun id="company-new" href="/join/company" say={tr('Your company is not registered yet. What you typed is kept in this browser.')} go={tr('Go on with the registration')} />}
      <div className="grid3 joinroles" style={{ marginTop: 14 }}>
        <Link href="/join/pro" className="card trade"><span className="ic"><SectionIcon name="tools" size={24} /></span><h2>{tr("Independent pro")}</h2>
          <span className="mu sm">{tr("You work for yourself. Set your own prices, schedule and area. No CSLB license yet? You can take a job if its full price is under $1,000 (labor, materials and everything else), it needs no permit, it is not part of a bigger job, and you hire no workers.")}</span>
          <span className="btn sm" style={{ marginTop: 'auto', alignSelf: 'flex-start' }}>{tr("Create pro profile")}</span></Link>
        <Link href="/join/company" className="card trade"><span className="ic"><SectionIcon name="co" size={24} /></span><h2>{tr("Company")}</h2>
          <span className="mu sm">{tr("Your brand colors, your team. Clients chat with your office, book a technician or let you assign one.")}</span>
          <span className="btn sm" style={{ marginTop: 'auto', alignSelf: 'flex-start' }}>{tr("Register company")}</span></Link>
        <div className="card trade"><span className="ic"><SectionIcon name="team" size={24} /></span><h2>{tr("Technician at a company")}</h2>
          <span className="mu sm">{tr("Your office adds you. Ask the office for an invite link: you open it, check the prepared profile, add a photo and join the team.")}</span></div>
      </div>
      {!me && <p><Link className="btn ghost sm wrapbtn" href="/login?as=client"><SectionIcon name="me" />{client}</Link></p>}
      <p className="mu sm" style={{ margin: '10px 0 0' }}>{tr('No CSLB license? A one-person business joins as a pro and shows its business name.')} <Link href="/join/pro?biz=1">{tr('Join as a one-person business')}</Link></p>
      <p style={{ fontSize: 18, margin: '22px 0 8px' }}><b>{tr('Not a lead auction.')}</b> {tr('A client’s request is never sold to pros who then race to call first. The client picks pros by name, at most three, and you see how many got the request.')}</p>
      <p className="mu" style={{ maxWidth: '62ch' }}>{tr("Clients choose you by name. A request is never passed to anyone the client did not pick, and you never pay for it. Your reviews, job counts and skills stay with you.")}</p>
      <div className="note" style={{ margin: '14px 0 4px', maxWidth: '70ch' }}>
        <b>{tr("Free during the launch")}</b><br />
        {tr("Right now NovaFides charges nothing: no subscription, no lead fees, no card needed. A subscription will start only later, and only after we notify every pro by email and in the account at least 30 days in advance, with the exact start date and price. Pros who join during the launch will be offered better terms than later sign-ups; the details come in that same notice.")}
      </div>
      <h2 className="h3" style={{ marginTop: 26 }}>{tr('What you get from the first job')}</h2>
      <ul className="firstjob">
        <li>{tr('A review from a real NovaFides job, tied to that job: it can only come from the client you worked for.')}</li>
        <li>{tr('A job history and a pro passport on your page: both start with the first finished job.')}</li>
        <li>{tr('The client can save you and book you again in one tap.')}</li>
        <li>{tr('Your calendar, quotes and invoices in one place, free during the launch.')}</li>
      </ul>
      <h2 className="h3" style={{ marginTop: 30 }}>{tr('How sign-up works')}</h2>
      <div className="steps-reg">
        <div className="card"><b><SectionIcon name="me" /> {tr('Client')}</b><ol>
          <li>{tr.lang === 'ru' ? 'При входе выберите «Клиент» и укажите свою почту.' : tr.lang === 'es' ? 'Elija «Cliente» e ingrese su correo.' : 'Choose “Client” and enter your email.'}</li><li>{tr('Enter the 6-digit code from the email. Done: no password, no form.')}</li>
          <li>{tr('Pick a pro and book, ask for an estimate or a call back.')}</li></ol></div>
        <div className="card"><b><SectionIcon name="tools" /> {tr('Independent pro')}</b><ol>
          <li>{tr('“Create pro profile” → email and code.')}</li><li>{tr('Fill in the profile: real photo, trade, CSLB license if you have one, services and prices, days and hours.')}</li>
          <li>{tr('Clients see your page right away, marked “New · not checked yet”. We write to you and say how to show your ID. Jobs of $1,000 or more and permit jobs open after we check your license.')}</li></ol></div>
        <div className="card"><b><SectionIcon name="co" /> {tr('Company')}</b><ol>
          <li>{tr('“Register company” → email and code → company name, license, colors.')}</li>
          <li>{tr('When NovaFides has checked the company and its CSLB license, add technicians on the Team page: fill in a technician’s name and trade yourself, or just create an invite link.')}</li>
          <li>{tr('Send the link by text or email. The technician opens it, checks the prepared profile, adds a photo and joins your team.')}</li></ol></div>
      </div>
          </div></section>
  );
}
