import { cookies } from 'next/headers';

// A pro whose profile waits for its check says yes to a colleague's link (accept_pro_link answers 'waits'). The database keeps
// this yes for the day of the check and lets nobody read it, so the browser remembers the links: opened again, a link says
// "Saved" instead of asking a second time.
const NAME = 'nf_by';
const codes = async () => (await cookies()).get(NAME)?.value.split('.') ?? [];
export const saidYes = async (code: string) => (await codes()).includes(code);
/** Only in a server action (a page cannot set a cookie). */
export async function keepYes(code: string) {
  if (!/^[a-z0-9]{10}$/i.test(code)) return;
  (await cookies()).set(NAME, [...(await codes()).filter((c) => c !== code), code].slice(-10).join('.'), { path: '/join/by', maxAge: 60 * 60 * 24 * 90, sameSite: 'lax', httpOnly: true });
}
