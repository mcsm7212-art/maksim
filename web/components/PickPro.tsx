'use client';
import { useEffect, useRef, useState } from 'react';
import type { Found } from '@/lib/find-typing';
import { useT } from './I18n';

export type PickRow = { slug: string; name: string; /** the trade, in the page's language */ sub: string };
/** Which pro (the field "pro" holds the page name): the ones I know come first, any other one is found by name. */
export default function PickPro({ mine, trades }: { mine: PickRow[]; /** trade → its name in the page's language */ trades: Record<string, string> }) {
  const t = useT(); const [found, setFound] = useState<PickRow[] | null>(null); const [picked, setPicked] = useState<PickRow | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), last = useRef('');
  useEffect(() => () => clearTimeout(timer.current), []);
  const look = (v: string) => {
    clearTimeout(timer.current); const q = v.trim(); last.current = q; if (q.length < 3) { setFound(null); return; }
    timer.current = setTimeout(async () => {
      try {
        const { names } = await (await fetch(`/api/find?q=${encodeURIComponent(q)}`)).json() as { names: Found[] };
        // only a checked pro can be recommended: a new one is not offered here
        if (last.current === q) setFound(names.filter((n) => n.kind === 'pro' && !n.fresh).map((n) => ({ slug: n.slug, name: n.name, sub: [n.custom || trades[n.trade], n.area].filter(Boolean).join(' · ') })));
      } catch { if (last.current === q) setFound(null); }
    }, 300);
  };
  const rows = [...mine, ...(picked ? [picked] : []), ...(found ?? [])].filter((r, i, a) => a.findIndex((x) => x.slug === r.slug) === i);
  return (
    <fieldset className="pickpro"><legend><b>{t('Whom do you recommend?')}</b></legend>
      {rows.map((r) => <label key={r.slug} className="rep-opt"><input type="radio" name="pro" value={r.slug} required onChange={() => setPicked(r)} /> <span><b>{r.name}</b> <span className="mu xs">{r.sub}</span></span></label>)}
      <input className="inp" type="search" maxLength={60} autoComplete="off" onChange={(e) => look(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
        placeholder={t(mine.length ? 'Another pro: type a name' : 'Type the pro’s name')} aria-label={t(mine.length ? 'Another pro: type a name' : 'Type the pro’s name')} />
      <span role="status" className="mu xs">{found && !found.length && t('No checked pro with this name on NovaFides.')}</span>
    </fieldset>
  );
}
