import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { navKind } from '@/lib/mode';
import RolePrompt from '@/components/RolePrompt';
import { titled } from '@/lib/i18n';
import { isLive } from '@/lib/supabase/config';

export const generateMetadata = titled('Orders');
/** Notes and emails to a pro link to /pro: a technician's "You have a new job assigned." is about their jobs (Orders), "Your
 *  profile was not approved" about the reason and the way back (the card at the top of Today). */
export default async function ProHome() {
  const me = await getMe();
  if (!me && isLive()) redirect('/login?next=/pro');
  if (me?.pro && await navKind(me) !== 'pro') return <RolePrompt kind="pro" back="/pro" />;
  redirect(me?.pro?.status === 'suspended' ? '/account#check' : '/orders');
}
