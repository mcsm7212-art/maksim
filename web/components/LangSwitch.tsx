'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { LANG_NAME as NAME, LANGS } from '@/lib/i18n-base';
import { useLang } from './I18n';

/** Language button in the header (phones too): the current language, a tap opens the three choices. No flags. */
export default function LangSwitch() {
  const lang = useLang(); const path = usePathname(); const sp = useSearchParams(); const ref = useRef<HTMLDetailsElement>(null);
  const query = sp.toString();
  const back = encodeURIComponent(`${path}${query ? `?${query}` : ''}`);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current?.open) { ref.current.open = false; ref.current.querySelector('summary')?.focus(); } };
    document.addEventListener('click', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', esc); };
  }, []);
  return (
    <details className="langs" ref={ref}>
      <summary aria-label={`Language: ${NAME[lang]}. Idioma. Язык`}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" /></svg>
        <span>{lang.toUpperCase()}</span>
      </summary>
      <span className="acct-menu langs-menu">
        {LANGS.map((l) => <a key={l.code} rel="nofollow" href={`/lang?to=${l.code}&back=${back}`} aria-current={l.code === lang ? 'true' : undefined} onClick={(e) => {
          // An anchor (#rating, #house, an order step) is client-side only. Keep it on the redirect.
          e.currentTarget.hash = window.location.hash;
        }} hrefLang={l.code} lang={l.code}>{NAME[l.code]}</a>)}
      </span>
    </details>
  );
}
