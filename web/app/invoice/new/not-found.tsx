import { NotMine } from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Page not found');

/** A new bill for a job that is not this account's (any more): who left a company, or a link meant for another address. */
export default function JobNotMine() {
  return <NotMine to={{ client: ['/account/bills', 'My bills'], pro: ['/account/invoices', 'My invoices'], company: ['/business/invoices', 'Company invoices'] }} />;
}
