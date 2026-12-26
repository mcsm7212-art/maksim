import { NotMine } from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Page not found');

/** The visit of a link that is not this account's (a letter to another address), or that nobody has: not told apart. */
export default function OrderNotMine() {
  return <NotMine to={{ client: ['/orders', 'Orders'], pro: ['/orders', 'Requests'], company: ['/business', 'Jobs'] }} />;
}
