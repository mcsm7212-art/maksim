import { cookies } from 'next/headers';

// A pro whose profile waits for its check says yes to a colleague's link (accept_pro_link answers 'waits'). The database keeps
// this yes for the day of the check and lets nobody read it, so the browser remembers the links: opened again, a link says
// "Saved" instead of asking a second time.
const NAME = 'nf_by';
const kept = async () => (await cookies()).get(NAME)?.value.split('.') ?? [];
// each yes with the start of the pro's id: somebody else who signs in on the same browser has not said it
const mark = (code: string, me: string) => `${code}-${me.slice(0, 8)}`;
export const saidYes = async (code: string, me: string) => (await kept()).includes(mark(code, me));
/** Only in a server action (a page cannot set a cookie). */
export async function keepYes(code: string, me: string) {
  if (!/^[a-z0-9]{10}$/i.test(code)) return;
  const m = mark(code, me);
  (await cookies()).set(NAME, [...(await kept()).filter((x) => x !== m), m].slice(-10).join('.'), { path: '/join/by', maxAge: 60 * 60 * 24 * 90, sameSite: 'lax', httpOnly: true });
}
