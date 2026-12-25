'use client';
import { useId, useState } from 'react';
import ActionForm from './ActionForm';
import { useT } from './I18n';

type State = { error?: string; ok?: string } | undefined;
/** Cancel in two steps: the second says who hears about it, so a stray tap does not cancel a visit. */
export default function CancelOrder({ action, id, seen, question, label = 'Cancel order', yes = 'Yes, cancel', no = 'Do not cancel', reply }: {
  action: (p: State, f: FormData) => Promise<State>; id: string;
  /** What the page shows about the visit: when it has moved on meanwhile, the answer asks to look again and nothing is cancelled. */
  seen: { status: string; start: string | null; pro: string | null };
  /** Already in the reader's language: what happens when they say yes. */
  question: string; label?: string; yes?: string; no?: string;
  /** A polite ready message to the client, editable, sent in the job's chat with the answer (a pro declining a request). */
  reply?: string;
}) {
  const t = useT(); const [ask, setAsk] = useState(false); const q = useId();
  if (!ask) return <button type="button" className="btn ghost sm" onClick={() => setAsk(true)}>{t(label)}</button>;
  return (
    <ActionForm action={action} className="cancel-ask">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="cancelled" />
      <input type="hidden" name="seen_status" value={seen.status} />{seen.start && <input type="hidden" name="seen" value={seen.start} />}{seen.pro && <input type="hidden" name="seen_pro" value={seen.pro} />}
      <span id={q} className="sm"><b>{question}</b></span>
      {reply !== undefined && <label className="f sm">{t('A few words to the client (sent in the chat, optional)')}
        <textarea className="inp" name="reply" defaultValue={reply} maxLength={1000} lang="en" style={{ minHeight: 64 }} /></label>}
      <span className="chips">
        {/* The safe answer gets the focus, and both buttons read the question out. */}
        <button type="button" className="btn ghost sm" autoFocus aria-describedby={q} onClick={() => setAsk(false)}>{t(no)}</button>
        <button className="btn sm" aria-describedby={q}>{t(yes)}</button>
      </span>
    </ActionForm>
  );
}
