import Link from 'next/link';
import type { T } from '@/lib/i18n-base';
import { THING_SAY, type Thing } from '@/lib/things';

/** The quiet "Report" in the date line of a record that somebody else wrote. For the owner of the site the same place says
 *  "Remove": both open one page with the record and its reasons. */
export default function ReportLink({ what, id, tr, admin }: { what: Thing; id: string | number; tr: T; admin?: boolean }) {
  return <Link className="rep-link tap" href={`/report/${what}/${id}`} prefetch={false} rel="nofollow" aria-label={tr(admin ? THING_SAY[what].remove : THING_SAY[what].link)}>{tr(admin ? 'Remove' : 'Report')}</Link>;
}
