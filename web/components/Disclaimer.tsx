'use client';
import { DISCLAIMER, DISCLAIMER_SHORT } from '@/lib/legal-short';
import { useLang } from './I18n';

/** "NovaFides is an information platform…" — shown where a price is agreed or a visit is booked; `short` is the one-line
 *  form for pages seen again and again (the order page), with the same link to the full Terms. */
export default function Disclaimer({ style, short = false }: { style?: React.CSSProperties; short?: boolean }) {
  const lang = useLang();
  const text = short ? DISCLAIMER_SHORT : DISCLAIMER;
  return <p className="disclaimer" style={style}>ⓘ {text[lang] ?? text.en} <a href="/terms">{lang === 'ru' ? 'Условия' : lang === 'es' ? 'Términos' : 'Terms'}</a></p>;
}
