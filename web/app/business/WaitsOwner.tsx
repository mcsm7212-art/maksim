import Link from 'next/link';
import { cookies } from 'next/headers';
import { getT } from '@/lib/i18n';
import type { InviteStatus } from '@/lib/invites';
import { supabaseServer } from '@/lib/supabase/server';

/** The invite this person accepted on this device (set by /invite/[code]): the database tells a manager who waits for the owner
 *  only by the code of the invite. */
export const WAITS = 'nf_invite';

/** The company whose owner has not answered yet, or null. */
export async function waitedCompany(): Promise<string | null> {
  const code = (await cookies()).get(WAITS)?.value;
  if (!code) return null;
  const st = (await (await supabaseServer()).rpc('invite_status', { invite_code: code })).data as InviteStatus | null;
  return st?.state === 'waiting' ? st.company ?? '' : null;
}

/** A manager who accepted an invite opened the office before the owner answered. */
export default async function WaitsOwner({ company }: { company: string }) {
  const tr = await getT();
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 640 }}>
      <h1 className="pt">{tr('Waiting for the owner of {company}', { company })}</h1>
      <p className="mu">{tr('The owner has not approved you yet. When they do, you get a notification and the office opens here.')}</p>
      <p><Link className="btn ghost" href="/account">{tr('My account')}</Link></p>
    </div></section>
  );
}
