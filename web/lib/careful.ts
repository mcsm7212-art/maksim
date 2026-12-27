import { unstable_isUnrecognizedActionError, unstable_rethrow } from 'next/navigation';
import { otherHere } from './drafts';
import { answered, pressing } from './kept-words';
import { LOST } from './lost';
import { OTHER_NOW } from './signed-out';

export { LOST, LOST_PRESS } from './lost';
/** The page is older than the site: its forms are not known any more. NEWER_PRESS: the same beside a button with nothing typed (components/FormError). */
export const NEWER = 'The site was updated while this page was open. Copy what you typed, reload the page and send it again.';
export const NEWER_PRESS = 'The site was updated while this page was open. Reload the page and press again.';

/**
 * A server action for useActionState that never throws a form away. Sent without a connection, an action fails, and the
 * whole page used to give way to "This page did not load" together with everything the person had typed. Now the failure
 * comes back as an ordinary error under the form, which stays as it is.
 * `gone` runs when the action answered with another page (the form did its work; `to`: its address, `f`: what was sent): the place
 * to forget a draft. Not when that page is the sign-in: it had run out, nothing was done with the form, and its words are for the way back.
 * `came` runs with every other answer, also the one said here. Nothing is sent for an account that is not here any more.
 * `draft`: the name under which the form keeps its words: a press that nobody answers is remembered beside them (lib/kept-words).
 * On the server the action itself is returned, so a form sent before the page's script has loaded still works.
 */
export function careful<S>(action: (p: S, f: FormData) => Promise<S>, gone?: (to: string, f: FormData) => void, came?: (r: S) => void, draft?: string): (p: S, f: FormData) => Promise<S> {
  if (typeof window === 'undefined') return action;
  const say = (error: string) => { const r = { error } as S; came?.(r); return r; };
  return async (p, f) => {
    if (otherHere()) return say(OTHER_NOW);
    const earlier = draft ? pressing(draft, f) : false, heard = (error?: string) => { if (draft) answered(draft, error, earlier); };
    try { const r = await action(p, f); heard((r as { error?: string } | undefined)?.error); came?.(r); return r; } catch (e) {
      // A move to another page also comes as an error: that one goes on its way. The new page opens from its top, as after a
      // link: Next.js would leave it scrolled down as far as the form was.
      try { unstable_rethrow(e); } catch (go) {
        const to = String((go as { digest?: string } | null)?.digest ?? '').split(';')[2] ?? '';
        const page = to ? new URL(to, location.href).pathname : '';
        if (page && page !== location.pathname) scrollTo(0, 0);
        heard(page === '/login' ? page : undefined); if (page !== '/login') gone?.(to, f);
        throw go;
      }
      const why = unstable_isUnrecognizedActionError(e) ? NEWER : LOST; heard(why); return say(why);
    }
  };
}
