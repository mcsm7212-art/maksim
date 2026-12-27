'use client';
import { useEffect, useState } from 'react';
import { notEnglish, READS_ENGLISH } from '@/lib/clean-words';
import { toneCheck } from '@/lib/tone';
import { DEAL_WHY, reviewDeal } from '@/lib/text-rules';
import { reportReview, replyToReview } from './actions';
import { useRouter } from 'next/navigation';
import FormError from '@/components/FormError';
import { madeNow } from '@/components/InPlace';
import KeepForm, { forgetKept } from '@/components/KeepForm';
import { useLang, useT } from '@/components/I18n';
import { MOST } from '@/lib/more';
import { momentClock } from '@/lib/time';
import { sendKeeping } from '@/lib/keep-form';
import { useAnswer } from '@/components/useAnswer';
import { useReset } from '@/components/useReset';
import { unsent } from '@/lib/drafts';
import { keyOf } from '@/lib/kept-words';

export function ReplyForm({ review, words, waitUntil }: { review: string; /** the client's own: whoever wrote in Spanish may be answered so */ words?: string | null; waitUntil: string | null }) {
  // the unsaved reply stays in this browser (a reload or leaving the page does not lose it) until it is posted (the form is gone from the page by then)
  const key = keyOf(`review_${review}`), forget = () => { try { unsent.removeItem(key); } catch { /* storage off */ } };
  const [state, action, pending] = useAnswer(replyToReview, undefined, () => { forget(); madeNow(`reply-${review}`); }, `review_${review}`); const tt = useT(); const lang = useLang();
  const [text, setText] = useState('');
  useEffect(() => { try { const d = unsent.getItem(key); if (d) setText(d); } catch { /* storage off */ } }, [key]);
  const change = (v: string) => { setText(v); try { if (v.trim()) unsent.setItem(key, v); else unsent.removeItem(key); } catch { /* storage off */ } };
  // Nothing offered for changing the review, no pressure (same check as the database, 0078); then the tone.
  const deal = reviewDeal(text);
  const hint = deal ? DEAL_WHY[deal] : text.length > 15 ? toneCheck(text) : null;
  if (state?.ok) return <div className="okmsg" role="status">{tt(state.ok)}</div>;
  if (waitUntil && new Date(waitUntil) > new Date()) return <div className="note">{tt('Low rating. You can reply after {time}. A calm reply an hour later reads much better to future clients.', { time: momentClock(waitUntil, lang) })}</div>;
  return (
    <form action={action} onSubmit={(e) => sendKeeping(e, action)} className="list" style={{ gap: 8 }}>
      <input type="hidden" name="review" value={review} />
      <textarea className="inp" name="body" maxLength={600} value={text} disabled={pending} onChange={(e) => change(e.target.value)} aria-label={tt('Your reply')} placeholder={tt('Thank the client, explain briefly what happened, say what you will do. One reply only.')} />
      <span className="mu xs">{text.length}/600 {hint && <span className="err"> · {tt(hint)}</span>}</span>
      {notEnglish(text) && !notEnglish(words) && <span className="note sm" role="status">{tt(READS_ENGLISH)} {tt('A reply cannot be changed later.')}</span>}
      <FormError error={state?.error} className="err" />
      <button className="btn sm" disabled={pending || Boolean(hint)} style={{ alignSelf: 'flex-start' }}>{tt('Post reply')}</button>
    </form>
  );
}

export function ReportForm({ review }: { review: string }) {
  const draft = `rv_report_${review}`; const [state, action, pending] = useAnswer(reportReview, undefined, () => { forgetKept(draft); madeNow(`report-${review}`); }, draft); const tt = useT();
  const [open, setOpen] = useState(false); const [why, setWhy] = useState(''); const box = useReset<HTMLSelectElement>(() => setWhy(''));
  useEffect(() => { if (open) box.current?.focus(); }, [open, box]); // (its button is gone, and the focus with it)
  if (state?.ok) return <div className="okmsg" role="status">{tt(state.ok)}</div>;
  if (!open) return <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>{tt('Report review')}</button>;
  return (
    <form action={action} onSubmit={(e) => sendKeeping(e, action)} className="list" style={{ gap: 8 }}>
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>
      <input type="hidden" name="review" value={review} />
      <select ref={box} className="inp" name="reason" value={why} onChange={(e) => setWhy(e.target.value)} required aria-label={tt('Why does it break the rules?')}>
        <option value="" disabled>{tt('Why does it break the rules?')}</option>
        <option value="not_a_customer">{tt('Not my customer / job did not happen')}</option>
        <option value="extortion">{tt('Threat or demand for free work or money')}</option>
        <option value="abuse">{tt('Insults, hate or obscene words')}</option>
        <option value="personal_data">{tt('Personal data (my phone, home address)')}</option>
        <option value="competitor">{tt('Written by a competitor')}</option>
        <option value="other">{tt('Other')}</option>
      </select>
      <textarea className="inp" name="details" maxLength={1000} required={why === 'other'} minLength={why === 'other' ? 5 : undefined} aria-label={tt('Explain for the moderator (not public)')} placeholder={tt('Explain for the moderator (not public)')} />
      </fieldset>
      <KeepForm id={draft} />
      <FormError error={state?.error} className="err" />
      <span className="mu xs">{tt('A review is not removed for being negative. Only rule-breaking reviews are hidden.')}</span>
      <button className="btn sm" disabled={pending} style={{ alignSelf: 'flex-start' }}>{tt('Send to moderator')}</button>
    </form>
  );
}

/** A link to one review (from Today: /account/reviews#r-…) that stands further down than the list reaches: the whole list opens. */
export function ToReview() {
  const router = useRouter();
  useEffect(() => { const at = location.hash; if (/^#r-[0-9a-f-]{36}$/.test(at) && !document.getElementById(at.slice(1)) && !new URLSearchParams(location.search).has('n')) router.replace(`/account/reviews?n=${MOST}${at}`); }, [router]);
  return null;
}
