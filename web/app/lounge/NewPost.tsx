'use client';
import Link from 'next/link';
import { useActionState, useEffect, useRef } from 'react';
import { loungePost } from '@/app/community/actions';
import FormError from '@/components/FormError';
import { useT } from '@/components/I18n';
import { careful } from '@/lib/careful';
import { sendKeeping } from '@/lib/keep-form';

/** The form of a new post: as ActionForm, and it says where the post stands now. One written for another topic is not in the
 *  list under the form, and a new idea has no votes yet, so its own page is one tap away. */
export default function NewPost({ topic, topics, at, children }: { /** the topic the page shows; null: all of them */ topic: string | null; topics: Record<string, string>; at: string; children: React.ReactNode }) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState(careful(loungePost), undefined, at);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={run} onSubmit={(e) => sendKeeping(e, run)} data-flush className="card formcard lounge-form" aria-busy={pending}>
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>{children}</fieldset>
      <FormError error={state?.error} />
      {state?.ok && <span className="okmsg sm" role="status">{state.ok === 'Posted.' && topic && state.kind && state.kind !== topic ? t('Posted in “{a}”.', { a: topics[state.kind] }) : t(state.ok)} <Link className="tap" href={`/lounge/${state.id}`}>{t('Open the post')} →</Link></span>}
    </form>
  );
}
