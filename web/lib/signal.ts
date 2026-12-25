/** Is there a connection right now? (in the browser) Asked before a page draws itself again: a refresh that fails makes Next.js give up the
 *  whole page for "No connection", and whoever stands in a basement cannot read the address on it any more. */
export const hasSignal = () => fetch('/favicon.svg', { method: 'HEAD', cache: 'no-store' }).then(() => true, () => false);
