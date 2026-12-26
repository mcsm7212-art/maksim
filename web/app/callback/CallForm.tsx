'use client';
import { useActionState, useEffect, useRef } from 'react';
import FormError from '@/components/FormError';
import { useT } from '@/components/I18n';
import { careful } from '@/lib/careful';
import { draftOwner, dropForeign, onCameIn } from '@/lib/drafts';
import { sendKeeping } from '@/lib/keep-form';
import { ASK_LETTERS } from '../ask/limits';

type St = { error?: string; ok?: string } | undefined;
type El = HTMLInputElement | HTMLTextAreaElement;
const fields = (f: HTMLFormElement) => [...f.querySelectorAll<El>('input[name]:not([type=hidden]), textarea[name]')];
const isTick = (el: El): el is HTMLInputElement => el.type === 'checkbox' || el.type === 'radio';

/** The form of this page. What is not sent yet stays in this tab, as on /ask and on the booking form: a reload, the sign-in
 *  page or another language brings it back; it is forgotten once the request is in the chat. What is missing is said by the
 *  field itself, in the page's language, before a guest gets a code. */
export default function CallForm({ id, action, children }: { id: string; action: (p: St, f: FormData) => Promise<St>; children: React.ReactNode }) {
  const t = useT(); const ref = useRef<HTMLFormElement>(null); const key = `nf_book_${id}`, owner = useRef(''); // (whose page this is: lib/drafts)
  const [state, run, pending] = useActionState(careful(action, () => { try { sessionStorage.removeItem(key); } catch { /* storage off */ } }), undefined);
  const changed = () => {
    const f = ref.current; if (!f) return; const kept: Record<string, string | string[]> = {};
    for (const el of fields(f)) {
      if (isTick(el)) kept[el.name] = [...((kept[el.name] as string[] | undefined) ?? []), ...(el.checked ? [el.value] : [])]; else kept[el.name] = el.value;
      if (el.name === 'phone') el.setCustomValidity(el.value.replace(/\D/g, '').length < 10 ? t('Enter a phone number with area code.') : '');
      if (el.name === 'problem') el.setCustomValidity(el.required && el.value.trim().length < 3 ? t('Write a few words.') : el.value.trim().length > ASK_LETTERS ? t('Please make the text shorter: up to 3,500 letters.') : '');
    }
    try { sessionStorage.setItem(key, JSON.stringify({ ...kept, _uid: owner.current })); } catch { /* storage off */ }
  };
  useEffect(() => {
    const f = ref.current; if (!f) return; let kept: Record<string, unknown> = {}; owner.current = draftOwner(); dropForeign(key);
    try { kept = JSON.parse(sessionStorage.getItem(key) ?? '{}') ?? {}; } catch { /* a broken draft is replaced */ }
    // typed, ticked or put back by the browser before this script ran: that stays
    const all = fields(f); const moved = new Set(all.filter((el) => isTick(el) && el.checked !== el.defaultChecked).map((el) => el.name));
    for (const el of all) {
      const v = kept[el.name];
      if (isTick(el)) { if (Array.isArray(v) && !moved.has(el.name)) el.checked = v.includes(el.value); }
      else if (typeof v === 'string' && v && !el.value) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } // the notes under the field read it too
    }
    changed();
    return onCameIn((uid) => { owner.current = uid; changed(); }); // a guest who confirmed a code here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <form ref={ref} action={run} onSubmit={(e) => sendKeeping(e, run)} onInput={changed} onChange={changed} className="card formcard" aria-busy={pending} data-callback>
      <fieldset disabled={pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>{children}</fieldset>
      <FormError error={state?.error} />
    </form>
  );
}
