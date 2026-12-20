'use client';
import { useId, useState } from 'react';
import ActionForm from './ActionForm';
import { useT } from './I18n';

type State = { error?: string; ok?: string } | undefined;
/** Cancel in two steps: the second says who hears about it, so a stray tap does not cancel a visit. */
export default function CancelOrder({ action, id, question, label = 'Cancel order' }: {
  action: (p: State, f: FormData) => Promise<State>; id: string;
  /** Already in the reader's language: what happens when they say yes. */
  question: string; label?: string;
}) {
  const t = useT(); const [ask, setAsk] = useState(false); const q = useId();
  if (!ask) return <button type="button" className="btn ghost sm" onClick={() => setAsk(true)}>{t(label)}</button>;
  return (
    <ActionForm action={action} className="cancel-ask">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="cancelled" />
      <span id={q} className="sm"><b>{question}</b></span>
      <span className="chips">
        {/* The safe answer gets the focus, and both buttons read the question out. */}
        <button type="button" className="btn ghost sm" autoFocus aria-describedby={q} onClick={() => setAsk(false)}>{t('Do not cancel')}</button>
        <button className="btn sm" aria-describedby={q}>{t('Yes, cancel')}</button>
      </span>
    </ActionForm>
  );
}
