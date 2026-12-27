'use client';
import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';
import { loungePost } from '@/app/community/actions';
import FormError from '@/components/FormError';
import KeepForm, { forgetKept } from '@/components/KeepForm';
import { useT } from '@/components/I18n';
import { careful } from '@/lib/careful';
import { sendKeeping } from '@/lib/keep-form';

/** The form of a new post: as ActionForm, and it says where the post stands now. One written for another topic is not in the
 *  list under the form, and a new idea has no votes yet, so its own page is one tap away. */
export default function NewPost({ topic, topics, at, draft, children }: { /** the topic the page shows; null: all of them */ topic: string | null; topics: Record<string, string>; at: string; /** what is not sent yet stays under this name (components/KeepForm) */ draft: string; children: React.ReactNode }) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState(careful(loungePost, undefined, (r) => { if (r?.ok) forgetKept(draft); }, draft), undefined, at);
  const [over, setOver] = useState<typeof state>(undefined); // the next post was begun after this answer: "Posted." is not said beside its words
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={run} onSubmit={(e) => sendKeeping(e, run)} onInput={state?.ok ? () => setOver(state) : undefined} data-flush className="card formcard lounge-form" aria-busy={pending}>
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>{children}</fieldset>
      <KeepForm id={draft} />
      <FormError error={state?.error} />
      {state?.ok && state !== over && <span className="okmsg sm" role="status">{state.ok === 'Posted.' && topic && state.kind && state.kind !== topic ? t('Posted in “{a}”.', { a: topics[state.kind] }) : t(state.ok)} <Link className="tap" href={`/lounge/${state.id}`}>{t('Open the post')} →</Link></span>}
    </form>
  );
}
