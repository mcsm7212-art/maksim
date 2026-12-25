'use client';
import { useEffect, useRef, useState } from 'react';
import type { Found } from '@/lib/find-typing';
import { useT } from './I18n';

export type PickRow = { slug: string; name: string; /** the trade, in the page's language */ sub: string };
/** So many names are shown at once; when more fit, the line below asks for more letters. */
const MOST = 8;
/** Which pro (the field "pro" holds the page name): the ones I know come first, any other one is found by name below them. */
export default function PickPro({ mine, trades }: { mine: PickRow[]; /** trade → its name in the page's language */ trades: Record<string, string> }) {
  const t = useT(); const [found, setFound] = useState<PickRow[] | null>(null); const [picked, setPicked] = useState<PickRow | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), last = useRef(''), box = useRef<HTMLFieldSetElement>(null);
  // Sent, the form starts empty: the names found for it go too.
  useEffect(() => {
    const form = box.current?.form, clear = () => { clearTimeout(timer.current); last.current = ''; setFound(null); setPicked(null); };
    form?.addEventListener('reset', clear); return () => { clearTimeout(timer.current); form?.removeEventListener('reset', clear); };
  }, []);
  const look = (v: string) => {
    clearTimeout(timer.current); const q = v.trim(); last.current = q; if (q.length < 3) { setFound(null); return; }
    timer.current = setTimeout(async () => {
      try {
        // checked pros only: a new one cannot be recommended yet, and neither can a company
        const { names } = await (await fetch(`/api/find?pros=1&q=${encodeURIComponent(q)}`)).json() as { names: Found[] };
        if (last.current === q) setFound(names.map((n) => ({ slug: n.slug, name: n.name, sub: [n.custom || trades[n.trade], n.firm, n.area].filter(Boolean).join(' · ') })));
      } catch { if (last.current === q) setFound(null); }
    }, 300);
  };
  const row = (r: PickRow) => <label key={r.slug} className="rep-opt"><input type="radio" name="pro" value={r.slug} required onChange={() => setPicked(r)} /> <span><b>{r.name}</b> <span className="mu xs">{r.sub}</span></span></label>;
  const known = new Set(mine.map((r) => r.slug)), shown = (found ?? []).slice(0, MOST);
  const others = [...(picked && !shown.some((r) => r.slug === picked.slug) ? [picked] : []), ...shown].filter((r) => !known.has(r.slug));
  return (
    <fieldset className="pickpro" ref={box}><legend><b>{t('Whom do you recommend?')}</b></legend>
      {mine.map(row)}
      <input className="inp" type="search" maxLength={60} autoComplete="off" onChange={(e) => look(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
        placeholder={t(mine.length ? 'Another pro: type a name' : 'Type the pro’s name')} aria-label={t(mine.length ? 'Another pro: type a name' : 'Type the pro’s name')} />
      <span role="status" className="mu xs">{found && (!found.length ? t('No checked pro with this name on NovaFides.')
        : `${t('Found: {n}', { n: found.length > MOST ? `${MOST}+` : found.length })}${found.length > MOST ? `. ${t('Type more of the name to see fewer.')}` : ''}`)}</span>
      {others.map(row)}
    </fieldset>
  );
}
