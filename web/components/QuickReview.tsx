'use client';
import { useState } from 'react';
import { submitReview } from '@/app/orders/actions';
import { soonInSight } from '@/lib/in-sight';
import { sendKeeping } from '@/lib/keep-form';
import { useT } from './I18n';
import KeepForm, { forgetKept } from './KeepForm';
import FormError from './FormError';
import { useAnswer } from './useAnswer';
import { useReset } from './useReset';

export const SKILLS = [['punctuality', 'Punctuality'], ['workmanship', 'Workmanship'], ['cleanliness', 'Cleanliness'], ['communication', 'Communication'], ['pricing', 'Pricing transparency']] as const;
export const STAR_WORDS = ['1 star (poor)', '2 stars (fair)', '3 stars (okay)', '4 stars (good)', '5 stars (excellent)'] as const;

/**
 * Five stars as real radio buttons: nothing is chosen at the start (a preset 5 nudges people to keep it), the arrow keys
 * move between them, a screen reader reads "4 stars (good)", and each star is a 44px target.
 */
export function StarRadios({ name, label, initial = 0, small, onPick }: { name: string; label: string; initial?: number; small?: boolean; onPick?: (v: number) => void }) {
  const t = useT();
  const [v, setV] = useState(initial); const [hover, setHover] = useState(0); const box = useReset<HTMLDivElement>(() => { setV(initial); onPick?.(initial); });
  return (
    <div ref={box} className={`star-pick${small ? ' sm' : ''}`} role="radiogroup" aria-label={label} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n} className={(hover || v) >= n ? 'on' : ''} onMouseEnter={() => setHover(n)} title={t(STAR_WORDS[n - 1])}>
          <input type="radio" name={name} value={n} checked={v === n} onChange={() => { setV(n); onPick?.(n); }} aria-label={t(STAR_WORDS[n - 1])} />
          <span aria-hidden="true">{(hover || v) >= n ? '★' : '☆'}</span>
        </label>
      ))}
    </div>
  );
}

/** The skill ratings, all optional: "Not rated" unless the client picks a number (an old rating shows when updating). */
export function SkillSelects({ values }: { values?: Partial<Record<(typeof SKILLS)[number][0], number | null>> }) {
  const t = useT();
  return (
    <div className="qr-each">{SKILLS.map(([k, l]) => <label key={k}>{t(l)}
      <select className="inp" name={k} defaultValue={values?.[k] ? String(values[k]) : ''}>
        <option value="">{t('Not rated')}</option>{[5, 4, 3, 2, 1].map((v) => <option key={v} value={v}>{'★'.repeat(v)} {v}</option>)}
      </select></label>)}</div>
  );
}

/**
 * The client's review of a finished job they confirmed. One choice is needed (the overall stars); skills, the office,
 * words and "would you hire again" are optional. The database fills in the author's name, the pro and the day it goes public.
 */
export default function QuickReview({ id, name, office }: { id: string; name: string; office?: string }) {
  const t = useT();
  const [state, run, pending] = useAnswer(submitReview, undefined, () => { forgetKept(`review_${id}`); soonInSight('review'); }, `review_${id}`); // (the thanks stand on the review, where this form was)
  const [n, setN] = useState(0); const [miss, setMiss] = useState(false);
  return (
    <form action={run} className="card quick-review noprint" id="rate" aria-busy={pending}
      onSubmit={(e) => { if (!n) { e.preventDefault(); setMiss(true); return; } sendKeeping(e, run); }}>
      {/* (nothing is typed while it is on its way: those words would go with the ones that were sent) */}
      <fieldset className="bare" disabled={pending}>
      <input type="hidden" name="id" value={id} /><KeepForm id={`review_${id}`} />
      <b>★ {t('How was the job with {name}?', { name })}</b>
      <StarRadios name="overall" label={t('Overall rating')} onPick={(v) => { setN(v); setMiss(false); }} />
      {miss ? <span className="err xs" role="alert">{t('Choose a star rating: 1 to 5 stars.')}</span>
        : <span className="mu xs" aria-live="polite">{n ? t(STAR_WORDS[n - 1]) : t('Choose 1 to 5 stars. Everything else is optional.')}</span>}
      <details className="qr-more">
        <summary>{t('Rate each skill (optional)')}</summary>
        <SkillSelects />
      </details>
      {office && <div className="qr-office">
        <span className="sm">{t('And the office of {name}: calls, arrival window, replacements? (optional)', { name: office })}</span>
        <StarRadios name="office" label={t('Office rating')} small />
      </div>}
      <label className="f">{t('What went well or wrong? (optional)')}<textarea className="inp" name="body" maxLength={2000} style={{ minHeight: 60 }} /></label>
      <fieldset className="qr-hire">
        <legend className="sm">{t('Would you hire {name} again? (optional, only NovaFides sees this)', { name })}</legend>
        <label><input type="radio" name="again" value="1" /> {t('Yes')}</label>
        <label><input type="radio" name="again" value="0" /> {t('No')}</label>
      </fieldset>
      </fieldset>
      <FormError error={state?.error} className="err sm" />
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={pending}>{t('Post review')}</button>
      <span className="mu xs">{t('Your review becomes public when {name} rates you too, or after 14 days. Honest reviews are never removed for being negative. It shows your first name and last initial.', { name })}</span>
    </form>
  );
}
