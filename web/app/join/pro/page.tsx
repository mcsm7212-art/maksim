import { getT } from '@/lib/i18n';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { isLive } from '@/lib/supabase/config';
import { supabaseServer } from '@/lib/supabase/server';
import ProForm from './ProForm';

import { joinMeta } from '../meta';

export const generateMetadata = () => joinMeta('Create pro profile', '/join/pro');
export default async function JoinPro({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const tr = await getT();
  const { invite } = await searchParams;
  let companyName: string | undefined;
  let prefill: { name?: string; trade?: string; area?: string; years?: number } | undefined;
  if (isLive()) {
    const me = await getMe();
    if (!me) redirect(`/login?next=${encodeURIComponent(`/join/pro${invite ? `?invite=${invite}` : ''}`)}`);
    if (me.pro) redirect('/account');
    if (me.name && !me.name.includes('@')) prefill = { name: me.name }; // the name given when signing in
    if (invite) {
      const { data } = await (await supabaseServer()).rpc('invite_info', { invite_code: invite });
      companyName = data?.[0]?.company_name;
      const office = ((await (await supabaseServer()).rpc('invite_prefill', { invite_code: invite })).data ?? {}) as Record<string, unknown>;
      prefill = { ...prefill, ...Object.fromEntries(Object.entries(office).filter(([, v]) => v != null && v !== '')) };
    }
  }
  return (
    <section className="sec pad"><div className="in" style={{ maxWidth: 760 }}>
      <div className="eyebrow">{invite ? 'Technician' : 'Independent pro'}</div><h2>{tr("Create your pro profile")}</h2>
      <ProForm invite={invite} companyName={companyName} prefill={prefill} />
    </div></section>
  );
}
