'use client';
import { toggleHelpful } from '@/app/social/actions';
import { useT } from './I18n';
import { Mark } from './Press';

/** "Helpful" on a review: one vote per reader; the author and the reviewed pro cannot vote. */
export default function HelpfulButton({ reviewId, count, voted, back, disabled }: { reviewId: string; count: number; voted: boolean; back: string; disabled?: boolean }) {
  const t = useT();
  if (disabled) return count > 0 ? <span className="mu xs">👍 {t('{n} found this helpful', { n: count })}</span> : null;
  return <Mark action={toggleHelpful} now={voted ? '1' : ''} one="1" count={count} at={`#review-${reviewId}`}>{(on, n) => (<>
    <input type="hidden" name="review" value={reviewId} /><input type="hidden" name="back" value={back} />
    <button name="to" value={on ? '' : '1'} className={`btn sm ${on ? '' : 'ghost'} helpful`} aria-pressed={Boolean(on)} data-again="helpful">👍 {t('Helpful')}{n > 0 ? ` · ${n}` : ''}</button>
  </>)}</Mark>;
}
