// What to tell a guest whose emailed 6-digit code was not sent or did not work: the same words as the sign-in page.
import type { SupabaseClient, User } from '@supabase/supabase-js';
export const CODE_WAIT = 60; // seconds before a new code can be sent (the mail server allows one a minute)
export const CODE_LIFE = 60; // minutes a code works (as the email says)

type Tr = (s: string, v?: Record<string, string | number>) => string;
/** What the sign-in service said, or that nothing came back from it (supabase-js names a cut-off question and an answer of a gateway so). */
type Said = { message: string; name?: string; status?: number };
export const noAnswer = (e: Said) => e.name === 'AuthRetryableFetchError' || /failed to fetch|load failed|network|fetch/i.test(e.message);

/** A code could not be sent. */
export function sendError(e: Said, t: Tr): string {
  const m = e.message;
  return /security purposes|after \d+ seconds/i.test(m) ? t('A code was sent less than a minute ago. Wait a minute, then send a new one.')
    : /rate limit/i.test(m) ? t('Too many codes were sent to this email. Please wait an hour and try again, or use the last code you got.')
    : noAnswer(e) ? t('No connection. Check the internet and try again.')
    : /invalid|validate email/i.test(m) ? t('This does not look like an email address. Check it and try again.')
    : t('The code was not sent. Check the connection and try again.'); // never the mail server's own words
}

/** A code works once, and the link in the same letter uses it up. Pressed in another tab, it has signed this browser in already: the person of that very
 *  address goes on as after the right code. Asked only after a "no". Null: nobody is in, somebody else is, or no answer came. */
export async function linkUsed(sb: Pick<SupabaseClient, 'auth'>, email: string): Promise<User | null> {
  try { const { user } = (await sb.auth.getUser()).data; return user?.email && user.email.toLowerCase() === email.trim().toLowerCase() ? user : null; } catch { return null; }
}

/** A typed code did not work: expired, mistyped, an older code, too many tries or no connection. `cut`: this very code went out before and
 *  no answer came back: the site may have taken it then, and a code works once, so "check the 6 digits" would send the person in a circle. */
export function verifyError(e: Said, sentAt: number, sends: number, t: Tr, cut = false): string {
  const m = e.message;
  return noAnswer(e) ? t('No connection. Check the internet and try again.')
    : Date.now() - sentAt > CODE_LIFE * 60_000 ? t('This code has expired. Send a new code below.')
    : /too many|rate/i.test(m) ? t('Too many tries. Wait a few minutes, then try again or send a new code.')
    : cut ? t('The site may have taken this code on your first try, when the connection broke off. A code works only once: send a new one below.')
    : sends > 1 ? t('That code is not right. Use the code from the newest email.')
    : t('That code is not right. Check the 6 digits and try again.');
}
