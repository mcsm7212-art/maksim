import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Orders');
/** Notes and emails to a pro link to /pro: a technician's "You have a new job assigned." is about their jobs (Orders), "Your
 *  profile was not approved" about the reason and the way back (the card at the top of Today). */
export default async function ProHome() { redirect((await getMe())?.pro?.status === 'suspended' ? '/account#check' : '/orders'); }
