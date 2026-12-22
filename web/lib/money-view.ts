import 'server-only';
import { cookies } from 'next/headers';

/** Whether the pro hid the amounts on their money pages (Today, invoices) with "Hide amounts": kept on this device only
 *  (cookie nf_hide_money), so a phone shown to a client or a neighbour shows no sums. */
export async function moneyHidden(): Promise<boolean> {
  return (await cookies()).get('nf_hide_money')?.value === '1';
}
