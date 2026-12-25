import { unstable_isUnrecognizedActionError, unstable_rethrow } from 'next/navigation';

/** No answer came: the action may have done its work, or not. */
export const LOST = 'The site did not answer, so this may not have been sent. Check your connection and press the button again: what you typed is still here.';
const NEWER = 'The site was updated while this page was open. Copy what you typed, reload the page and send it again.';

/**
 * A server action for useActionState that never throws a form away. Sent without a connection, an action fails, and the
 * whole page used to give way to "This page did not load" together with everything the person had typed. Now the failure
 * comes back as an ordinary error under the form, which stays as it is.
 * `gone` runs when the action answered with another page (the form did its work): the place to forget a draft.
 * On the server the action itself is returned, so a form sent before the page's script has loaded still works.
 */
export function careful<S>(action: (p: S, f: FormData) => Promise<S>, gone?: () => void): (p: S, f: FormData) => Promise<S> {
  if (typeof window === 'undefined') return action;
  return async (p, f) => {
    try { return await action(p, f); } catch (e) {
      // A move to another page also comes as an error: that one goes on its way. The new page opens from its top, as after a
      // link: Next.js would leave it scrolled down as far as the form was.
      try { unstable_rethrow(e); } catch (go) {
        const to = String((go as { digest?: string } | null)?.digest ?? '').split(';')[2];
        if (to && new URL(to, location.href).pathname !== location.pathname) scrollTo(0, 0);
        gone?.(); throw go;
      }
      return { error: unstable_isUnrecognizedActionError(e) ? NEWER : LOST } as S;
    }
  };
}
