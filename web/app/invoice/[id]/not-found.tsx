import { NotMine } from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Page not found');

/** The bill of a link that is not this account's (a letter to another address), or that nobody has: not told apart. */
export default function BillNotMine() {
  return <NotMine to={{ client: ['/account/bills', 'My bills'], pro: ['/account/invoices', 'My invoices'], company: ['/business/invoices', 'Company invoices'] }} />;
}
