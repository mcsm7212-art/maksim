import Press from '@/components/Press';
import { getMe } from '@/lib/auth';
import { getT, titled } from '@/lib/i18n';
import { safePath } from '@/lib/safe-path';
import { isLive } from '@/lib/supabase/config';
import { confirmSignIn } from './actions';

export const generateMetadata = titled('Sign in', { robots: { index: false } });
const mask = (e: string) => { const [u, d] = e.split('@'); return d ? `${u.slice(0, 1)}•••@${d}` : e; };

/** Opened from the link in the sign-in email. Nothing happens until the person taps the button (see the callback). */
export default async function Confirm({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string; next?: string; as?: string }> }) {
  const sp = await searchParams; const tr = await getT();
  const me = isLive() ? await getMe() : null;
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 480 }}>
      <h1 className="pt">{tr('Sign in to NovaFides')}</h1>
      {/* A forwarded link signs in the account it was sent to: say so when someone is already signed in here. */}
      {me?.email && <div className="note" style={{ marginBottom: 12 }}>{tr('You are signed in as {email}. This link signs in the account it was sent to: tap the button only if the email with the link is yours.', { email: mask(me.email) })}</div>}
      <Press action={confirmSignIn} nav className="card formcard">
        <input type="hidden" name="token_hash" value={sp.token_hash ?? ''} />
        <input type="hidden" name="type" value={sp.type ?? ''} />
        <input type="hidden" name="next" value={safePath(typeof sp.next === 'string' ? sp.next : null)} />
        {sp.as === 'client' && <input type="hidden" name="as" value="client" />}
        <button className="btn">{tr('Sign in')}</button>
        <span className="mu xs">{tr('Use only a link from your own email.')} {tr('By continuing you confirm you are 18 or older and agree to the Terms of Use and the Privacy Policy.')}</span>
      </Press>
    </div></section>
  );
}
