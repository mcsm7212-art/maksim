'use client';
import { useEffect, useRef, useState } from 'react';
import ActionForm from './ActionForm';
import { useT } from './I18n';
import { answerProblem } from '@/app/orders/actions';
import { WENT_FIRST } from '@/lib/lost';
import { OTHER_ANSWER } from '@/lib/orders';

/** The answer of the other side to a report on a visit: open while there is none, folded behind "Change your answer" later. An
 *  answer that somebody of the same side (the technician, the office) sent meanwhile appears above, and what was typed here stays. */
export default function AnswerProblem({ id, problem, answer, seen, until }: { id: string; problem: string; answer: string;
  /** When the answer this page shows was sent ('' = there was none): another one is never written over unread. */ seen: string;
  /** Until when the answer is due, in words. */ until: string }) {
  const t = useT(); const [open, setOpen] = useState(!answer);
  // The page draws itself anew while somebody types: the answer that stood here when the typing began goes along with the words, not the one
  // that has come since. The first send over that one is refused and says so; from then on it has been read. (So has one's own, from a press
  // whose answer was lost.)
  const [known, setKnown] = useState(seen); const typing = useRef(false), now = useRef(seen); now.current = seen;
  useEffect(() => { if (!typing.current) setKnown(seen); }, [seen]);
  const said = (error: string | undefined) => { if (error && error !== OTHER_ANSWER && error !== WENT_FIRST) return; typing.current = false; setKnown(now.current); };
  return (
    <details className={answer ? 'notes-box' : undefined} style={{ marginTop: 8 }} open={open} onToggle={(e) => setOpen(e.currentTarget.open)} onInput={() => { typing.current = true; }}>
      <summary className="sm" hidden={!answer && open}>{t(answer ? 'Change your answer' : 'Your answer')}</summary>
      <ActionForm action={answerProblem} draft={`answer_${problem}`} className="list" style={{ gap: 8, marginTop: answer ? 8 : 0 }} okText keep onAnswer={said}>
        <input type="hidden" name="id" value={id} /><input type="hidden" name="problem" value={problem} /><input type="hidden" name="seen" value={known} />
        <label className="f">{t('Your answer: what happened, from your side')}<textarea className="inp" name="answer" required minLength={5} maxLength={2000} defaultValue={answer} style={{ minHeight: 70 }} /></label>
        <span className="mu xs">{until}</span>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }}>{t('Send the answer')}</button>
      </ActionForm>
    </details>
  );
}
