'use client';
import { useEffect, useRef, useState } from 'react';
import { worst, type Danger } from '@/lib/job-danger';
import DangerNote from './DangerNote';
import GasAlert from './GasAlert';
import { DANGER_NOW } from './TopDanger';
import { useT } from './I18n';

/** Stands in a form: when the words typed in the named fields, the chosen job or a quick answer (components/SvcQuestions) tell of a
 *  gas smell, fire, shock or a burst pipe, what to do first comes up at once, before the question is sent and anyone answers it.
 *  The rules for words are long: they come to the phone with the first words. */
export default function DangerWatch({ names, shown }: { /** the fields to look at, with spaces between */ names: string; /** the warning that stands on top of the page already, as long as the form says the same (components/TopDanger) */ shown?: Danger }) {
  const t = useT(); const box = useRef<HTMLDivElement>(null); const [risk, setRisk] = useState<Danger | null>(null);
  useEffect(() => {
    const form = box.current?.closest('form'); if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let on = true, round = 0; // only the newest words count: the rules may come when these have changed or gone
    const read = () => names.split(' ').map((n) => { const el = form.elements.namedItem(n); return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : ''; });
    const put = (words: Danger | null) => {
      const qa = form.elements.namedItem('qa'), said = qa instanceof HTMLElement ? qa.dataset : {}, d = worst(said.danger as Danger | undefined, words);
      const now = d === 'flood' && said.dry ? null : d; setRisk(now); window.dispatchEvent(new CustomEvent(DANGER_NOW, { detail: now }));
    };
    const look = () => {
      const mine = ++round, words = read(); if (!words.some((w) => w.trim())) return put(null);
      import('@/lib/danger').then((m) => { if (on && mine === round) put(m.worstDanger(...words)); }, () => { /* no connection: asked for again at the next letter */ });
    };
    const later = () => { round++; clearTimeout(timer); if (!read().some((w) => w.trim())) put(null); timer = setTimeout(look, 300); };
    const when = ['input', 'change', 'reset', 'nf-answers']; // (a job is chosen by "change", its answers come back with "nf-answers")
    for (const e of when) form.addEventListener(e, later); look();
    return () => { on = false; clearTimeout(timer); for (const e of when) form.removeEventListener(e, later); };
  }, [names]);
  return <div ref={box} className="danger-watch">{!risk || risk === shown ? null : risk === 'gas' ? <GasAlert t={t} compact /> : <DangerNote t={t} kind={risk} compact />}</div>;
}
