'use client';
import { useEffect, useRef, useState } from 'react';
import { useT } from './I18n';
import { useReset } from './useReset';

/** Address field with suggestions while typing (Bay Area first). The person can always type the address by hand. `filled`: where
 *  the address `initial` comes from, said as long as it stands in the field. */
export default function AddressInput({ name = 'address', placeholder, required, initial, filled }: { name?: string; placeholder: string; required?: boolean; initial?: string; filled?: string }) {
  const t = useT();
  // `initial`: an address filled in for the client ("Book again"); no suggestions open for it on load.
  const [v, setV] = useState(initial ?? ''); const [list, setList] = useState<string[]>([]); const [open, setOpen] = useState(false); const [at, setAt] = useState(-1);
  const skip = useRef(Boolean(initial)); const inp = useRef<HTMLInputElement>(null);
  const box = useReset<HTMLDivElement>(() => { skip.current = true; setV(initial ?? ''); setList([]); setOpen(false); });
  // The form around it hears about a picked address the way it hears typing (its summary showed the half-typed text).
  const told = useRef<string | null>(null);
  // (typed before the page's script was there: that stays, and the form hears of it too)
  useEffect(() => { const x = inp.current; if (x && x.value !== (initial ?? '')) { told.current = x.value; setV(x.value); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => { if (told.current === null || told.current !== v) return; told.current = null; inp.current?.dispatchEvent(new Event('input', { bubbles: true })); }, [v]);
  useEffect(() => {
    if (skip.current) { skip.current = false; return; }
    const q = v.trim(); if (q.length < 4) { setList([]); return; }
    const ctl = new AbortController();
    const id = setTimeout(() => {
      fetch(`/api/address?q=${encodeURIComponent(q)}`, { signal: ctl.signal }).then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d: { items?: string[] }) => { setList(d.items ?? []); setAt(-1);
          // only while the person is in the field: a draft put back after a reload or a sign-in fills it by itself, and the
          // list used to stand open over the form
          setOpen(document.activeElement === inp.current); }).catch(() => {});
    }, 280);
    return () => { clearTimeout(id); ctl.abort(); };
  }, [v]);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', out); return () => document.removeEventListener('mousedown', out);
  }, []);
  // Left with Tab or the keyboard's "Next", the field takes its list along: it stood open over the fields after it. A moment later only,
  // so that a press on a proposal counts also where the browser leaves the field first.
  const left = useRef(0); useEffect(() => () => clearTimeout(left.current), []);
  const pick = (s: string) => { skip.current = true; told.current = s; setV(s); setOpen(false); setList([]); };
  const shown = open && list.length > 0;
  return (
    <div className="addr" ref={box}>
      <input ref={inp} className="inp" name={name} id={`${name}-in`} required={required} value={v} data-prefill={initial ? '1' : undefined} placeholder={placeholder} aria-label={t('Job address')} autoComplete="street-address" role="combobox" aria-expanded={shown} aria-controls="addr-list" aria-autocomplete="list" aria-activedescendant={shown && at >= 0 ? `addr-opt-${at}` : undefined}
        onChange={(e) => setV(e.target.value)} onFocus={() => { clearTimeout(left.current); if (list.length) setOpen(true); }} onBlur={() => { clearTimeout(left.current); left.current = window.setTimeout(() => setOpen(false), 200); }}
        onKeyDown={(e) => {
          if (!open || !list.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % list.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + list.length) % list.length); }
          else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); pick(list[at]); }
          else if (e.key === 'Escape' || e.key === 'Enter') setOpen(false);
        }} />
      {/* (a press keeps the field in use; a screen reader sends a click and no press) */}
      {shown && <ul id="addr-list" className="addr-list" role="listbox" aria-label={t('Address suggestions')} onMouseDown={(e) => e.preventDefault()}>
        {list.map((s, i) => <li key={s} id={`addr-opt-${i}`} role="option" aria-selected={i === at} onMouseDown={() => pick(s)} onClick={() => pick(s)}>📍 {s}</li>)}
      </ul>}
      {filled && v === initial && <span className="mu xs">{filled}</span>}
    </div>
  );
}
