import Link from 'next/link';
import SignInLink from './SignInLink';
import SignOut from './SignOut';
import { getMe } from '@/lib/auth';
import { getT } from '@/lib/i18n';
import { navKind, type NavKind } from '@/lib/mode';

/** The page of an address that leads nowhere (a 404 with its own words): what is missing, why it may be so, and where to go on. */
export default async function NotHere({ h, why, links }: { h: string; why: string; links: [string, string][] }) {
  const t = await getT();
  return (
    <section className="sec pad"><div className="in" style={{ textAlign: 'center', padding: '80px 0' }}>
      <div className="eyebrow">404</div>
      <h1 className="pt">{t(h)}</h1>
      <p className="mu">{t(why)}</p>
      <p className="mu">{links.map(([href, name], i) => <span key={href}>{i > 0 && ' · '}<Link href={href}>{t(name)}</Link></span>)}</p>
    </div></section>
  );
}

/** A visit, a chat, a bill or a job invite that is not this account's. Letters lead to such pages, and the reader may be signed in here
 *  with another address: the page says with which one, and how to change (the sign-in then leads back to this very link). The words are the same where there is no such page at all, so
 *  nobody learns from them that it exists. `to`: where this person's own ones stand (the names of the bottom bar). */
export async function NotMine({ to }: { to: Record<Exclude<NavKind, 'guest'>, [href: string, name: string]> }) {
  const [t, me] = await Promise.all([getT(), getMe()]); const kind = await navKind(me), [href, name] = kind === 'guest' ? ['/', 'Home'] : to[kind];
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 560, textAlign: 'center', padding: '80px 0' }}>
      <div className="eyebrow">404</div>
      <h1 className="pt" style={{ overflowWrap: 'anywhere' }}>{me?.email ? t('This page is not in your account ({email}).', { email: me.email }) : t('This page could not be found.')}</h1>
      {(kind === 'pro' || kind === 'company') && <p className="mu">{t('Did it open before? Then it is closed to you now: a visit can go to another technician, and the jobs and chats of a company close for who leaves its team.')}</p>}
      {me && <p className="mu">{t('If the link came in an email to another address, sign out and sign in with that one.')}</p>}
      <div className="chips" style={{ justifyContent: 'center' }}><Link className="btn" href={href}>{t(name)}</Link>{me ? <SignOut back label={t('Sign out')} className="btn ghost" /> : <SignInLink className="btn ghost">{t('Sign in')}</SignInLink>}</div>
    </div></section>
  );
}
