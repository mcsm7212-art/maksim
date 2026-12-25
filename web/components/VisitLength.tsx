import ActionForm from './ActionForm';
import { setVisitHours } from '@/app/orders/actions';
import { USUAL_LENGTH, lengthChoices, lengthWords } from '@/lib/visit-length';
import type { T } from '@/lib/i18n-core';
import type { Lang } from '@/lib/i18n-base';

/** How long the visit takes, for the pro and the office (0104): the calendar keeps the whole time, so nobody books the middle
 *  of a long job. Nobody said it yet: two hours. `quote`: the length in the accepted quote, when the calendar could not keep
 *  all of it (`next`: when the visit that stands in the way starts). `office`: the visit is a technician's, not the reader's. */
export default function VisitLength({ id, hours, tr, lang, ask, quote, next, office }: {
  id: string; hours: number | null; tr: T; lang: Lang; /** Unfolded: the request is not confirmed yet, so now is the time to say it. */ ask?: boolean; quote?: number | null; next?: string | null; office?: boolean }) {
  const kept = hours ?? USUAL_LENGTH; const short = quote != null && quote > kept;
  return (
    <div className="visit-len" id="length">
      {short && <p className="note" role="status" style={{ margin: '0 0 8px' }}>⚠ {next
        ? tr(office ? 'By the quote this job takes {a}, but the calendar keeps only {b}: the next visit of this technician starts at {time}. Move one of the two visits.'
          : 'By your quote this job takes {a}, but the calendar keeps only {b}: your next visit starts at {time}. Move one of the two visits.', { a: lengthWords(quote, lang), b: lengthWords(kept, lang), time: next })
        : tr(office ? 'By the quote this job takes {a}, but the calendar keeps only {b}. Set the time below.' : 'By your quote this job takes {a}, but the calendar keeps only {b}. Set the time below.', { a: lengthWords(quote, lang), b: lengthWords(kept, lang) })}</p>}
      <details open={ask || (short && !next)}>
        <summary className="sm">🕗 {tr('Kept in the calendar: {time}', { time: lengthWords(kept, lang) })} <span className="acc-t">{tr('change')}</span></summary>
        <ActionForm action={setVisitHours} keep okText className="chips" style={{ alignItems: 'center', marginTop: 8 }}>
          <input type="hidden" name="id" value={id} />{office && <input type="hidden" name="office" value="1" />}
          <label className="sm">{tr('How long will it take?')} <select className="inp" name="hrs" defaultValue={String(short && !next ? quote : kept)} style={{ width: 'auto', padding: '6px 8px' }}>
            {lengthChoices(short && !next ? quote : kept).map((h) => <option key={h} value={h}>{lengthWords(h, lang)}</option>)}</select></label>
          <button className="btn ghost sm">{tr('Save')}</button>
          <span className="mu xs" style={{ flexBasis: '100%' }}>{tr('Nobody can book this time. Count the road too.')}</span>
        </ActionForm>
      </details>
    </div>
  );
}
