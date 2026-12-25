'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import ActionForm from './ActionForm';
import { useT } from './I18n';
import { orderStatus } from '@/app/orders/actions';

const SAID = 'nf:confirmed';
type Said = { id: string; text: string };

/** "Confirm" on a line of "Waiting for you" (Today): the visit is confirmed for the time the line shows; if the client moved it
 *  meanwhile, nothing is confirmed and the line says why. The line goes away with its button: WaitSaid says what was done. */
export default function WaitConfirm({ id, at, pro, what }: { id: string; at: string | null; pro: string; /** the job and its time, as on the line */ what: string }) {
  const t = useT();
  const confirm: typeof orderStatus = async (p, f) => {
    const r = await orderStatus(p, f);
    if (r?.ok) window.dispatchEvent(new CustomEvent<Said>(SAID, { detail: { id, text: t('Confirmed: {job}. The client gets a notification.', { job: what.replace(/\.$/, '') }) } }));
    return r;
  };
  return <ActionForm action={confirm}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value="confirmed" />{at && <input type="hidden" name="seen" value={at} />}<input type="hidden" name="seen_pro" value={pro} />
    <button className="btn sm" aria-label={`${t('Confirm')}: ${what}`}>{t('Confirm')}</button>
  </ActionForm>;
}

/** What the last "Confirm" did, above the list: it stays when the line is gone. */
export function WaitSaid() {
  const t = useT(); const [said, setSaid] = useState<Said | null>(null);
  useEffect(() => {
    const on = (e: Event) => setSaid((e as CustomEvent<Said>).detail);
    window.addEventListener(SAID, on); return () => window.removeEventListener(SAID, on);
  }, []);
  return <p className={said ? 'okmsg sm wait-said' : 'sr-only'} role="status">{said && <>✓ {said.text} <Link href={`/orders/${said.id}`}>{t('Open job')} →</Link></>}</p>;
}
