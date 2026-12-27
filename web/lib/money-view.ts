import 'server-only';
import { cookies } from 'next/headers';

/** Whether the pro hid the amounts with "Hide amounts" (Today, invoices, clients, and the lists of requests, notes and chats): kept on
 *  this device only (cookie nf_hide_money), so a phone shown to a client or a neighbour shows no sums there. */
export async function moneyHidden(): Promise<boolean> {
  return (await cookies()).get('nf_hide_money')?.value === '1';
}
