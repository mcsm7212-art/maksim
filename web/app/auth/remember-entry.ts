import { cookies } from 'next/headers';
import { entryMode, type Entry } from '../login/entry';

// Called after verification or registration, never when a link is prefetched or a code is requested.
export async function rememberEntry(entry?: Entry) {
  if (entry) (await cookies()).set('nf_mode', entryMode(entry), { path: '/', maxAge: 31536000, sameSite: 'lax' });
}
