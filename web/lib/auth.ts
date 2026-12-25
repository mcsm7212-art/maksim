import 'server-only';
import { cache } from 'react';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { read } from './read';
import { isLive } from './supabase/config';
import { supabaseServer } from './supabase/server';

export interface Me {
  id: string; email: string | null; role: 'client' | 'pro' | 'company' | 'admin'; name: string;
  pro: { id: string; slug: string; status: string; company_id: string | null } | null;
  companies: { id: string; slug: string; name: string; role: 'owner' | 'manager' | 'technician'; status: string; license_no: string | null }[];
}

export const getMe = cache(async (): Promise<Me | null> => {
  if (!isLive()) return null;
  const sb = await supabaseServer();
  const { data: { user }, error } = await sb.auth.getUser();
  // The sign-in service did not answer: that is not "signed out". And without the profile a pro would look like a new client:
  // the page of their own profile offered to create one. The page says that it did not load instead.
  if (error && (isAuthRetryableFetchError(error) || error.status === 429 || (error.status ?? 0) >= 500)) throw error;
  if (!user) return null;
  const [profile, pro, members] = (await Promise.all([
    sb.from('profiles').select('role, full_name').eq('id', user.id).maybeSingle(),
    sb.from('pros').select('id, slug, status, company_id').eq('id', user.id).maybeSingle(),
    sb.from('company_members').select('role, company:companies(id, slug, name, status, license_no)').eq('profile_id', user.id),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ])).map((r) => read<any>(r));
  return {
    id: user.id, email: user.email ?? null, role: (profile?.role ?? 'client') as Me['role'], name: profile?.full_name ?? '',
    pro: pro ?? null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    companies: (members ?? []).filter((m: any) => m.company).map((m: any) => ({ ...m.company, role: m.role })),
  };
});
