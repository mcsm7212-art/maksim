import NotHere from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Company not found');

/** A company without a public page: it was stopped or closed, or the address has a mistake. A client who has a visit or a bill
 *  with it finds them in the account. */
export default function CompanyNotFound() {
  return <NotHere h="This company has no page here now." why="The page was closed, or the address has a mistake. Your visits, bills and chats with a company stay in your account."
    links={[['/companies', 'Companies'], ['/search', 'Find a pro'], ['/orders', 'Orders']]} />;
}
