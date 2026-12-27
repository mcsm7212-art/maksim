'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { acceptQuote, askNewQuote, declineQuote, withdrawQuote } from '@/app/orders/actions';
import { intoSight } from '@/lib/in-sight';
import { LINE_KINDS, type QuoteLine } from '@/lib/orders';
import { usd } from '@/lib/money';
import { QUOTE_CLOSED } from '@/lib/stopped';
import { agoWords, dayWords, momentDayWords, pacificToday } from '@/lib/time';
import { lengthWords } from '@/lib/visit-length';
import Disclaimer from './Disclaimer';
import LicenseTag from './LicenseTag';
import Press from './Press';
import { useLang, useT } from './I18n';

export type QuoteView = { id: string; conv: string; title: string; lines: QuoteLine[]; total: number; includes: string | null; notes: string | null;
  validUntil: string | null; /** How long the job takes (0104); a quote from before it has only words. */ hours?: number | null; duration?: string | null; license?: string | null; /** That license covers the job of this open quote no more. */ licenseGone?: boolean; permit?: boolean | null; service?: string | null; servicePermit?: boolean; version: number; status: string; bookingId: string | null; at: string;
  /** When it was accepted, declined, withdrawn, replaced or closed. */
  decidedAt?: string | null; declineReason?: string | null;
  /** Why it was closed (0109): the page of its pro was stopped, or of the company; the pro takes no jobs for the company of the quote any more, or takes
   *  them for one since; the client closed the account.
   *  null: with its job (finished, cancelled, given to somebody else), or before this was kept. */
  closedWhy?: 'stopped' | 'company' | 'left' | 'joined' | 'account' | null;
  /** A quote for a new job of a pro who works for a checked company: the job would be the company's, and its office gets the order. */
  firm?: string | null;
  /** Its job goes on with the same pro: a closed quote was not closed with the job (the page of the pro was stopped, or another technician had the job for a while). */
  jobStays?: boolean;
  /** Its title and lines that are the exact name of a catalog job, with the names in the other languages (quoteViews). */
  names?: Record<string, { ru: string; es: string }>;
  /** The version this one replaces: the card says what changed. */
  prev?: QuoteView | null;
  /** The newest quote of this chat that the client can no longer accept (expired, declined, withdrawn): it offers to ask again. */
  askable?: boolean;
  /** When the client asked for a new one, while the pro has not answered (the action sends the same words again after three days). */
  askedAt?: string | null;
  /** The job of this quote has a price agreed on: this one changes it. Without it, this one sets the first price, whatever its version. */
  jobAgreed?: boolean;
  /** A pro without a license: the sum of all the quotes this client has from them now, when it reaches $1,000. */
  together?: number | null };

const signed = (l: QuoteLine) => (l.kind === 'discount' ? -1 : 1) * Number(l.amount);
const key = (l: QuoteLine) => `${l.kind}|${String(l.label).trim().toLowerCase()}`;
/** What changed against the version this one replaces: lines added, removed, and lines whose price changed. Lines are
 *  matched by kind and name; two lines of the same name ("Labor" $100 and "Labor" $200) are matched first by price, and
 *  the rest in order, so an unchanged pair shows no change and a removed one shows as removed (Codex Part 6 review 31). */
function changes(a: QuoteView, b: QuoteView) {
  const left = new Map<string, QuoteLine[]>();
  for (const l of a.lines) left.set(key(l), [...(left.get(key(l)) ?? []), l]);
  const was = new Map<QuoteLine, QuoteLine | null>(); // each line of this version: its line in the one before, or none (added)
  for (const l of b.lines) { const xs = left.get(key(l)) ?? []; const i = xs.findIndex((o) => signed(o) === signed(l)); if (i >= 0) was.set(l, xs.splice(i, 1)[0]); }
  for (const l of b.lines) if (!was.has(l)) was.set(l, left.get(key(l))?.shift() ?? null);
  const kept = new Set(was.values());
  return {
    added: b.lines.filter((l) => !was.get(l)),
    removed: a.lines.filter((l) => !kept.has(l)),
    changed: b.lines.flatMap((l) => { const o = was.get(l); return o && signed(o) !== signed(l) ? [[o, l] as const] : []; }),
  };
}
const REASONS: [string, string][] = [['price', 'The price is too high'], ['timing', 'The timing does not work'], ['found', 'I found another pro'], ['other', 'Another reason']];
const DECLINED: Record<string, string> = { price: 'Declined on {d}: the price is too high.', timing: 'Declined on {d}: the timing does not work.', found: 'Declined on {d}: found another pro.' };

