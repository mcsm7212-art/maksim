'use client';
import { useEffect, useRef, useState } from 'react';
import type { worstDanger } from '@/lib/danger';
import DangerNote from './DangerNote';
import GasAlert from './GasAlert';
import { useT } from './I18n';

/** Stands in a form: when the words typed in the named fields tell of a gas smell, fire, shock or a burst pipe, what to do
 *  first comes up at once, before the question is sent and anyone answers it. The rules are long: they come to the phone with the first words. */
export default function DangerWatch({ names }: { /** the fields to look at, with spaces between */ names: string }) {
  const t = useT(); const box = useRef<HTMLDivElement>(null); const [risk, setRisk] = useState<ReturnType<typeof worstDanger>>(null);
  useEffect(() => {
    const form = box.current?.closest('form'); if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let on = true, round = 0; // only the newest words count: the rules may come when these have changed or gone
    const read = () => names.split(' ').map((n) => { const el = form.elements.namedItem(n); return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : ''; });
    const look = () => {
      const mine = ++round, words = read(); if (!words.some((w) => w.trim())) return setRisk(null);
      import('@/lib/danger').then((m) => { if (on && mine === round) setRisk(m.worstDanger(...words)); }, () => { /* no connection: asked for again at the next letter */ });
    };
    const later = () => { round++; clearTimeout(timer); if (!read().some((w) => w.trim())) setRisk(null); timer = setTimeout(look, 300); };
    form.addEventListener('input', later); form.addEventListener('reset', later); look();
    return () => { on = false; clearTimeout(timer); form.removeEventListener('input', later); form.removeEventListener('reset', later); };
  }, [names]);
  return <div ref={box} className="danger-watch">{risk === 'gas' ? <GasAlert t={t} compact /> : risk ? <DangerNote t={t} kind={risk} compact /> : null}</div>;
}
