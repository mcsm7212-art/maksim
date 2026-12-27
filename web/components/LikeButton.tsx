'use client';
import { toggleLike } from '@/app/social/actions';
import { useT } from './I18n';
import { Mark } from './Press';

export default function LikeButton({ postId, liked, count }: { postId: string; liked: boolean; count: number }) {
  const t = useT();
  return <Mark action={toggleLike} now={liked ? '1' : ''} one="1" count={count} at={`#post-${postId}`}>{(on, n) => (<>
    <input type="hidden" name="post" value={postId} />
    <button name="to" value={on ? '' : '1'} className={`btn sm ${on ? '' : 'ghost'}`} aria-pressed={Boolean(on)} aria-label={t('Like')} data-again="like">👍 {n > 0 ? n : t('Like')}</button>
  </>)}</Mark>;
}
