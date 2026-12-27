import { rateClient, ratePayment } from '@/app/account/reviews/actions';
import ActionForm from './ActionForm';
import type { T } from '@/lib/i18n-core';

/**
 * The pro rates the client of a finished job (private: a pro who gets the client's next request reads the average, 0102). Shown on the order page, where the note
 * about the client's review leads. Rating the client also makes the client's review public. Many pay after the visit: "Not paid yet" leaves that mark open, and
 * `later` asks for it alone (0109).
 */
export default function RateClientForm({ booking, client, tr, later, style }: { booking: string; client: string; tr: T; later?: boolean; style?: React.CSSProperties }) {
  const pick = (k: string, l: string, open?: string) => <label key={k} className="f">{tr(l)}<select className="inp" name={k} defaultValue="" required><option value="" disabled>{tr('Choose')}</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}{open && <option value="later">{tr(open)}</option>}</select></label>;
  const who = <span className="mu xs">{tr('Not public and not shown to the client: a pro who gets their next request sees the average, and the NovaFides team.')}</span>;
  if (later) return (
    <ActionForm action={ratePayment} className="list" style={{ gap: 8, ...style }}>
      <input type="hidden" name="booking" value={booking} />
      <b className="sm">{tr('Has the client paid since?')}</b>
      <div className="row2">{pick('payment', 'Paid on time')}</div>
      <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save rating')}</button>
      {who}
    </ActionForm>
  );
  return (
    <ActionForm action={rateClient} className="list" style={{ gap: 8, ...style }}>
      <input type="hidden" name="booking" value={booking} /><input type="hidden" name="client" value={client} />
      <b className="sm">{tr('Rate this client')}</b>
      <div className="row2">{pick('agreements', 'Kept agreements')}{pick('access', 'Access to the job')}{pick('payment', 'Paid on time', 'Not paid yet')}</div>
      <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save rating')}</button>
      {who}
      <span className="mu xs">{tr('The client’s review of you is published once you both have rated, or 14 days after it was written.')}</span>
    </ActionForm>
  );
}
