'use client';
import { usePathname } from 'next/navigation';
import { setSave } from '@/app/social/actions';
import { useT } from './I18n';
import { Mark } from './Press';

/** ♥ Save a pro to "My pros" (their posts then show in the feed). One name everywhere: "Save" / "Saved". A small button
 *  lets the user hide the pro instead. */
export default function SaveButton({ proId, initial, count, compact }: { proId: string; initial: 'saved' | 'hidden' | null; count: number; compact?: boolean }) {
  const t = useT(), path = usePathname(), id = `save-${proId}`;
  return <Mark action={setSave} now={initial ?? ''} one="saved" count={count} at={`#${id}`} className="chips">{(status, n) => (<>
    <input type="hidden" name="pro" value={proId} /><input type="hidden" name="path" value={path} /><input type="hidden" name="was" value={status} />
    {status === 'hidden' ? <><span className="mu sm" role="status">{t('Hidden from your search')}</span>
      <button id={id} name="to" value="" className="btn ghost sm">{t('Show again')}</button></> : <>
      <button id={id} name="to" value={status === 'saved' ? '' : 'saved'} data-again="save" className={`btn sm ${status === 'saved' ? '' : 'ghost'}`} aria-pressed={status === 'saved'}>
        {/* the heart is part of the text: "Saved" alone is the name of the list (Сохранённые), the button says Сохранено */}
        {t(status === 'saved' ? '♥ Saved' : '♡ Save')}{n > 0 && !compact ? ` · ${n}` : ''}
      </button>
      {!compact && status !== 'saved' && <button name="to" value="hidden" data-again="hide" className="btn ghost sm" title={t('Do not show this pro in my search')}>{t('Hide')}</button>}</>}
  </>)}</Mark>;
}
