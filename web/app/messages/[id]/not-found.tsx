import { NotMine } from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Page not found');

/** The chat of a link that is not this account's (a letter to another address), or that nobody has: not told apart. */
export default function ChatNotMine() {
  return <NotMine to={{ client: ['/messages', 'Messages'], pro: ['/messages', 'Messages'], company: ['/messages', 'Messages'] }} />;
}
