import { NotMine } from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Page not found');

/** The job invite of a link that is not this account's (a letter to another address), or that nobody has: not told apart. */
export default function InviteNotMine() {
  return <NotMine to={{ client: ['/', 'Home'], pro: ['/friends?tab=friends', 'My pro friends'], company: ['/business', 'Jobs'] }} />;
}
