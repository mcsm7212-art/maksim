'use client';
import { DISCLAIMER, DISCLAIMER_SHORT, DISCLAIMER_SHORT_PRO } from '@/lib/legal-short';
import { useLang } from './I18n';

/** "NovaFides is an information platform…" — shown where a price is agreed or a visit is booked; `short` is the one-line
 *  form for pages seen again and again (the order page), with the same link to the full Terms. `side`: who reads the short
 *  one (the client agrees with the pro, the pro and the office with the client); the long one speaks of both. */
export default function Disclaimer({ style, short = false, side = 'client' }: { style?: React.CSSProperties; short?: boolean; side?: 'client' | 'pro' }) {
  const lang = useLang();
  const text = !short ? DISCLAIMER : side === 'pro' ? DISCLAIMER_SHORT_PRO : DISCLAIMER_SHORT;
  return <p className="disclaimer" style={style}>ⓘ {text[lang] ?? text.en} <a href="/terms">{lang === 'ru' ? 'Условия' : lang === 'es' ? 'Términos' : 'Terms'}</a></p>;
}
