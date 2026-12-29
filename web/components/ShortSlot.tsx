import type { T } from '@/lib/i18n-base';
import { shortSlotWords, type VisitLength } from '@/lib/visit-length';

/** Only on the team's pages. A job on the board does not always reserve all those days. */
export default function ShortSlot({ job, tr, totalShown }: { totalShown?: boolean; job: VisitLength & { starts_at?: string | null; status: string }; tr: T }) {
  if (!job.starts_at || !['requested', 'confirmed', 'on_the_way', 'in_progress'].includes(job.status)) return null;
  const words = shortSlotWords(job, tr, totalShown);
  return words ? <span className="xs" style={{ display: 'block' }}>⚠ {words}</span> : null;
}
