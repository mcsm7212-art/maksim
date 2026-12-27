'use client';
import { useEffect, useRef, useState } from 'react';
import { isDry, jobDanger } from '@/lib/job-danger';
import { biggerNote, SVC_QUESTIONS } from '@/lib/svc-questions';
import { useT } from './I18n';

type Answers = Record<string, string>;
const lines = (qs: [string, string[]][], ans: Answers) => qs.filter(([q]) => ans[q]).map(([q]) => `${q} ${ans[q]}`).join('\n');

/** The answers in these lines that belong to these questions. */
const picked = (list: [string, string[]][], text: string): Answers => {
  const got: Answers = {};
  for (const l of text.split('\n')) for (const [q, opts] of list) { const o = l.startsWith(`${q} `) ? l.slice(q.length + 1) : ''; if (opts.includes(o)) got[q] = o; }
  return got;
};

/** Quick questions for the chosen service. The answers travel with the request, so the pro does not ask them again.
 *  One question is open at a time: an answer folds it into a line and opens the next one, so three questions take the room of
 *  one; every line opens again with a press. The answers are part of the form's draft: the form sends them back with the event
 *  "nf-answers" after a reload or a sign-in.
 *  `priced`: the jobs the list above shows with the pro's own price. `given`: the answers of the request before ("Pick another time"). */
export default function SvcQuestions({ initial, priced, given }: { initial?: string; priced?: string[]; given?: string }) {
  const t = useT(); const box = useRef<HTMLSpanElement>(null); const field = useRef<HTMLInputElement>(null);
  const next = (list: [string, string[]][], a: Answers, from: number) => { const order = [...list.keys()]; return [...order.slice(from), ...order.slice(0, from)].find((i) => !a[list[i][0]]) ?? -1; };
  const [svc, setSvc] = useState(initial ?? ''); const qs = SVC_QUESTIONS[svc] ?? [];
  const [ans, setAns] = useState<Answers>(() => picked(qs, given ?? '')); const [open, setOpen] = useState(() => next(qs, ans, 0));
  const byKey = useRef(false), told = useRef(lines(qs, ans));
  useEffect(() => {
    const f = box.current?.closest('form'); if (!f) return;
    const now = () => (f.elements.namedItem('svc') as HTMLSelectElement | null)?.value ?? '';
    const on = () => { const v = now(); setSvc((old) => { if (old !== v) { setAns({}); setOpen(0); } return v; }); };
    // The draft's answers: only those of this very job's questions. Without any (null): they went with a request, all are asked again.
    const back = (e: Event) => {
      if ((e as CustomEvent).detail === null) { setAns({}); setOpen(0); return; }
      const list = SVC_QUESTIONS[now()] ?? [], got = picked(list, String((e as CustomEvent).detail ?? ''));
      if (!Object.keys(got).length) return;
      setSvc(now()); setAns(got); setOpen(next(list, got, 0));
    };
    on(); f.addEventListener('change', on); f.addEventListener('nf-answers', back);
    return () => { f.removeEventListener('change', on); f.removeEventListener('nf-answers', back); };
  }, []);
  // The form hears of an answer the way it hears typing: its draft holds the answers from the first one on.
  const value = lines(qs, ans);
  useEffect(() => { if (told.current === value) return; told.current = value; field.current?.dispatchEvent(new Event('input', { bubbles: true })); }, [value]);
  // Somebody who answers with the keyboard goes on with the next question (the pressed button is folded away).
  useEffect(() => {
    if (!byKey.current) return; byKey.current = false;
    (box.current?.querySelector<HTMLElement>('.sq-open .chip') ?? [...(box.current?.querySelectorAll<HTMLElement>('.sq-line') ?? [])].pop())?.focus({ preventScroll: true });
  }, [open]);
  const choose = (q: string, o: string, i: number, key: boolean) => {
    const a = { ...ans, [q]: ans[q] === o ? '' : o }; setAns(a);
    if (a[q]) { byKey.current = key; setOpen(next(qs, a, i)); }
  };
  const notes = [...new Set(qs.map(([q]) => (ans[q] ? biggerNote(q, ans[q], Boolean(priced?.includes(svc))) : undefined)).filter((x): x is string => Boolean(x)))];
  return (
    <span ref={box} style={{ display: 'contents' }}>
      {qs.length > 0 && <div className="svc-q">
        <span className="mu xs">{t('A few quick questions, so the pro does not have to ask (optional)')}</span>
        {qs.map(([q, opts], i) => i === open
          ? <div key={q} className="sq-open" role="group" aria-label={t(q)}><span className="sm">{t(q)}</span>
              <div className="chips">{opts.map((o) => <button type="button" key={o} className="chip" aria-pressed={ans[q] === o} onClick={(e) => choose(q, o, i, e.detail === 0)}>{t(o)}</button>)}</div>
            </div>
          : <button type="button" key={q} className="sq-line" aria-expanded={false} onClick={(e) => { byKey.current = e.detail === 0; setOpen(i); }}>
              <span>{t(q)}</span>{ans[q] ? <b>{t(ans[q])}</b> : <span className="mu" aria-hidden>▾</span>}
            </button>)}
        {notes.map((n) => <div key={n} className="note" role="status" style={{ margin: 0, fontSize: 13 }}>⚠ {t(n)}</div>)}
      </div>}
      {/* (what the job and the answers tell of danger: read by DangerWatch) */}
      <input ref={field} type="hidden" name="qa" value={value} data-danger={jobDanger(svc, value.split('\n')) ?? undefined} data-dry={isDry(value.split('\n')) || undefined} />
    </span>
  );
}
