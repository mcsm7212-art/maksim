import { getT } from '@/lib/i18n';
import { safePath } from '@/lib/safe-path';
import { confirmSignIn } from './actions';

export const metadata = { title: 'Sign in', robots: { index: false } };

/** Opened from the link in the sign-in email. Nothing happens until the person taps the button (see the callback). */
export default async function Confirm({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string; next?: string }> }) {
  const sp = await searchParams; const tr = await getT();
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 480 }}>
      <h2>{tr('Sign in to NovaFides')}</h2>
      <form action={confirmSignIn} className="card formcard">
        <input type="hidden" name="token_hash" value={sp.token_hash ?? ''} />
        <input type="hidden" name="type" value={sp.type ?? ''} />
        <input type="hidden" name="next" value={safePath(sp.next)} />
        <button className="btn">{tr('Sign in')}</button>
        <span className="mu xs">{tr('By continuing you confirm you are 18 or older and agree to the Terms of Use and the Privacy Policy.')}</span>
      </form>
    </div></section>
  );
}
