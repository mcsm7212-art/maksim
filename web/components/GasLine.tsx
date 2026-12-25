import type { T } from '@/lib/i18n-base';

/** Gas in one line, the way PG&E says it: leave, then call from outside, 911 first. Both numbers dial with one tap. */
export default function GasLine({ t }: { t: T }) {
  return <p className="in urg-gas"><b>⚠ {t('Smell gas? Leave the house first.')}</b> <span>{t('From outside call')} <a href="tel:911">911</a>, {t('then PG&E')} <a href="tel:+18007435000">1&#8209;800&#8209;743&#8209;5000</a>.</span></p>;
}
