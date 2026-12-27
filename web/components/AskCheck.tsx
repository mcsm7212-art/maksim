import Link from 'next/link';
import ActionForm from './ActionForm';
import { askCheck } from '@/app/join/check-actions';
import type { Lang, T } from '@/lib/i18n-base';
import { refusalOf, whySay } from '@/lib/refusal';
import { agoWords, dateLabel, sentAt } from '@/lib/time';

/**
 * The card of a page that was not approved or was stopped: the reason in the administrator's words, what to do about it and the
 * way back ("Ask for another check", once a day). Draws nothing when the page has no open refusal.
 * `mayAsk`: false for a manager (only the owner of the company asks). `here`: the card stands on the page where the profile is
 * edited (no link to it). `noNumber`: a handyman or a technician of a company, who sends no license number of their own.
 */
export default async function AskCheck({ kind, id, tr, lang, mayAsk = true, number, here, noNumber }: { kind: 'pro' | 'company'; id: string; tr: T; lang: Lang; mayAsk?: boolean; /** the license number on file: shown in the field for a new one */ number?: string | null; here?: boolean; noNumber?: boolean }) {
  const r = await refusalOf(kind, id);
  if (!r) return null;
  const co = kind === 'company';
  // Asked already: a company waits for the answer (its page is among the ones to check). Once a day, as the database allows, also when the
  // request of today was answered with another no: then the card says from when the next one goes.
  const next = r.asked_at ? new Date(r.asked_at).getTime() + 864e5 : 0, wait = Boolean(co && r.again_at) || next > Date.now();
  return (
    <section className="card formcard refusal" id="check" aria-labelledby="check-h">
      <h2 id="check-h" className="h4">{tr(co ? 'Clients do not see the company page now' : 'Clients do not see your page now')}</h2>
      <div><b>{tr('Why:')}</b> {whySay(r.reason, tr)} <span className="mu xs">· {dateLabel(r.at, lang)}</span></div>
      <p className="mu sm" style={{ margin: 0 }}>{tr(r.again_at ? (co ? 'New visits are closed until the company is approved.' : 'New visits are closed until your page is approved.')
        : co ? 'New visits are closed until the company is approved. Correct what is written above, then ask for another check.' : 'New visits are closed until your page is approved. Correct what is written above, then ask for another check.')}{' '}
        {mayAsk && !here && <Link href={co ? '/business/profile' : '/account/profile'}>{tr(co ? 'Edit company page' : 'Edit profile')}&nbsp;→</Link>}</p>
      {r.again_at && <p className="note sm" role="status" style={{ margin: 0 }}>{tr('Another check was asked for {t}: “{words}”. The answer comes to Notifications, and by email if your emails are on.', { t: agoWords(r.again_at, lang), words: (r.again_words ?? '').replace(/[.\s]+$/, '') })}</p>}
      {!mayAsk ? <p className="mu sm" style={{ margin: 0 }}>{tr('Only the owner of the company can ask for another check.')}</p>
        : wait ? !r.again_at && <p className="mu sm" style={{ margin: 0 }}>{tr('You can ask for another check once a day, next time from {time}.', { time: sentAt(new Date(next).toISOString(), lang) })}</p>
        : <ActionForm action={askCheck} draft={`check_${id}`} className="refusal-ask" okText>
          <input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
          <label className="f">{tr('What did you correct?')}<textarea className="inp" name="words" rows={2} maxLength={500} required /></label>
          {!noNumber && <label className="f">{tr('License number, only if it changed')}<input className="inp" name="number" inputMode="numeric" maxLength={12} placeholder={number ? `#${number}` : undefined} style={{ maxWidth: 220 }} /></label>}
          <button className="btn">{tr('Ask for another check')}</button>
        </ActionForm>}
      <span className="mu xs">{tr('If something is not clear, write to support@novafides.pro.')}</span>
    </section>
  );
}
