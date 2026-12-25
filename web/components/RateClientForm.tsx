import { rateClient } from '@/app/account/reviews/actions';
import ActionForm from './ActionForm';
import type { T } from '@/lib/i18n-core';

/**
 * The pro rates the client of a finished job (private: a pro who gets the client's next request reads the average, 0102). Shown on the account page and on the order
 * page, where the note about the client's review leads. Rating the client also makes the client's review public.
 */
export default function RateClientForm({ booking, client, tr, style }: { booking: string; client: string; tr: T; style?: React.CSSProperties }) {
  return (
    <ActionForm action={rateClient} className="list" style={{ gap: 8, ...style }}>
      <input type="hidden" name="booking" value={booking} /><input type="hidden" name="client" value={client} />
      <b className="sm">{tr('Rate this client')}</b>
      <div className="row2">{[['agreements', 'Kept agreements'], ['access', 'Access to the job'], ['payment', 'Paid on time']].map(([k, l]) => <label key={k} className="f">{tr(l)}<select className="inp" name={k} defaultValue="" required><option value="" disabled>{tr('Choose')}</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>)}</div>
      <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }}>{tr('Save rating')}</button>
      <span className="mu xs">{tr('Not public and not shown to the client: a pro who gets their next request sees the average, and the NovaFides team.')}</span>
      <span className="mu xs">{tr('The client’s review of you is published once you both have rated.')}</span>
    </ActionForm>
  );
}
