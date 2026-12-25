import { redirect } from 'next/navigation';
import { anyUrgentPro } from '@/lib/data';
import { titled } from '@/lib/i18n';

// "Urgent" on the home page and in a guest's bottom bar: the pros who take urgent calls right now, or, when nobody
// does, the pros with open hours today. One address, so every "urgent" link leads to the same honest place. A page
// (not a route handler): its redirect stays on the address the visitor came from, also inside the app's navigation.
export const generateMetadata = titled('Urgent help');
export const dynamic = 'force-dynamic';
export default async function Urgent() {
  redirect((await anyUrgentPro()) ? '/online?urgent=1' : '/search?today=1');
}