/** A quote inside the chat or the order: the total first, clear lines, what changed since the last version, and for the
 *  client Accept (checked once) and Decline (with an optional reason). */
export default function QuoteCard({ q, role, inOrder, mine = true, today, back }: { q: QuoteView; role: 'client' | 'pro'; inOrder?: boolean;
  /** The reader wrote this quote: only its author can withdraw it (an office reading a technician's quote cannot). */
  mine?: boolean;
  /** Today in the Bay Area (YYYY-MM-DD), from the page, so the server and the browser agree whether it has expired. */
  today?: string;
  /** The page the buttons come back to (the order page; the chat by default). */
  back?: string }) {
  const t = useT(); const lang = useLang();
  const [step, setStep] = useState<'' | 'accept' | 'decline'>(''), box = useRef<HTMLDivElement>(null);
  // the reasons push the buttons of this question under the writing box of the chat: they are brought into sight
  useEffect(() => { if (step === 'decline') intoSight(box.current?.querySelector('.qstep .chips:last-child')); }, [step]);
  const expired = q.status === 'sent' && Boolean(q.validUntil) && (q.validUntil as string) < (today ?? pacificToday());
  const open = q.status === 'sent' && !expired;
  // A quote sent for a job that already exists sets its agreed price (`first`) or changes the one agreed on; a quote for a
  // new job starts one.
  const change = Boolean(q.bookingId), first = change && !q.jobAgreed;
  const STATUS: Record<string, string> = { sent: expired ? 'Expired' : role === 'client' ? 'Waiting for your answer' : 'Waiting for the client',
    accepted: 'Accepted: price agreed', declined: 'Declined', replaced: 'Replaced by a newer version', withdrawn: 'Withdrawn', closed: 'No longer open' };
  // the pro's words as written; the exact name of a catalog job in the reader's language, as the order's own title
  const names = { ...q.prev?.names, ...q.names }, say = (w: string) => (lang !== 'en' && names[w]?.[lang]) || w, en = (w: string) => (say(w) === w ? 'en' : undefined);
  const dim = expired || ['replaced', 'withdrawn', 'closed'].includes(q.status);
  const base = <><input type="hidden" name="id" value={q.id} /><input type="hidden" name="conv" value={q.conv} />{back && <input type="hidden" name="back" value={back} />}</>;
  const d = q.prev && q.version > 1 ? changes(q.prev, q) : null;
  const total = usd(q.total);
  const decided = q.decidedAt ? momentDayWords(q.decidedAt, lang) : '';
  const ver = q.version > 1 ? ` (${t('version {n}', { n: q.version })})` : '';
  // Why it is not open any more. A quote for a new job from before the reason was kept was closed by one thing only: its pro's page was stopped.
  const why = q.closedWhy ?? (q.bookingId ? null : 'stopped'), reads = role === 'client' || !mine;
  const closed = why === 'stopped' ? (reads ? 'No longer open: NovaFides stopped this pro’s page on {d}.' : 'No longer open: NovaFides stopped your page on {d}. Once the page is approved again, send a new quote.')
    : why === 'company' ? (role === 'client' ? 'No longer open: NovaFides stopped this company’s page on {d}.' : 'No longer open: NovaFides stopped the page of your company on {d}.')
    : why === 'left' ? (reads ? 'No longer open since {d}: this pro takes no jobs for the company of this quote any more.' : 'No longer open since {d}: you take no jobs for the company it was from any more.')
    : why === 'joined' ? (reads ? 'No longer open since {d}: this pro takes jobs for a company now. Ask them for a new quote.' : 'No longer open since {d}: you take jobs for a company now. Send a new quote: it is from the company.')
    : why === 'account' ? 'No longer open since {d}: the client closed the account.'
    : q.jobStays ? 'No longer open since {d}.' : 'No longer open: the job was finished, cancelled or given to another technician.';
  // the way on from a pro whose page NovaFides stopped: the pros of the same job
  const another = <Link className="tap sm" href={q.service ? `/search?svc=${q.service}` : '/search'}>{t('Find another pro')} →</Link>;
  return (
    <div ref={box} className={`card quote ${q.status}${expired ? ' expired' : ''}${dim ? ' dim' : ''}`} style={{ alignSelf: 'stretch' }}>
      <div className="quote-head"><span>🧾 <b lang={en(q.title)}>{say(q.title)}</b>{q.version > 1 && <span className="mu xs"> · {t('version {n}', { n: q.version })}</span>}</span>
        <span className={`badge ${q.status === 'accepted' ? 'ok' : open ? 'cu' : 'n'}`}>{t(STATUS[q.status] ?? q.status)}</span></div>
      <div className="qtotal"><span className="mu sm">{t('Total')}</span> <b className="num">{total}</b></div>
      {(open || q.status === 'accepted') && <div className="mu xs">{t('Before sales tax on materials, if any')}</div>}
      {open && q.licenseGone
        ? <div className="sm qwarn">{t(role === 'client' ? 'The license this quote names (CSLB #{no}) has ended or changed. Ask the pro before you accept.' : 'The license this quote names (CSLB #{no}) has ended or changed, and the client reads that here too: send a new quote.', { no: q.license ?? '' })}</div>
        : <LicenseTag license={q.license} tr={t} className="lic-tag xs" />}
      {open && q.firm && <div className="sm">🏢 {t('This quote is from {company}: their office gets the order.', { company: q.firm })}</div>}
      {d && q.prev && (d.added.length + d.removed.length + d.changed.length > 0 || q.prev.total !== q.total) && <div className="qdiff sm">
        <div><b>{t('Changes since version {n}', { n: q.prev.version })}:</b> {t('total')} {usd(q.prev.total)} → <b>{total}</b></div>
        {d.added.length > 0 && <div>+ {t('Added')}: {d.added.map((l) => `${say(l.label)} ${usd(signed(l))}`).join('; ')}</div>}
        {d.removed.length > 0 && <div>− {t('Removed')}: {d.removed.map((l) => `${say(l.label)} ${usd(signed(l))}`).join('; ')}</div>}
        {d.changed.length > 0 && <div>± {t('Changed')}: {d.changed.map(([o, n]) => `${say(n.label)} ${usd(signed(o))} → ${usd(signed(n))}`).join('; ')}</div>}
      </div>}
      <table className="qtable"><tbody>
        {/* on a phone the kind moves under the line's name, so neither column breaks a word */}
        {q.lines.map((l, i) => <tr key={i}><td className="mu xs qk">{t(LINE_KINDS[l.kind] ?? 'Other')}</td><td><span lang={en(l.label)}>{say(l.label)}</span><span className="qk2 mu xs">{t(LINE_KINDS[l.kind] ?? 'Other')}</span></td><td className="r">{usd(signed(l))}</td></tr>)}
        <tr className="tot"><td className="qk" /><td>{t('Total')}</td><td className="r">{total}</td></tr>
      </tbody></table>
      {(q.hours || q.duration) && <div className="sm">⏱ <span className="mu">{t('About how long')}:</span> {q.hours ? <b>{lengthWords(q.hours, lang)}</b> : <b lang="en">{q.duration}</b>}</div>}
      {/* the chosen service's own need for a permit comes first: an earlier "No" for the job without a service must not say
          "no permit needed" on a version for a service that always needs one (Codex Part 6 review 30) */}
      {(q.permit === true || q.servicePermit) && <div className="sm">🏛 {t('Needs a city building permit')}</div>}
      {q.permit === false && !q.servicePermit && <div className="sm mu">🏛 {t('No building permit needed, says the pro')}</div>}
      {q.includes && <div className="sm"><span className="mu">{t('Included')}:</span> <span lang="en">{q.includes}</span></div>}
      {q.notes && <div className="sm"><span className="mu">{t('May need a separate agreement')}:</span> <span lang="en">{q.notes}</span></div>}
      {q.validUntil && q.status === 'sent' && (expired
        ? <div className="sm qwarn">{t(role === 'client' ? 'Expired on {d}. Prices may have changed: ask the pro for a new quote.' : 'Expired on {d}. The client can no longer accept it: send a new quote if they still want the job.', { d: dayWords(q.validUntil, lang) })}</div>
        : <div className="mu xs">{t('Valid until {d}', { d: dayWords(q.validUntil, lang) })}</div>)}
      {q.status === 'withdrawn' && decided && <div className="mu xs">{t('Withdrawn by the pro on {d}.', { d: decided })}</div>}
      {q.status === 'declined' && decided && <div className="mu xs">{t(DECLINED[q.declineReason ?? ''] ?? 'Declined on {d}.', { d: decided })}</div>}
      {q.status === 'closed' && <div className="mu xs">{t(closed, { d: decided })}</div>}
      {q.status === 'closed' && !q.bookingId && role === 'client' && another}
      {open && role === 'client' && q.together != null && <div className="note law xs">⚖ {t('With the other quotes of this pro this makes {sum}. A pro without a CSLB license may not take a job of $1,000 or more, also not in parts. If all of it is one job, choose a pro with a license.', { sum: usd(q.together) })}</div>}
      {open && role === 'client' && (step === 'accept'
        ? <div className="qstep" role="group" aria-label={t('Accept quote')}>
            <b>{t(first ? 'Accept {total} as the price of this job?' : change ? 'Accept {total} as the new price of this job?' : 'Accept {total}?', { total })}{ver}</b>
            <span className="sm">{t(first ? 'It becomes the agreed price of the job. The visit time stays as it is.' : change ? 'The agreed price of the job changes to {total}. The visit time stays as it is.' : 'The price is agreed. Next you pick a time for the visit.', { total })} {q.firm && <>{t('The order goes to {company}: their office runs it and may send another technician.', { company: q.firm })} </>}{t('Sales tax on materials, if any, is added on the bill.')}</span>
            <Press action={acceptQuote} nav help={Object.fromEntries(Object.values(QUOTE_CLOSED).map((w) => [w, another]))}>{base}
              <div className="chips"><button className="btn sm">✓ {t('Yes, accept')}</button>
                <button type="button" className="btn ghost sm" onClick={() => setStep('')}>{t('Go back')}</button></div></Press>
          </div>
        : step === 'decline'
          ? <Press action={declineQuote} className="qstep">{base}
              <b>{t('Decline this quote?')}</b>
              <fieldset className="chips qreasons"><legend className="sm mu">{t('Why? Optional: the pro sees it.')}</legend>
                {REASONS.map(([v, l]) => <label key={v} className="chip"><input type="radio" name="reason" value={v} /> {t(l)}</label>)}</fieldset>
              <div className="chips"><button className="btn ghost sm">{t('Decline quote')}</button>
                <button type="button" className="btn ghost sm" onClick={() => setStep('')}>{t('Go back')}</button></div>
            </Press>
          : <div className="chips">
              <button type="button" className="btn sm" onClick={() => setStep('accept')}>✓ {t('Accept quote')}</button>
              <button type="button" className="btn ghost sm" onClick={() => setStep('decline')}>{t('Decline')}</button>
              <span className="mu xs" style={{ alignSelf: 'center' }}>{t(first ? 'Accepting agrees on the price of this job.' : change ? 'Accepting changes the agreed price of this job.' : 'Accepting agrees on the price. You pick the time next.')}</span>
            </div>)}
      {role === 'client' && q.askable && (expired || q.status === 'declined' || q.status === 'withdrawn') && (q.askedAt
        ? <div className="mu sm" suppressHydrationWarning>{t('You asked for a new quote {ago}. No answer yet.', { ago: agoWords(q.askedAt, lang) })}</div>
        : <Press action={askNewQuote}>{base}
            <input type="hidden" name="why" value={expired ? 'expired' : q.status} /><button className="btn ghost sm">{t(q.status === 'declined' ? 'Ask for a new version' : 'Ask for a new quote')}</button></Press>)}
      {open && <Disclaimer style={{ margin: 0 }} short side={role} />}
      {open && role === 'pro' && mine && <Press action={withdrawQuote}>{base}<button className="btn ghost sm">{t('Withdraw')}</button></Press>}
      {q.status === 'accepted' && q.bookingId && !inOrder && <Link className="btn ghost sm" href={`/orders/${q.bookingId}`} style={{ alignSelf: 'flex-start' }}>{t('Open order')} →</Link>}
    </div>
  );
}
