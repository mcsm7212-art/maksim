'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useT } from './I18n';

type Step = { id: string; title: string; done: boolean };
type El = HTMLInputElement | HTMLTextAreaElement;
/** The fields that count in this part (all, or those `data-counts` names) and what stands in them. */
const fieldsOf = (c: HTMLElement) => [...c.querySelectorAll<El>(c.dataset.counts ?? 'input, textarea')].filter((e) => e.type !== 'file' && e.type !== 'radio');
const has = (e: El) => (e.type === 'checkbox' ? (e as HTMLInputElement).checked : e.value.trim().length > 0);
const snap = (c: HTMLElement) => JSON.stringify(fieldsOf(c).map((e) => [e.name, e.type === 'checkbox' ? has(e) : e.value]));
/** Did the person fill this part in? The form may know it itself (data-filled: a photo). Required fields decide; without
 *  them any filled field counts, but not what a new form opened with (`start`: the usual working hours, a colour). */
function filled(c: HTMLElement, start?: string): boolean {
  if (c.dataset.filled) return c.dataset.filled === 'yes';
  const els = fieldsOf(c), req = els.filter((e) => e.required);
  return req.length ? req.every(has) : els.some(has) && snap(c) !== start;
}

/**
 * A long form shown as steps: a bar under the header says "Step 3 of 8", shows what is already filled,
 * lets the person jump to any part and has a "Next" button. The form itself stays one page, so nothing is lost.
 */
export default function FormSteps({ form, fresh }: { form: RefObject<HTMLFormElement | null>; /** a new form: nothing in it is the person's own yet */ fresh?: boolean }) {
  const t = useT();
  const [steps, setSteps] = useState<Step[]>([]); const [cur, setCur] = useState(0);
  const start = useRef<Record<string, string>>({});
  useEffect(() => {
    const f = form.current; if (!f) return;
    const scan = () => {
      const cards = [...f.querySelectorAll<HTMLElement>('[data-step]')];
      // (each part once, as it opened: a draft is put back a moment later, and that is the person's own)
      cards.forEach((c, i) => { if (!c.id) c.id = `step-${i + 1}`; if (fresh) start.current[c.dataset.step ?? c.id] ??= snap(c); });
      let k = 0; cards.forEach((c, i) => { if (c.getBoundingClientRect().top < window.innerHeight * 0.45) k = i; });
      setCur(k);
      setSteps((old) => { const next = cards.map((c) => ({ id: c.id, title: c.dataset.step ?? '', done: filled(c, start.current[c.dataset.step ?? c.id]) })); return JSON.stringify(old) === JSON.stringify(next) ? old : next; });
    };
    scan(); let raf = 0; const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(scan); };
    window.addEventListener('scroll', on, { passive: true }); f.addEventListener('input', on); f.addEventListener('change', on);
    const id = setInterval(scan, 2000); // photos and the map change the form without an input event
    return () => { window.removeEventListener('scroll', on); f.removeEventListener('input', on); f.removeEventListener('change', on); clearInterval(id); cancelAnimationFrame(raf); };
  }, [form, fresh]);
  if (steps.length < 3) return null;
  const go = (i: number) => document.getElementById(steps[i].id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const done = steps.filter((s) => s.done).length;
  return (
    <nav className="fsteps" aria-label={t('Steps of the form')}>
      <div className="fsteps-top">
        <span className="fsteps-now"><b>{t('Step {k} of {n}', { k: cur + 1, n: steps.length })}</b><span className="fsteps-t"> · {steps[cur].title}</span></span>
        {cur < steps.length - 1 && <button type="button" className="btn ghost sm wrapbtn" onClick={() => go(cur + 1)}>{t('Next')}: {steps[cur + 1].title} ↓</button>}
      </div>
      <div className="fsteps-dots">
        {steps.map((s, i) => <button type="button" key={s.id} className={`${s.done ? 'done' : ''}${i === cur ? ' now' : ''}`} onClick={() => go(i)} title={`${i + 1}. ${s.title}${s.done ? ' ✓' : ''}`} aria-label={`${i + 1}. ${s.title}: ${s.done ? t('filled') : t('not filled yet')}`} aria-current={i === cur ? 'step' : undefined}>{s.done ? '✓' : i + 1}</button>)}
        <span className="mu xs">{t('{k} of {n} filled', { k: done, n: steps.length })}</span>
      </div>
    </nav>
  );
}
