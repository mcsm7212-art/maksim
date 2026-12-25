import Link from 'next/link';
import { getT } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase/server';

/** The company whose owner has not answered yet, or null. */
export async function waitedCompany(): Promise<string | null> {
  return ((await (await supabaseServer()).rpc('my_waiting_office')).data as string | null) || null;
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
