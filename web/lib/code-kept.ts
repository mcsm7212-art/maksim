// A sign-in code that is on its way. The person goes to the mail program for it, and the phone may load the page again meanwhile:
// the field for the code must still be there. Kept in this tab only, for as long as a code works; the code itself never is.
import { CODE_LIFE, CODE_WAIT } from './code-msg';
import { afterOut } from './drafts';

/** `place`: the form that asked for it ("login", or the address of a request form), `n`: how many went to this email, `off`: the box "I agree" was
 *  unticked after the code went out (keepTick), `cut`: the code whose answer never came (keepCut), `hid`: the email was not typed here ("Continue as
 *  a•••@…"), so the page does not show the whole of it. */
export type SentCode = { place: string; email: string; at: number; n: number; name?: string; off?: boolean; cut?: number; hid?: boolean };
const KEY = 'nf_code';

export const keepSent = (x: SentCode) => { try { sessionStorage.setItem(KEY, JSON.stringify(x)); } catch { /* storage off */ } };
/** After the sign-in, or when the person wants another email. */
export const dropSent = () => { try { sessionStorage.removeItem(KEY); } catch { /* storage off */ } };
export function keptSent(place: string): SentCode | null {
  afterOut(); // (a code of somebody who has signed out in another tab since is not this person's)
  try {
    const x = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as SentCode | null;
    return x && x.place === place && typeof x.email === 'string' && x.email.includes('@') && Date.now() - x.at < CODE_LIFE * 60_000 ? x : null;
  } catch { return null; }
}
/** The box "I agree" beside the field of the code, as it stands now. It was ticked when the code was asked for; a page that is loaded again while the
 *  person reads their mail shows it as they left it, and never ticks it for them. */
export function keepTick(place: string, on: boolean) { const x = keptSent(place); if (x && Boolean(x.off) === on) keepSent({ ...x, off: !on }); }
/** A code goes out now. Until its answer comes the site may have taken it, and a code works once: the page may be loaded again in that very moment, or the line may
 *  break off. It is known again then (`again`), by a check number of two digits, from which nobody can read the code. `undo`: the answer was a no. */
export function keepCut(place: string, code: string): { again: boolean; undo: () => void } {
  const x = keptSent(place), was = x?.cut, n = Number(code) % 97; if (x) keepSent({ ...x, cut: n });
  return { again: was === n, undo: () => { const y = keptSent(place); if (y?.cut === n) keepSent({ ...y, cut: was }); } };
}
/** The server did not send a new code because the last one went out a moment ago ("… only request this after 43 seconds"): when it
 *  did, else null. That code works, so its field is shown, as after a send. */
export function sentJustNow(message: string): number | null {
  const s = /after (\d+) seconds?/i.exec(message);
  return s ? Date.now() - Math.max(0, CODE_WAIT - Number(s[1])) * 1000 : /security purposes/i.test(message) ? Date.now() : null;
}
/** Too many codes were asked for: the last one may still work. */
export const tooManyCodes = (message: string) => /rate limit/i.test(message) && sentJustNow(message) === null;
