// The first minutes of a fire, shock or flood risk: what to do before any price or pro. A gas smell has its own,
// bigger warning (GasAlert). Works in server and client components (pass the translate function).
type T = (s: string, v?: Record<string, string | number>) => string;
export default function DangerNote({ t, kind, compact }: { t: T; kind: 'elec' | 'flood'; compact?: boolean }) {
  const elec = kind === 'elec';
  return (
    <div className={`gas-alert danger-note${compact ? ' compact' : ''}`} role="alert">
      <div className="gas-k">⚠ {t(elec ? 'Fire or shock risk' : 'Water spreading')}</div>
      <b className="gas-h">{t(elec ? 'Smoke or flames? Leave the house and call 911.' : 'Close the main water valve now.')}</b>
      <p>{t(elec
        ? 'If it is safe, switch off that circuit at the breaker panel. Do not touch wet outlets, cords or switches, and do not use the outlet until a pro checks it.'
        : 'It is usually where the water line enters the house or next to the water meter. Keep away from outlets and appliances that are in water, and call 911 if anyone is in danger.')}</p>
      <p className="gas-calls"><a className="btn" href="tel:911">{t('Call 911')}</a>
        {/* PG&E takes electric emergencies too: a line down, sparks at the meter or the pole. */}
        {elec && <span className="xs">{t('A power line down or sparks at the meter: PG&E')} <a href="tel:+18007435000">1&#8209;800&#8209;743&#8209;5000</a></span>}</p>
    </div>
  );
}
