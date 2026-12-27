import Link from 'next/link';
import type { T } from '@/lib/i18n-base';

/** In place of "you will get a notification": the person has switched this kind off, so nothing would come (lib/notes-off). */
export default function NotesOff({ tr }: { tr: T }) {
  return <span className="notes-off">🔕 {tr('You switched off these notifications, so we will not tell you.')} <Link href="/account/contact#notes">{tr('Switch them on')} →</Link></span>;
}
