import Link from 'next/link';
import SignInLink from '@/components/SignInLink';
import { getMe } from '@/lib/auth';
import { getT, titled } from '@/lib/i18n';

export const generateMetadata = titled('This post is no longer here');

/** An old note or link: the post was deleted or removed, or it is for friends and the reader is not one (or not signed in).
 *  For a search engine it stays a 404. */
export default async function PostGone() {
  const [tr, me] = await Promise.all([getT(), getMe()]);
  return (
    <section className="sec pad soc"><div className="in" style={{ maxWidth: 680 }}>
      <div className="eyebrow"><Link className="tap" href="/feed">← {tr('Work & tips')}</Link></div>
      <h1 className="pt">{tr('This post is no longer here')}</h1>
      <p className="mu">{tr('It was deleted or removed, or only the pro’s friends can read it.')}{!me && <> <SignInLink>{tr('Sign in')}</SignInLink></>}</p>
      <p><Link className="btn" href="/feed">{tr('Work & tips')}</Link></p>
    </div></section>
  );
}
