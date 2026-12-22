'use client';
import { useEffect, useRef, useState } from 'react';
import { useT } from './I18n';

/**
 * "Select all" beside a service group heading: ticks or unticks every service in that group at once. It sits next to the
 * group's <details> (inside .grp-wrap), drawn over the heading's right end, and keeps the heading clear of its width.
 */
export default function GroupAll({ name }: { name: string }) {
  const t = useT(); const ref = useRef<HTMLInputElement>(null); const pill = useRef<HTMLLabelElement>(null);
  const [n, setN] = useState({ on: 0, all: 0 });
  const group = () => ref.current?.closest('.grp-wrap')?.querySelector('details') ?? null;
  const boxes = () => [...(group()?.querySelectorAll<HTMLInputElement>('input[type=checkbox][name^="svc_"]') ?? [])];
  const count = () => { const b = boxes(); setN({ on: b.filter((x) => x.checked).length, all: b.length }); };
  useEffect(() => {
    const d = group(); if (!d) return;
    count(); d.addEventListener('change', count); const f = d.closest('form'); f?.addEventListener('input', count);
    // the heading keeps its text clear of this pill, whatever the language
    const w = ref.current?.closest<HTMLElement>('.grp-wrap');
    const fit = () => { if (w && pill.current) w.style.setProperty('--ga-w', `${pill.current.offsetWidth + 10}px`); };
    fit(); const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null; if (pill.current) ro?.observe(pill.current);
    return () => { d.removeEventListener('change', count); f?.removeEventListener('input', count); ro?.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (ref.current) ref.current.indeterminate = n.on > 0 && n.on < n.all; }, [n]);
  const all = n.all > 0 && n.on === n.all;
  return (
    <label className="grp-all" ref={pill}>
      <input ref={ref} type="checkbox" checked={all} onChange={() => {
        const target = !all; boxes().forEach((b) => { if (b.checked !== target) b.click(); }); count();
        const d = group(); if (d && target) d.open = true;
      }} aria-label={`${t('Select all')}: ${name}`} />
      <span aria-hidden="true">{all ? t('Unselect all') : t('Select all')}</span>
    </label>
  );
}
