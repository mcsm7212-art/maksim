import Link from 'next/link';
import { redirect } from 'next/navigation';
import ActionForm from '@/components/ActionForm';
import MoneyToggle from '@/components/MoneyToggle';
import SectionIcon, { type SectionName } from '@/components/SectionIcon';
import SignOut from '@/components/SignOut';
import SubmitButton from '@/components/SubmitButton';
import ThemeToggle from '@/components/ThemeToggle';
import UiFeel from '@/components/UiFeel';
import { getMe } from '@/lib/auth';
import { getT, titled } from '@/lib/i18n';
import { LANGS, LANG_NAME } from '@/lib/i18n-base';
import { available, navKind, roleName, switchLabel, workKind } from '@/lib/mode';
import { moneyHidden } from '@/lib/money-view';
import { counted, read } from '@/lib/read';
import { supabaseServer } from '@/lib/supabase/server';
import { getThemeChoice } from '@/lib/theme';
import { saveMyName } from '../actions';
import './settings.css';

export const generateMetadata = titled('Settings', { robots: { index: false } });

function Row({ icon, title, note, href }: { icon: SectionName; title: string; note?: string; href: string }) {
  return <Link className="pref-row" href={href}>
    <SectionIcon name={icon} /><span>{title}{note && <small>{note}</small>}</span>
    <SectionIcon name="next" size={16} />
  </Link>;
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ out?: string }> }) {
  const me = await getMe();
  if (!me) redirect('/login?next=/account/settings');
  const [tr, kind, theme, sp] = await Promise.all([getT(), navKind(me), getThemeChoice(), searchParams]);
  const hiring = kind === 'client', pro = kind === 'pro' ? me.pro : null;
  const sb = await supabaseServer();
  const [prof, taken, hidden] = await Promise.all([
    hiring && !me.pro ? sb.from('profiles').select('phone').eq('id', me.id).single().then(read) : null,
    sb.from('removed_things').select('id', { count: 'exact', head: true }).eq('author_id', me.id).then(counted),
    hiring ? false : moneyHidden(),
  ]);
  const [firstWord, nextWord] = me.name.trim().split(/\s+/);
  const myName = hiring && (
    <details className="pref-detail" id="my-name" open={!me.name.trim() || undefined}>
      <summary><SectionIcon name="me" />{tr(me.pro ? 'Your name when you hire' : 'Your name and phone')}</summary>
      <ActionForm action={saveMyName} className="list" keep okText>
        <label className="f">{tr('Your name')}<input className="inp" name="my_name" required minLength={2} maxLength={60} autoComplete="name" defaultValue={me.name} placeholder={tr('First and last name')} /></label>
        {!me.pro && <label className="f">{tr('Your phone (optional)')}<input className="inp" name="phone" type="tel" inputMode="tel" maxLength={30} autoComplete="tel" placeholder="(650) 555-0123" defaultValue={prof?.phone ?? ''} /></label>}
        <span className="mu xs">{me.pro ? tr('The pro you hire sees the name of your page until the visit is confirmed, and this name after that.')
          : firstWord ? tr('A pro sees only “{name}” until a visit is confirmed. After that, your full name and phone.', { name: nextWord ? `${firstWord} ${nextWord[0]}.` : firstWord })
          : tr('A pro sees only your first name with one letter of the last name until a visit is confirmed. After that, your full name and phone.')} {firstWord && tr('Reviews, questions and comments you have already posted keep the name they were signed with.')}</span>
        <SubmitButton className="btn sm" style={{ alignSelf: 'flex-start' }}>{tr('Save')}</SubmitButton>
      </ActionForm>
    </details>);
  return (
    <section className="sec pad"><div className="in preferences">
      <Link href={kind === 'company' ? '/business' : '/account'} className="pref-back">
        <SectionIcon name="back" size={16} />{tr(kind === 'company' ? 'Business' : pro ? 'Today' : 'My account')}
      </Link>
      <h1 className="pt">{tr('Settings')}</h1>
      <div className="pref-columns">
        <div>
          <section>
            <h2>{{ ru: 'Связь и уведомления', en: 'Contact and notifications', es: 'Contacto y avisos' }[tr.lang ?? 'en']}</h2>
            <div className="card pref-group">
              <Row icon="chat" href="/account/contact" title={tr('Who can contact me')}
                note={pro ? tr('Phone and calls') : undefined} />
              {pro && <Row icon="team" href="/account/contact#messages" title={tr('Messages from other pros')} />}
              <Row icon="mail" href="/account/contact#email" title={tr('Email notifications')} note={tr('Quiet hours')} />
              <Row icon="bell" href="/account/contact#notes" title={tr('Notifications on the site')} />
              <Row icon="block" href="/account/contact#blocked" title={tr('Blocked people')} />
            </div>
          </section>
          {!hiring && <section>
            <h2>{tr('Work & chat settings')}</h2>
            <div className="card pref-group">
              {kind === 'company' && <Row icon="co" href="/business/profile" title={tr('Company page')} />}
              {pro && <>
                <Row icon="me" href="/account/profile" title={tr('Profile')} note={tr('Services and your prices')} />
                <Row icon="tools" href="/account/work#terms" title={tr('My terms for clients')} />
                <Row icon="chat" href="/account/work#replies" title={tr('Ready replies for the chat')} />
                <Row icon="orders" href="/account/work#jobs" title={tr('New jobs')} />
                <Row icon="cal" href="/account/work#hours" title={tr('My schedule')} note={tr('Working hours')} />
                {pro.status !== 'suspended' && !me.companies.some((c) => c.role === 'technician') &&
                  <Row icon="bolt" href="/account/work#urgent" title={tr('Urgent calls')} />}
                <Row icon="switch" href="/account/calendar#sync" title={tr('Calendar sync')} />
                {pro.status !== 'suspended' && <Row icon="invoice" href="/account/card" title={tr('My business card')} />}
              </>}
              <div className="pref-control"><MoneyToggle hidden={hidden} tr={tr} /></div>
            </div>
          </section>}
        </div>
        <div>
          {workKind(me) && <section id="mode">
            <h2>{tr('My account')}</h2>
            <div className="card pref-group">
              {(['client', 'pro', 'company'] as const).filter(k => available(me, k)).map(k => k === kind
                ? <div className="pref-row" key={k} aria-current="true">
                    <SectionIcon name={k === 'client' ? 'me' : k === 'pro' ? 'tools' : 'co'} />
                    <span>{tr(roleName[k])}</span><b aria-hidden>✓</b>
                  </div>
                : <form key={k} action="/mode" method="post">
                    <button className="pref-row" name="to" value={k === 'client' ? 'hire' : k}>
                      <SectionIcon name="switch" /><span>{tr(switchLabel[k])}</span><SectionIcon name="next" size={16} />
                    </button>
                  </form>)}
            </div>
          </section>}
          <section>
            <h2>{tr('Interface settings')}</h2>
            <div className="card pref-group">
              <div className="pref-choice">
                <b><SectionIcon name="globe" />{tr('Language')}</b>
                <nav aria-label={tr('Language')}>{LANGS.map(({ code }) => (
                  <a key={code} href={`/lang?to=${code}&back=%2Faccount%2Fsettings`} rel="nofollow" lang={code}
                    aria-current={tr.lang === code ? 'true' : undefined}>{LANG_NAME[code]}</a>
                ))}</nav>
              </div>
              <div className="pref-choice">
                <b><SectionIcon name="sun" />{tr('Appearance')}</b>
                <ThemeToggle initial={theme} inline />
              </div>
              <div className="pref-control"><UiFeel engine={false} /></div>
            </div>
          </section>
          <section>
            <h2>{tr('Personal data')}</h2>
            <div className="card pref-group">
              {myName}
              <Row icon="lock" href="/account/privacy" title={tr('My data')} note={[tr('Download a copy'), tr('Delete the account')].join(' · ')} />
              {taken > 0 && <Row icon="feed" href="/account/removed" title={`${tr('Removed posts and comments')} (${taken})`} />}
              <details className="pref-detail" id="out-all" open={sp.out === 'failed'}>
                <summary><SectionIcon name="exit" />{tr('Sign out on every device')}</summary>
                <p className="mu" style={{ margin: '0 0 10px' }}>{tr('You will be signed out on all your phones and computers, on this one too. To sign in again you will need a new code from the email.')}</p>
                {sp.out === 'failed' && <p className="err" role="alert" style={{ margin: '0 0 10px' }}>{tr('We could not sign you out on the other devices. Check the connection and try again.')}</p>}
                <SignOut all label={tr('Yes, sign out everywhere')} className="btn ghost sm" />
              </details>
            </div>
          </section>
        </div>
      </div>
    </div></section>
  );
}
