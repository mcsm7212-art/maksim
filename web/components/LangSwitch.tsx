'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { LANG_NAME as NAME, LANGS } from '@/lib/i18n-base';
import { useLang } from './I18n';
import SectionIcon from './SectionIcon';
import { useHoverIntent } from './useHoverIntent';

/** Show the current language in the header. Hover with a mouse or tap to choose a language. */
export default function LangSwitch() {
  const lang = useLang(); const path = usePathname(); const sp = useSearchParams(); const ref = useRef<HTMLDetailsElement>(null);
  useHoverIntent(ref);
  useEffect(() => { if (ref.current) ref.current.open = false; }, [path]);
  const query = sp.toString();
  const back = encodeURIComponent(`${path}${query ? `?${query}` : ''}`);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  return (
    <details name="nf-header" className="langs" ref={ref}>
      <summary aria-label={`Language: ${NAME[lang]}. Idioma. Язык`}>
        <SectionIcon name="globe" size={16} />
        <span>{lang.toUpperCase()}</span>
      </summary>
      <span className="acct-menu langs-menu">
        {LANGS.map((l) => <a key={l.code} rel="nofollow" href={`/lang?to=${l.code}&back=${back}`} aria-current={l.code === lang ? 'true' : undefined} onClick={(e) => {
          // An anchor (#rating, #house, an order step) is client-side only. Keep it on the redirect.
          e.currentTarget.hash = window.location.hash;
        }} hrefLang={l.code} lang={l.code}><span className="language-code" aria-hidden>{l.code.toUpperCase()}</span>{NAME[l.code]}</a>)}
      </span>
    </details>
  );
}
