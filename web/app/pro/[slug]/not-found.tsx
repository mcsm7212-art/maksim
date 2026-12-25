import NotHere from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Pro not found');

/** A pro without a public page: they closed the account, the page was stopped, or the address has a mistake. */
export default function ProNotFound() {
  return <NotHere h="This pro has no page here now." why="The page was closed, or the address has a mistake. Your visits, bills and chats with a pro stay in your account."
    links={[['/search', 'Find a pro'], ['/orders', 'Orders']]} />;
}
