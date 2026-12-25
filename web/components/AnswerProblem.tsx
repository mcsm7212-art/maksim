'use client';
import { useState } from 'react';
import ActionForm from './ActionForm';
import { useT } from './I18n';
import { answerProblem } from '@/app/orders/actions';

/** The answer of the other side to a report on a visit: open while there is none, folded behind "Change your answer" later. An
 *  answer that somebody of the same side (the technician, the office) sent meanwhile appears above, and what was typed here stays. */
export default function AnswerProblem({ id, problem, answer, seen, until }: { id: string; problem: string; answer: string;
  /** When the answer this page shows was sent ('' = there was none): another one is never written over unread. */ seen: string;
  /** Until when the answer is due, in words. */ until: string }) {
  const t = useT(); const [open, setOpen] = useState(!answer);
  return (
    <details className={answer ? 'notes-box' : undefined} style={{ marginTop: 8 }} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="sm" hidden={!answer && open}>{t(answer ? 'Change your answer' : 'Your answer')}</summary>
      <ActionForm action={answerProblem} className="list" style={{ gap: 8, marginTop: answer ? 8 : 0 }} okText keep>
        <input type="hidden" name="id" value={id} /><input type="hidden" name="problem" value={problem} /><input type="hidden" name="seen" value={seen} />
        <label className="f">{t('Your answer: what happened, from your side')}<textarea className="inp" name="answer" required minLength={5} maxLength={2000} defaultValue={answer} style={{ minHeight: 70 }} /></label>
        <span className="mu xs">{until}</span>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{t('Send the answer')}</button>
      </ActionForm>
    </details>
  );
}
