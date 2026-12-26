// The first thing a person sees when they describe a gas smell: get out and call, before any price or pro.
// Text follows PG&E's guidance. Works in server and client components (pass the translate function).
type T = (s: string, v?: Record<string, string | number>) => string;
export default function GasAlert({ t, compact, more }: { t: T; compact?: boolean; /** what comes after the emergency: the pros are listed under it, or the page books one of them ("book") */ more?: boolean | 'book' }) {
  return (
    <div className={`gas-alert${compact ? ' compact' : ''}`} role="alert">
      <div className="gas-k">⚠ {t('Possible gas leak')}</div>
      <b className="gas-h">{t('Leave the area immediately.')}</b>
      <p>{t('Do not use your phone, light switches or anything that can spark until you are a safe distance away. From a safe place, call 911 first, then PG&E at 1-800-743-5000 (or your gas company). Do not wait for a pro to reply.').replace('1-800-743-5000', '1\u2011800\u2011743\u20115000')}</p>
      <p className="gas-calls"><a className="btn" href="tel:911">{t('Call 911')}</a><a className="btn ghost" href="tel:+18007435000"><span>{t('Call PG&E')} · <span style={{ whiteSpace: 'nowrap' }}>1-800-743-5000</span></span></a></p>
      {more && <p className="xs gas-after">{t(more === 'book' ? 'Repairs come after the gas company says it is safe. Book a visit for that step, not for the emergency.' : 'Repairs come after the gas company says it is safe. The pros below are for that step, not for the emergency.')}</p>}
    </div>
  );
}
